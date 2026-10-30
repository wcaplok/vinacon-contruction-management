import type { CommandResult } from '@vinacon/shared';
import { actionContext, requireContext } from '../authz/authorize';
import { ApiError } from '../db/errors';
import { withAction } from '../db/withAction';
import type { CommandHandler } from './types';

export const TASK_DELETE: CommandHandler<'TASK_DELETE'> = async (rawCtx, input) => {
  const ctx = requireContext(rawCtx);
  const taskId = await withAction(actionContext(ctx), 'DELETE_TASK', async (trx) => {
    const deleted = await trx.deleteFrom('task').where('id', '=', String(input.taskId)).returning('id').executeTakeFirst();
    if (!deleted) throw new ApiError('NOT_FOUND', 'Không tìm thấy Công việc');
    return Number(deleted.id);
  });
  return { ok: true, id: taskId } satisfies CommandResult;
};
