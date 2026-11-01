import { sql } from 'kysely';
import { actionContext, requireContext } from '../authz/authorize';
import { ApiError } from '../db/errors';
import { setAction, withAction } from '../db/withAction';
import { notify } from '../services/notify';
export const TASK_REQUEST_REVISION = async (rawCtx, input) => {
    const ctx = requireContext(rawCtx);
    const reason = input.reason.trim();
    if (!reason)
        throw new ApiError('VALIDATION', 'Lý do yêu cầu xem lại không được để trống', { fields: { reason: 'Bắt buộc nhập lý do' } });
    await withAction(actionContext(ctx), 'REQUEST_REVISION', async (trx) => {
        const task = await trx.selectFrom('task')
            .select(['id', 'status'])
            .where('id', '=', String(input.taskId))
            .forUpdate()
            .executeTakeFirst();
        if (!task)
            throw new ApiError('NOT_FOUND', 'Không tìm thấy Công việc');
        if (task.status !== 'CREW_REPORTED') {
            throw new ApiError('RULE', 'Chỉ yêu cầu xem lại khi Công việc ở trạng thái Đã báo cáo cấp tổ', { rule: 'RL-09' });
        }
        const report = await trx.selectFrom('crew_report')
            .select('id')
            .where('task_id', '=', String(task.id))
            .orderBy('submission_no', 'desc')
            .forUpdate()
            .executeTakeFirst();
        if (!report)
            throw new ApiError('RULE', 'Chưa có báo cáo cấp tổ để yêu cầu xem lại', { rule: 'RL-09' });
        await trx.updateTable('crew_report')
            .set({
            revision_reason: reason,
            reviewed_by: String(ctx.accountId),
            reviewed_at: sql `now()`,
        })
            .where('id', '=', report.id)
            .execute();
        await setAction(trx, 'REQUEST_REVISION', reason);
        await trx.updateTable('task')
            .set({ status: 'PASSED' })
            .where('id', '=', String(task.id))
            .executeTakeFirstOrThrow();
        await notify(trx, 'REVISION_REQUESTED', { taskId: input.taskId, reason });
    });
    return { ok: true, id: input.taskId };
};
