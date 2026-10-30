import type { CommandResult } from '@vinacon/shared';
import { actionContext, requireContext } from '../authz/authorize';
import { ApiError } from '../db/errors';
import { db } from '../db/kysely';
import { setAction, withAction } from '../db/withAction';
import { notify } from '../services/notify';
import { loadTaskStartBlockers } from '../services/task-start-blockers';
import type { CommandHandler } from './types';

export const TASK_START: CommandHandler<'TASK_START'> = async (rawCtx, input) => {
  const ctx = requireContext(rawCtx);
  let taskCode = '';
  let taskName = '';

  try {
    await withAction(actionContext(ctx), 'START', async (trx) => {
      const task = await trx.selectFrom('task')
        .select(['id', 'code', 'name'])
        .where('id', '=', String(input.taskId))
        .forUpdate()
        .executeTakeFirst();
      if (!task) throw new ApiError('NOT_FOUND', 'Không tìm thấy Công việc');
      taskCode = task.code;
      taskName = task.name;

      await setAction(trx, 'START');
      await trx.updateTable('task')
        .set({ status: 'IN_PROGRESS' })
        .where('id', '=', task.id)
        .execute();
      await notify(trx, 'TASK_STARTED', { taskId: input.taskId, actorAccountId: ctx.accountId });
    });
  } catch (error) {
    if (error instanceof ApiError && error.rule === 'FR-25' && taskCode && taskName) {
      const blockers = await loadTaskStartBlockers(db, input.taskId);
      throw new ApiError(
        'BLOCKED',
        `Chưa bắt đầu được ${taskCode} ${taskName}. Còn thiếu ${blockers.length} điều kiện.`,
        { rule: 'FR-25', blockers },
      );
    }
    throw error;
  }

  return { ok: true, id: input.taskId } satisfies CommandResult;
};
