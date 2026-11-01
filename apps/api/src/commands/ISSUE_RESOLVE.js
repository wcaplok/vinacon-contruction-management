import { actionContext, requireContext } from '../authz/authorize';
import { ApiError } from '../db/errors';
import { setAction, withAction } from '../db/withAction';
import { reporterRightsHolders } from '../services/issue-handler';
import { notify } from '../services/notify';
export const ISSUE_RESOLVE = async (rawCtx, input) => {
    const ctx = requireContext(rawCtx);
    const resolution = input.resolution.trim();
    await withAction(actionContext(ctx), 'ISSUE_RESOLVE', async (trx) => {
        const issue = await trx.selectFrom('issue as issue')
            .innerJoin('task as task', 'task.id', 'issue.task_id')
            .select([
            'issue.id as id',
            'issue.reporter_id as reporterId',
            'issue.task_id as taskId',
            'issue.crew_id as crewId',
            'task.project_id as projectId',
            'task.area_id as areaId',
            'issue.status as status',
            'issue.is_blocking as isBlocking',
        ])
            .where('issue.id', '=', String(input.issueId))
            .forUpdate('issue')
            .executeTakeFirst();
        if (!issue)
            throw new ApiError('NOT_FOUND', 'Không tìm thấy vướng mắc');
        const reporterRights = await reporterRightsHolders({
            id: Number(issue.id),
            reporterId: Number(issue.reporterId),
            taskId: Number(issue.taskId),
            projectId: Number(issue.projectId),
            areaId: Number(issue.areaId),
            crewId: issue.crewId === null ? null : Number(issue.crewId),
        });
        const isReporter = reporterRights.some((right) => right.accountId === ctx.accountId && right.role === ctx.actingRole);
        await trx.updateTable('issue')
            .set({ status: 'RESOLVED', resolution })
            .where('id', '=', issue.id)
            .execute();
        if (isReporter) {
            await setAction(trx, 'ISSUE_CLOSE');
            await trx.updateTable('issue')
                .set({ status: 'CLOSED' })
                .where('id', '=', issue.id)
                .execute();
            if (issue.isBlocking)
                await notify(trx, 'BLOCKING_ISSUE_CLOSED', { issueId: Number(issue.id) });
        }
        else {
            await notify(trx, 'ISSUE_RESOLVED', {
                issueId: Number(issue.id),
                recipientAccountIds: reporterRights.map((right) => right.accountId),
            });
        }
    });
    return { ok: true, id: input.issueId };
};
