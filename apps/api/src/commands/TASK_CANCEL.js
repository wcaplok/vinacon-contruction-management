import { sql } from 'kysely';
import { actionContext, requireContext } from '../authz/authorize';
import { ApiError } from '../db/errors';
import { setAction, withAction } from '../db/withAction';
import { notify } from '../services/notify';
export const TASK_CANCEL = async (rawCtx, input) => {
    const ctx = requireContext(rawCtx);
    const reason = input.reason.trim();
    const dependents = await withAction(actionContext(ctx), 'CANCEL', async (trx) => {
        const task = await trx.selectFrom('task')
            .select(['id', 'status'])
            .where('id', '=', String(input.taskId))
            .forUpdate()
            .executeTakeFirst();
        if (!task)
            throw new ApiError('NOT_FOUND', 'Không tìm thấy Công việc');
        const transition = await trx.selectFrom('task_transition_rule')
            .select('rule_no')
            .where('from_status', '=', task.status)
            .where('action', '=', 'CANCEL')
            .where('to_status', '=', 'CANCELLED')
            .executeTakeFirst();
        if (!transition)
            throw new ApiError('RULE', 'Không thể hủy Công việc ở trạng thái hiện tại');
        const waitingInspectionRequests = await trx.selectFrom('inspection_request')
            .select('id')
            .where('task_id', '=', String(input.taskId))
            .where('status', 'in', ['WAITING', 'ON_HOLD'])
            .forUpdate()
            .execute();
        await setAction(trx, 'CANCEL', reason);
        await trx.updateTable('task')
            .set({
            status: 'CANCELLED',
        })
            .where('id', '=', String(input.taskId))
            .executeTakeFirstOrThrow();
        await notify(trx, 'TASK_CANCELLED', {
            taskId: input.taskId,
            reason,
            includeProjectQcs: waitingInspectionRequests.length > 0,
        });
        const cleanupReason = `Hủy Công việc: ${reason}`;
        await setAction(trx, 'CANCEL_CLEANUP', cleanupReason);
        await trx.updateTable('inspection_request')
            .set({ status: 'WITHDRAWN', closed_at: sql `now()`, withdraw_reason: cleanupReason })
            .where('task_id', '=', String(input.taskId))
            .where('status', 'in', ['WAITING', 'ON_HOLD'])
            .execute();
        await trx.updateTable('review_request')
            .set({ status: 'WITHDRAWN', withdrawn_at: sql `now()`, withdraw_reason: cleanupReason })
            .where('task_id', '=', String(input.taskId))
            .where('status', '=', 'PENDING')
            .execute();
        await trx.updateTable('start_exception')
            .set({ status: 'WITHDRAWN', closed_at: sql `now()`, close_reason: cleanupReason })
            .where('task_id', '=', String(input.taskId))
            .where('status', '=', 'PENDING')
            .execute();
        return trx.selectFrom('task_predecessor as predecessor')
            .innerJoin('task as dependent', 'dependent.id', 'predecessor.task_id')
            .innerJoin('area', 'area.id', 'dependent.area_id')
            .select([
            'dependent.id as id',
            'dependent.code as code',
            'dependent.name as name',
            'dependent.status as status',
            'area.code as areaCode',
        ])
            .where('predecessor.predecessor_id', '=', String(input.taskId))
            .orderBy('dependent.code')
            .execute();
    });
    return {
        ok: true,
        id: input.taskId,
        status: 'CANCELLED',
        data: {
            dependents: dependents.map((item) => ({ ...item, id: Number(item.id) })),
        },
    };
};
