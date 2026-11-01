import { actionContext, requireContext } from '../authz/authorize';
import { ApiError } from '../db/errors';
import { withAction } from '../db/withAction';
import { reporterRightsHolders } from '../services/issue-handler';
import { notify } from '../services/notify';
export const ISSUE_ACCEPT = async (rawCtx, input) => {
    const ctx = requireContext(rawCtx);
    await withAction(actionContext(ctx), 'ISSUE_ACCEPT', async (trx) => {
        const issue = await trx.selectFrom('issue as issue')
            .innerJoin('task as task', 'task.id', 'issue.task_id')
            .select([
            'issue.id as id',
            'issue.status as status',
            'issue.reporter_id as reporterId',
            'issue.task_id as taskId',
            'issue.crew_id as crewId',
            'task.project_id as projectId',
            'task.area_id as areaId',
        ])
            .where('issue.id', '=', String(input.issueId))
            .forUpdate('issue')
            .executeTakeFirst();
        if (!issue)
            throw new ApiError('NOT_FOUND', 'Không tìm thấy vướng mắc');
        if (issue.status !== 'NEW') {
            throw new ApiError('RULE', 'Chỉ nhận xử lý vướng mắc ở trạng thái Mới', { rule: 'FR-30' });
        }
        const reporterRights = await reporterRightsHolders({
            id: Number(issue.id),
            reporterId: Number(issue.reporterId),
            taskId: Number(issue.taskId),
            projectId: Number(issue.projectId),
            areaId: Number(issue.areaId),
            crewId: issue.crewId === null ? null : Number(issue.crewId),
        });
        await trx.updateTable('issue')
            .set({ status: 'IN_PROGRESS' })
            .where('id', '=', issue.id)
            .execute();
        await notify(trx, 'ISSUE_ACCEPTED', {
            issueId: Number(issue.id),
            recipientAccountIds: reporterRights.map((right) => right.accountId),
        });
    });
    return { ok: true, id: input.issueId };
};
