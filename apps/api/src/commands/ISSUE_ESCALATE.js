import { actionContext, requireContext } from '../authz/authorize';
import { ApiError } from '../db/errors';
import { withAction } from '../db/withAction';
import { handlerForTaskLevel } from '../services/issue-handler';
import { notify } from '../services/notify';
export const ISSUE_ESCALATE = async (rawCtx, input) => {
    const ctx = requireContext(rawCtx);
    const reason = input.reason.trim();
    await withAction(actionContext(ctx), 'ISSUE_ESCALATE', async (trx) => {
        const issue = await trx.selectFrom('issue as issue')
            .innerJoin('task as task', 'task.id', 'issue.task_id')
            .leftJoin('crew_assignment as assignment', (join) => join
            .onRef('assignment.task_id', '=', 'task.id')
            .on('assignment.revoked_at', 'is', null))
            .select([
            'issue.id as id',
            'issue.level as level',
            'issue.status as status',
            'issue.handler_id as handlerId',
            'task.project_id as projectId',
            'task.area_id as areaId',
            'assignment.crew_id as crewId',
        ])
            .where('issue.id', '=', String(input.issueId))
            .forUpdate('issue')
            .executeTakeFirst();
        if (!issue)
            throw new ApiError('NOT_FOUND', 'Không tìm thấy vướng mắc');
        if (issue.status !== 'NEW' && issue.status !== 'IN_PROGRESS') {
            throw new ApiError('RULE', 'Chỉ chuyển cấp vướng mắc ở trạng thái Mới hoặc Đang xử lý', { rule: 'FR-30' });
        }
        if (issue.level === input.level) {
            throw new ApiError('RULE', 'Vướng mắc đã ở cấp xử lý này', { rule: 'FR-30' });
        }
        const handlerId = await handlerForTaskLevel(trx, input.level, Number(issue.projectId), Number(issue.areaId), issue.crewId === null ? null : Number(issue.crewId));
        if (handlerId === null)
            throw new ApiError('RULE', 'Không tìm thấy người xử lý cho cấp đã chọn', { rule: 'FR-30' });
        await trx.updateTable('issue')
            .set({ level: input.level, handler_id: String(handlerId) })
            .where('id', '=', issue.id)
            .execute();
        await notify(trx, 'ISSUE_ESCALATED', {
            issueId: Number(issue.id),
            previousHandlerId: Number(issue.handlerId),
            reason,
        });
    }, { reason });
    return { ok: true, id: input.issueId };
};
