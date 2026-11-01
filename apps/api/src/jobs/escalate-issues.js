import { db } from '../db/kysely';
import { setAction, withAction } from '../db/withAction';
import { handlerForTaskLevel, reporterRightsHolders } from '../services/issue-handler';
import { notify } from '../services/notify';
const overdueReason = 'Quá thời gian xử lý';
export async function escalateIssues(now = new Date()) {
    const candidates = await db.selectFrom('issue as issue')
        .innerJoin('task as task', 'task.id', 'issue.task_id')
        .innerJoin('project as project', 'project.id', 'task.project_id')
        .select('issue.id as issueId')
        .where('issue.status', 'in', ['NEW', 'IN_PROGRESS'])
        .where('project.status', '=', 'ACTIVE')
        .execute();
    let processed = 0;
    for (const candidate of candidates) {
        const handled = await withAction({ accountId: null, actingRole: 'SYSTEM' }, 'ISSUE_AUTO_ESCALATE', async (trx) => {
            const issue = await trx.selectFrom('issue')
                .select([
                'id',
                'task_id as taskId',
                'status',
                'level',
                'handler_id as handlerId',
                'handler_since as handlerSince',
            ])
                .where('id', '=', String(candidate.issueId))
                .forUpdate()
                .executeTakeFirst();
            if (!issue || (issue.status !== 'NEW' && issue.status !== 'IN_PROGRESS'))
                return false;
            const context = await loadIssueContext(trx, Number(issue.taskId));
            if (!context || context.projectStatus !== 'ACTIVE')
                return false;
            const hours = Number(context.issueResolveHours);
            // Cần xác thực khi khảo sát thực tế: Chu kỳ nhắc lại hiện lấy bằng ngưỡng issue_resolve_hours để tránh nhắc lặp mỗi 5 phút.
            const intervalMs = hours * 60 * 60_000;
            const handlerSince = asDate(issue.handlerSince);
            if (now.getTime() - handlerSince.getTime() < intervalMs)
                return false;
            if (issue.level === 'CREW' || issue.level === 'COORDINATION') {
                const nextLevel = issue.level === 'CREW' ? 'COORDINATION' : 'PROJECT';
                const nextHandlerId = await handlerForTaskLevel(trx, nextLevel, Number(context.projectId), Number(context.areaId), context.crewId === null ? null : Number(context.crewId));
                if (nextHandlerId === null)
                    return false;
                await setAction(trx, 'ISSUE_AUTO_ESCALATE', overdueReason);
                // Cần xác thực khi khảo sát thực tế: Trigger hiện đếm mọi lần đổi cấp, gồm chuyển cấp tay và tự động.
                await trx.updateTable('issue')
                    .set({
                    level: nextLevel,
                    handler_id: String(nextHandlerId),
                    handler_since: now,
                })
                    .where('id', '=', issue.id)
                    .execute();
                await notify(trx, 'ISSUE_ESCALATED', {
                    issueId: Number(issue.id),
                    previousHandlerId: Number(issue.handlerId),
                    reason: overdueReason,
                    occurredAt: now,
                });
                return true;
            }
            const lastReminder = await trx.selectFrom('notification')
                .select('created_at as createdAt')
                .where('event_code', '=', 'ISSUE_OVERDUE')
                .where('object_type', '=', 'issue')
                .where('object_id', '=', String(issue.id))
                .where('created_at', '>=', handlerSince)
                .orderBy('created_at', 'desc')
                .executeTakeFirst();
            if (lastReminder && now.getTime() - asDate(lastReminder.createdAt).getTime() < intervalMs)
                return false;
            await notify(trx, 'ISSUE_OVERDUE', { issueId: Number(issue.id), hours, occurredAt: now });
            return true;
        });
        if (handled)
            processed += 1;
    }
    return processed;
}
export async function remindIssueConfirm(now = new Date()) {
    const candidates = await db.selectFrom('issue as issue')
        .innerJoin('task as task', 'task.id', 'issue.task_id')
        .innerJoin('project as project', 'project.id', 'task.project_id')
        .select('issue.id as issueId')
        .where('issue.status', '=', 'RESOLVED')
        .where('project.status', '=', 'ACTIVE')
        .execute();
    let reminded = 0;
    for (const candidate of candidates) {
        const sent = await withAction({ accountId: null, actingRole: 'SYSTEM' }, 'REMIND_ISSUE_CONFIRM', async (trx) => {
            const issue = await trx.selectFrom('issue')
                .select([
                'id',
                'task_id as taskId',
                'status',
                'resolved_at as resolvedAt',
                'reporter_id as reporterId',
                'crew_id as crewId',
            ])
                .where('id', '=', String(candidate.issueId))
                .forUpdate()
                .executeTakeFirst();
            if (!issue || issue.status !== 'RESOLVED' || issue.resolvedAt === null)
                return false;
            const context = await loadIssueContext(trx, Number(issue.taskId));
            if (!context || context.projectStatus !== 'ACTIVE')
                return false;
            const hours = Number(context.issueResolveHours);
            // Cần xác thực khi khảo sát thực tế: Chu kỳ nhắc xác nhận hiện lấy bằng ngưỡng issue_resolve_hours.
            const intervalMs = hours * 60 * 60_000;
            const resolvedAt = asDate(issue.resolvedAt);
            if (now.getTime() - resolvedAt.getTime() < intervalMs)
                return false;
            const lastReminder = await trx.selectFrom('notification')
                .select('created_at as createdAt')
                .where('event_code', '=', 'ISSUE_CONFIRM_OVERDUE')
                .where('object_type', '=', 'issue')
                .where('object_id', '=', String(issue.id))
                .where('created_at', '>=', resolvedAt)
                .orderBy('created_at', 'desc')
                .executeTakeFirst();
            if (lastReminder && now.getTime() - asDate(lastReminder.createdAt).getTime() < intervalMs)
                return false;
            const recipients = await reporterRightsHolders({
                id: Number(issue.id),
                reporterId: Number(issue.reporterId),
                taskId: Number(issue.taskId),
                projectId: Number(context.projectId),
                areaId: Number(context.areaId),
                crewId: issue.crewId === null ? null : Number(issue.crewId),
            });
            const recipientAccountIds = [...new Set(recipients.map((recipient) => recipient.accountId))];
            if (recipientAccountIds.length === 0)
                return false;
            await notify(trx, 'ISSUE_CONFIRM_OVERDUE', {
                issueId: Number(issue.id),
                recipientAccountIds,
                hours,
                occurredAt: now,
            });
            return true;
        });
        if (sent)
            reminded += 1;
    }
    return reminded;
}
async function loadIssueContext(trx, taskId) {
    return trx.selectFrom('task as task')
        .innerJoin('project as project', 'project.id', 'task.project_id')
        .innerJoin('project_threshold as threshold', 'threshold.project_id', 'task.project_id')
        .leftJoin('crew_assignment as assignment', (join) => join
        .onRef('assignment.task_id', '=', 'task.id')
        .on('assignment.revoked_at', 'is', null))
        .select([
        'task.project_id as projectId',
        'task.area_id as areaId',
        'project.status as projectStatus',
        'threshold.issue_resolve_hours as issueResolveHours',
        'assignment.crew_id as crewId',
    ])
        .where('task.id', '=', String(taskId))
        .executeTakeFirst();
}
function asDate(value) {
    return value instanceof Date ? value : new Date(value);
}
