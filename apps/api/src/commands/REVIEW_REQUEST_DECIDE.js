import { sql } from 'kysely';
import { actionContext, requireContext } from '../authz/authorize';
import { ApiError } from '../db/errors';
import { setAction, withAction } from '../db/withAction';
import { notify } from '../services/notify';
import { revokeTask } from '../services/task-ops';
export const REVIEW_REQUEST_DECIDE = async (rawCtx, input) => {
    const ctx = requireContext(rawCtx);
    await withAction(actionContext(ctx), 'REVIEW_REQUEST_DECIDE', async (trx) => {
        const request = await trx.selectFrom('review_request')
            .select(['id', 'task_id as taskId', 'status'])
            .where('id', '=', String(input.reviewRequestId))
            .forUpdate()
            .executeTakeFirst();
        if (!request)
            throw new ApiError('NOT_FOUND', 'Không tìm thấy yêu cầu xem xét');
        if (request.status !== 'PENDING')
            throw new ApiError('RULE', 'Chỉ xét được yêu cầu xem xét đang chờ', { rule: 'FR-21' });
        const task = await trx.selectFrom('task')
            .select(['id', 'planned_start_date as plannedStartDate', 'due_date as dueDate'])
            .where('id', '=', request.taskId)
            .forUpdate()
            .executeTakeFirst();
        if (!task)
            throw new ApiError('NOT_FOUND', 'Không tìm thấy Công việc');
        await trx.updateTable('review_request').set({
            status: 'DECIDED',
            decision: input.decision,
            response: input.response.trim(),
            decided_by: String(ctx.accountId),
            decided_at: sql `now()`,
        }).where('id', '=', request.id).execute();
        if (input.decision === 'RESCHEDULE') {
            await setAction(trx, 'TASK_CHANGE_PLAN', input.response.trim());
            await trx.updateTable('task').set({
                planned_start_date: input.plannedStartDate,
                due_date: input.dueDate,
            }).where('id', '=', task.id).execute();
            await notify(trx, 'TASK_PLAN_CHANGED', { taskId: Number(task.id), reason: input.response.trim() });
        }
        else if (input.decision === 'REVOKE') {
            await revokeTask(trx, {
                taskId: Number(task.id),
                reason: input.response.trim(),
                actorAccountId: ctx.accountId,
                ...(input.newCrewId === undefined ? {} : { newCrewId: input.newCrewId }),
            });
        }
        await notify(trx, 'REVIEW_DECIDED', { reviewRequestId: Number(request.id) });
    });
    return { ok: true, id: input.reviewRequestId };
};
