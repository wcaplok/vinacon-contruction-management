import { actionContext, requireContext } from '../authz/authorize';
import { ApiError } from '../db/errors';
import { setAction, withAction } from '../db/withAction';
export const TASK_SET_PREDECESSORS = async (rawCtx, input) => {
    const ctx = requireContext(rawCtx);
    const taskId = await withAction(actionContext(ctx), 'ADD_PREDECESSOR', async (trx) => {
        const task = await trx
            .selectFrom('task')
            .select(['id', 'project_id as projectId', 'status'])
            .where('id', '=', String(input.taskId))
            .forUpdate()
            .executeTakeFirst();
        if (!task)
            throw new ApiError('NOT_FOUND', 'Không tìm thấy Công việc');
        if (!['UNASSIGNED', 'AWAITING_ACCEPTANCE', 'ACCEPTED'].includes(task.status)) {
            throw new ApiError('RULE', 'Chỉ thêm, bớt việc tiền nhiệm khi Công việc chưa Đang thực hiện', { rule: 'FR-17' });
        }
        const current = await trx
            .selectFrom('task_predecessor')
            .select('predecessor_id as predecessorId')
            .where('task_id', '=', task.id)
            .execute();
        const currentIds = new Set(current.map((row) => String(row.predecessorId)));
        const nextIds = new Set(input.predecessorIds.map(String));
        const removedIds = [...currentIds].filter((id) => !nextIds.has(id));
        const addedIds = [...nextIds].filter((id) => !currentIds.has(id));
        if (nextIds.has(String(task.id))) {
            throw new ApiError('RULE', 'Không chọn chính Công việc này làm việc tiền nhiệm', { rule: 'FR-17' });
        }
        if (addedIds.length > 0) {
            const sameProjectTasks = await trx
                .selectFrom('task')
                .select('id')
                .where('project_id', '=', task.projectId)
                .where('id', 'in', addedIds)
                .execute();
            if (sameProjectTasks.length !== addedIds.length) {
                throw new ApiError('RULE', 'Chỉ chọn được Công việc cùng dự án, khác chính nó, chưa Đã hủy', { rule: 'FR-17' });
            }
        }
        if (removedIds.length > 0) {
            await setAction(trx, 'REMOVE_PREDECESSOR');
            await trx
                .deleteFrom('task_predecessor')
                .where('task_id', '=', task.id)
                .where('predecessor_id', 'in', removedIds)
                .execute();
        }
        if (addedIds.length > 0) {
            await setAction(trx, 'ADD_PREDECESSOR');
            await trx.insertInto('task_predecessor').values(addedIds.map((predecessorId) => ({
                task_id: task.id,
                predecessor_id: predecessorId,
                project_id: task.projectId,
                created_by: String(ctx.accountId),
            }))).execute();
        }
        return Number(task.id);
    });
    return { ok: true, id: taskId };
};
