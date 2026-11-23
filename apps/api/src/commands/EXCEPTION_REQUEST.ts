import { EXCEPTION_STATUSES, type CommandResult } from '@vinacon/shared';
import { actionContext, requireContext } from '../authz/authorize';
import { ApiError } from '../db/errors';
import { withAction } from '../db/withAction';
import { notify } from '../services/notify';
import type { CommandHandler } from './types';

export const EXCEPTION_REQUEST: CommandHandler<'EXCEPTION_REQUEST'> = async (rawCtx, input) => {
  const ctx = requireContext(rawCtx);
  const id = await withAction(actionContext(ctx), 'EXCEPTION_REQUEST', async (trx) => {
    const task = await trx.selectFrom('task')
      .select('id')
      .where('id', '=', String(input.taskId))
      .forUpdate()
      .executeTakeFirst();
    if (!task) throw new ApiError('NOT_FOUND', 'Không tìm thấy Công việc');

    const assignment = await trx.selectFrom('crew_assignment')
      .select('id')
      .where('task_id', '=', task.id)
      .where('revoked_at', 'is', null)
      .forUpdate()
      .executeTakeFirst();
    if (!assignment) throw new ApiError('RULE', 'Công việc không còn được giao cho Tổ thực hiện', { rule: 'FR-24' });

    const pendingException = await trx.selectFrom('start_exception')
      .select('id')
      .where('task_id', '=', task.id)
      .where('status', '=', EXCEPTION_STATUSES[0])
      .executeTakeFirst();
    if (pendingException) {
      throw new ApiError('RULE', 'Công việc đang có yêu cầu ngoại lệ chờ Quản lý dự án duyệt', { rule: 'FR-24' });
    }

    const exception = await trx.insertInto('start_exception').values({
      task_id: task.id,
      assignment_id: assignment.id,
      requested_by: String(ctx.accountId),
      reason: input.reason.trim(),
      risk: input.risk.trim(),
      mitigation: input.mitigation.trim(),
    }).returning('id').executeTakeFirstOrThrow();

    if (input.checklistItemIds.length > 0) {
      await trx.insertInto('start_exception_item').values(input.checklistItemIds.map((checklistItemId) => ({
        exception_id: exception.id,
        checklist_item_id: String(checklistItemId),
      }))).execute();
    }
    if (input.predecessorTaskIds.length > 0) {
      await trx.insertInto('start_exception_item').values(input.predecessorTaskIds.map((predecessorTaskId) => ({
        exception_id: exception.id,
        predecessor_task_id: String(predecessorTaskId),
      }))).execute();
    }

    await notify(trx, 'EXCEPTION_REQUESTED', { exceptionId: Number(exception.id) });
    return Number(exception.id);
  }, { reason: input.reason.trim() });

  return { ok: true, id } satisfies CommandResult;
};
