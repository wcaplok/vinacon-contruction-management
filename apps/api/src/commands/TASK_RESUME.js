import { actionContext, requireContext } from '../authz/authorize';
import { ApiError } from '../db/errors';
import { setAction, withAction } from '../db/withAction';
import { applyHeldInspections } from '../services/task-suspension';
import { notify } from '../services/notify';
export const TASK_RESUME = async (rawCtx, input) => {
    const ctx = requireContext(rawCtx);
    await withAction(actionContext(ctx), 'RESUME', async (trx) => {
        const onHoldRequests = await trx.selectFrom('inspection_request')
            .select('id')
            .where('task_id', '=', String(input.taskId))
            .where('status', '=', 'ON_HOLD')
            .forUpdate()
            .execute();
        const task = await trx.selectFrom('task')
            .select(['id', 'status'])
            .where('id', '=', String(input.taskId))
            .forUpdate()
            .executeTakeFirst();
        if (!task)
            throw new ApiError('NOT_FOUND', 'Không tìm thấy Công việc');
        if (task.status !== 'SUSPENDED') {
            throw new ApiError('RULE', 'Chỉ tiếp tục được Công việc đang Tạm dừng', { rule: 'FR-35' });
        }
        const lastSuspend = await trx.selectFrom('task_status_history')
            .select(['from_status as fromStatus', 'changed_at as changedAt'])
            .where('task_id', '=', String(input.taskId))
            .where('action', '=', 'SUSPEND')
            .orderBy('id', 'desc')
            .executeTakeFirst();
        if (!lastSuspend?.fromStatus || !lastSuspend.changedAt) {
            throw new ApiError('RULE', 'Không tìm thấy mốc bắt đầu Tạm dừng để tiếp tục Công việc', { rule: 'FR-35' });
        }
        await setAction(trx, 'RESUME');
        await trx.updateTable('task')
            .set({ status: lastSuspend.fromStatus })
            .where('id', '=', String(input.taskId))
            .execute();
        await trx.updateTable('inspection_request')
            .set({ status: 'WAITING' })
            .where('task_id', '=', String(input.taskId))
            .where('status', '=', 'ON_HOLD')
            .execute();
        await notify(trx, 'TASK_RESUMED', {
            taskId: input.taskId,
            includeProjectQcs: onHoldRequests.length > 0,
        });
        await applyHeldInspections(trx, input.taskId, lastSuspend.changedAt);
    });
    return { ok: true, id: input.taskId };
};
