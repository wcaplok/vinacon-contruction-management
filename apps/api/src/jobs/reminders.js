import { db } from '../db/kysely';
import { withAction } from '../db/withAction';
import { notify } from '../services/notify';
import { sql } from 'kysely';
export async function remindAcceptance(now = new Date()) {
    const candidates = await db
        .selectFrom('crew_assignment as assignment')
        .innerJoin('task as task', 'task.id', 'assignment.task_id')
        .innerJoin('project as project', 'project.id', 'task.project_id')
        .innerJoin('project_threshold as threshold', 'threshold.project_id', 'task.project_id')
        .select(['task.id as taskId', 'task.project_id as projectId'])
        .where('task.status', '=', 'AWAITING_ACCEPTANCE')
        .where('project.status', '=', 'ACTIVE')
        .where('assignment.revoked_at', 'is', null)
        .where('assignment.accepted_at', 'is', null)
        .execute();
    let sent = 0;
    for (const candidate of candidates) {
        const notified = await withAction({ accountId: null, actingRole: 'SYSTEM' }, 'REMIND_ACCEPTANCE', async (trx) => {
            const task = await trx.selectFrom('task')
                .select(['id', 'project_id as projectId', 'status'])
                .where('id', '=', String(candidate.taskId))
                .forUpdate()
                .executeTakeFirst();
            if (!task || task.status !== 'AWAITING_ACCEPTANCE')
                return false;
            const assignment = await trx.selectFrom('crew_assignment')
                .select(['id', 'assigned_at as assignedAt', 'accepted_at as acceptedAt', 'revoked_at as revokedAt'])
                .where('task_id', '=', String(candidate.taskId))
                .where('revoked_at', 'is', null)
                .forUpdate()
                .executeTakeFirst();
            if (!assignment || assignment.acceptedAt !== null || assignment.revokedAt !== null)
                return false;
            const [project, threshold] = await Promise.all([
                trx.selectFrom('project').select('status').where('id', '=', task.projectId).executeTakeFirst(),
                trx.selectFrom('project_threshold').select('acceptance_wait_hours as hours').where('project_id', '=', task.projectId).executeTakeFirst(),
            ]);
            if (project?.status !== 'ACTIVE' || !threshold)
                return false;
            const hours = Number(threshold.hours);
            const intervalMs = hours * 60 * 60 * 1000;
            const assignedAt = asDate(assignment.assignedAt);
            if (now.getTime() - assignedAt.getTime() < intervalMs)
                return false;
            const lastReminder = await trx.selectFrom('notification')
                .select('created_at as createdAt')
                .where('event_code', '=', 'ACCEPTANCE_OVERDUE')
                .where('object_type', '=', 'task')
                .where('object_id', '=', String(candidate.taskId))
                .where('created_at', '>=', assignedAt)
                .orderBy('created_at', 'desc')
                .executeTakeFirst();
            if (lastReminder && now.getTime() - asDate(lastReminder.createdAt).getTime() < intervalMs)
                return false;
            await notify(trx, 'ACCEPTANCE_OVERDUE', { taskId: Number(candidate.taskId), hours, occurredAt: now });
            return true;
        });
        if (notified)
            sent += 1;
    }
    return sent;
}
export async function remindReview(now = new Date()) {
    const candidates = await db.selectFrom('review_request as request')
        .innerJoin('task as task', 'task.id', 'request.task_id')
        .innerJoin('project as project', 'project.id', 'task.project_id')
        .select(['request.id as reviewRequestId', 'task.id as taskId'])
        .where('request.status', '=', 'PENDING')
        .where('project.status', '=', 'ACTIVE')
        .execute();
    let sent = 0;
    for (const candidate of candidates) {
        const notified = await withAction({ accountId: null, actingRole: 'SYSTEM' }, 'REMIND_REVIEW', async (trx) => {
            const request = await trx.selectFrom('review_request')
                .select(['id', 'task_id as taskId', 'requested_at as requestedAt', 'status'])
                .where('id', '=', String(candidate.reviewRequestId))
                .forUpdate()
                .executeTakeFirst();
            if (!request || request.status !== 'PENDING')
                return false;
            const task = await trx.selectFrom('task').select('project_id as projectId').where('id', '=', request.taskId).executeTakeFirst();
            if (!task)
                return false;
            const [project, threshold] = await Promise.all([
                trx.selectFrom('project').select('status').where('id', '=', task.projectId).executeTakeFirst(),
                trx.selectFrom('project_threshold').select('review_wait_hours as hours').where('project_id', '=', task.projectId).executeTakeFirst(),
            ]);
            if (project?.status !== 'ACTIVE' || !threshold)
                return false;
            const hours = Number(threshold.hours);
            const intervalMs = hours * 60 * 60 * 1000;
            const requestedAt = asDate(request.requestedAt);
            if (now.getTime() - requestedAt.getTime() < intervalMs)
                return false;
            const lastReminder = await trx.selectFrom('notification')
                .select('created_at as createdAt')
                .where('event_code', '=', 'REVIEW_OVERDUE')
                .where('object_type', '=', 'review_request')
                .where('object_id', '=', String(candidate.reviewRequestId))
                .where('created_at', '>=', requestedAt)
                .orderBy('created_at', 'desc')
                .executeTakeFirst();
            if (lastReminder && now.getTime() - asDate(lastReminder.createdAt).getTime() < intervalMs)
                return false;
            await notify(trx, 'REVIEW_OVERDUE', { reviewRequestId: Number(candidate.reviewRequestId), hours, occurredAt: now });
            return true;
        });
        if (notified)
            sent += 1;
    }
    return sent;
}
export async function remindInspection(now = new Date()) {
    const candidates = await db.selectFrom('inspection_request as request')
        .innerJoin('task as task', 'task.id', 'request.task_id')
        .innerJoin('project as project', 'project.id', 'task.project_id')
        .select('request.id as requestId')
        .where('request.status', '=', 'WAITING')
        .where('project.status', '=', 'ACTIVE')
        .execute();
    let sent = 0;
    for (const candidate of candidates) {
        const notified = await withAction({ accountId: null, actingRole: 'SYSTEM' }, 'REMIND_INSPECTION', async (trx) => {
            const request = await trx.selectFrom('inspection_request')
                .select(['id', 'task_id as taskId', 'queued_at as queuedAt', 'status'])
                .where('id', '=', String(candidate.requestId))
                .forUpdate()
                .executeTakeFirst();
            if (!request || request.status !== 'WAITING')
                return false;
            const task = await trx.selectFrom('task')
                .select('project_id as projectId')
                .where('id', '=', request.taskId)
                .executeTakeFirst();
            if (!task)
                return false;
            const [project, threshold] = await Promise.all([
                trx.selectFrom('project').select('status').where('id', '=', task.projectId).executeTakeFirst(),
                trx.selectFrom('project_threshold').select('inspection_wait_hours as hours')
                    .where('project_id', '=', task.projectId).executeTakeFirst(),
            ]);
            if (project?.status !== 'ACTIVE' || !threshold)
                return false;
            const hours = Number(threshold.hours);
            const intervalMs = hours * 60 * 60 * 1000;
            const queuedAt = asDate(request.queuedAt);
            if (now.getTime() - queuedAt.getTime() <= intervalMs)
                return false;
            const lastReminder = await trx.selectFrom('notification')
                .select('created_at as createdAt')
                .where('event_code', '=', 'INSPECTION_WAIT_OVERDUE')
                .where('object_type', '=', 'inspection_request')
                .where('object_id', '=', String(candidate.requestId))
                .where('created_at', '>=', queuedAt)
                .orderBy('created_at', 'desc')
                .executeTakeFirst();
            if (lastReminder && now.getTime() - asDate(lastReminder.createdAt).getTime() < intervalMs)
                return false;
            await notify(trx, 'INSPECTION_WAIT_OVERDUE', {
                inspectionRequestId: Number(candidate.requestId),
                hours,
                occurredAt: now,
            });
            return true;
        });
        if (notified)
            sent += 1;
    }
    return sent;
}
export async function markDue(now = new Date()) {
    const candidates = await db.selectFrom('v_task_tracking as tracking')
        .innerJoin('project as project', 'project.id', 'tracking.project_id')
        .select([
        'tracking.task_id as taskId',
        'tracking.is_due_soon as dueSoon',
        'tracking.is_overdue as overdue',
    ])
        .where('project.status', '=', 'ACTIVE')
        .where((eb) => eb.or([
        eb('tracking.is_due_soon', '=', true),
        eb('tracking.is_overdue', '=', true),
    ]))
        .execute();
    let sent = 0;
    for (const candidate of candidates) {
        const dueEvents = [
            ...(candidate.dueSoon ? ['TASK_DUE_SOON'] : []),
            ...(candidate.overdue ? ['TASK_OVERDUE'] : []),
        ];
        for (const event of dueEvents) {
            const notified = await withAction({ accountId: null, actingRole: 'SYSTEM' }, 'MARK_DUE', async (trx) => {
                const task = await trx.selectFrom('task')
                    .select(['id', 'project_id as projectId'])
                    .where('id', '=', String(candidate.taskId))
                    .forUpdate()
                    .executeTakeFirst();
                if (!task)
                    return false;
                const [project, tracking] = await Promise.all([
                    trx.selectFrom('project').select('status').where('id', '=', task.projectId).executeTakeFirst(),
                    trx.selectFrom('v_task_tracking')
                        .select(['is_due_soon as dueSoon', 'is_overdue as overdue'])
                        .where('task_id', '=', task.id)
                        .executeTakeFirst(),
                ]);
                if (project?.status !== 'ACTIVE' || !tracking)
                    return false;
                if (event === 'TASK_DUE_SOON' && !tracking.dueSoon)
                    return false;
                if (event === 'TASK_OVERDUE' && !tracking.overdue)
                    return false;
                const existing = await trx.selectFrom('notification')
                    .select('id')
                    .where('event_code', '=', event)
                    .where('object_type', '=', 'task')
                    .where('object_id', '=', task.id)
                    .where(sql `(${sql.ref('created_at')} AT TIME ZONE 'Asia/Ho_Chi_Minh')::date = vn_today()`)
                    .executeTakeFirst();
                if (existing)
                    return false;
                await notify(trx, event, { taskId: Number(task.id), occurredAt: now });
                return true;
            });
            if (notified)
                sent += 1;
        }
    }
    return sent;
}
function asDate(value) {
    return value instanceof Date ? value : new Date(value);
}
