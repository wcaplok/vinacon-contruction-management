import { sql } from 'kysely';
import { actionContext, requireContext } from '../authz/authorize';
import { ApiError } from '../db/errors';
import { withAction, setAction } from '../db/withAction';
import { notify } from '../services/notify';
export const TASK_WITHDRAW_DONE = async (rawCtx, input) => {
    const ctx = requireContext(rawCtx);
    if (ctx.actingRole !== 'CREW_LEADER' || ctx.channel !== 'MOBILE') {
        throw new ApiError('FORBIDDEN', 'Chỉ Tổ trưởng được rút lại Thi công xong trên Mobile');
    }
    await withAction(actionContext(ctx), 'WITHDRAW_DONE', async (trx) => {
        const task = await trx.selectFrom('task')
            .select(['id', 'status'])
            .where('id', '=', String(input.taskId))
            .forUpdate()
            .executeTakeFirst();
        if (!task)
            throw new ApiError('NOT_FOUND', 'Không tìm thấy Công việc');
        const lastReport = await trx.selectFrom('task_status_history')
            .select(['action', 'from_status as fromStatus'])
            .where('task_id', '=', String(input.taskId))
            .where('to_status', '=', 'CONSTRUCTION_DONE')
            .where('action', 'in', ['REPORT_DONE', 'REPORT_FIXED', 'REOPEN'])
            .orderBy('id', 'desc')
            .executeTakeFirst();
        const targetStatus = lastReport?.fromStatus === 'REWORK_REQUIRED' ? 'REWORK_REQUIRED' : 'IN_PROGRESS';
        await setAction(trx, 'WITHDRAW_DONE');
        await trx.updateTable('task')
            .set({ status: targetStatus })
            .where('id', '=', String(input.taskId))
            .execute();
        await trx.updateTable('inspection_request')
            .set({
            status: 'WITHDRAWN',
            closed_at: sql `now()`,
            withdraw_reason: 'Tổ trưởng rút lại Thi công xong',
        })
            .where('task_id', '=', String(input.taskId))
            .where('request_type', 'in', ['AFTER', 'REINSPECT'])
            .where('status', '=', 'WAITING')
            .execute();
        await notify(trx, 'CONSTRUCTION_DONE_WITHDRAWN', { taskId: input.taskId });
    });
    return { ok: true, id: input.taskId };
};
