import { sql } from 'kysely';
import { actionContext, requireContext } from '../authz/authorize';
import { ApiError } from '../db/errors';
import { setAction, withAction } from '../db/withAction';
import { loadTaskCompleteBlockers } from '../services/task-complete-blockers';
import { notify } from '../services/notify';
export const TASK_CONFIRM_COMPLETE = async (rawCtx, input) => {
    const ctx = requireContext(rawCtx);
    await withAction(actionContext(ctx), 'CONFIRM_COMPLETE', async (trx) => {
        const task = await trx.selectFrom('task')
            .select(['id', 'status', 'code', 'name'])
            .where('id', '=', String(input.taskId))
            .forUpdate()
            .executeTakeFirst();
        if (!task)
            throw new ApiError('NOT_FOUND', 'Không tìm thấy Công việc');
        if (task.status !== 'CREW_REPORTED') {
            throw new ApiError('RULE', 'Chỉ xác nhận Hoàn tất khi Công việc ở trạng thái Đã báo cáo cấp tổ', { rule: 'RL-09' });
        }
        const blockers = await loadTaskCompleteBlockers(trx, Number(task.id), ctx.accountId, ctx.channel);
        if (blockers.length > 0) {
            const selfConfirm = blockers.some((blocker) => blocker.kind === 'SELF_CONFIRM');
            if (selfConfirm) {
                throw new ApiError('BLOCKED', 'Bạn đang là Tổ trưởng của Tổ thực hiện; không tự xác nhận Hoàn tất (RL-05).', {
                    rule: 'RL-05',
                    blockers,
                });
            }
            throw new ApiError('BLOCKED', `Chưa xác nhận Hoàn tất được ${task.code} ${task.name}. Còn ${blockers.length} mục phải xử lý trước.`, {
                rule: 'RL-17',
                blockers,
            });
        }
        const report = await trx.selectFrom('crew_report')
            .select('id')
            .where('task_id', '=', String(task.id))
            .orderBy('submission_no', 'desc')
            .forUpdate()
            .executeTakeFirst();
        if (!report)
            throw new ApiError('RULE', 'Chưa có báo cáo cấp tổ để xác nhận Hoàn tất', { rule: 'RL-09' });
        await trx.updateTable('crew_report')
            .set({
            reviewed_by: String(ctx.accountId),
            reviewed_at: sql `now()`,
        })
            .where('id', '=', report.id)
            .execute();
        await setAction(trx, 'CONFIRM_COMPLETE');
        await trx.updateTable('task')
            .set({ status: 'COMPLETED' })
            .where('id', '=', String(task.id))
            .executeTakeFirstOrThrow();
        await notify(trx, 'TASK_COMPLETED', { taskId: input.taskId });
        await notify(trx, 'PREDECESSORS_READY', { taskId: input.taskId });
    });
    return { ok: true, id: input.taskId };
};
