import type { CommandResult } from '@vinacon/shared';
import { actionContext, requireContext } from '../authz/authorize';
import { ApiError } from '../db/errors';
import { setAction, withAction } from '../db/withAction';
import { notify } from '../services/notify';
import type { CommandHandler } from './types';

export const TASK_SUSPEND: CommandHandler<'TASK_SUSPEND'> = async (rawCtx, input) => {
  const ctx = requireContext(rawCtx);
  const reason = input.reason.trim();

  await withAction(actionContext(ctx), 'SUSPEND', async (trx) => {
      const waitingRequests = await trx.selectFrom('inspection_request')
        .select('id')
        .where('task_id', '=', String(input.taskId))
        .where('status', '=', 'WAITING')
        .forUpdate()
        .execute();
    const task = await trx.selectFrom('task')
      .select('id')
      .where('id', '=', String(input.taskId))
      .forUpdate()
      .executeTakeFirst();
    if (!task) throw new ApiError('NOT_FOUND', 'Không tìm thấy Công việc');

    await setAction(trx, 'SUSPEND', reason);
    await trx.updateTable('task')
      .set({ status: 'SUSPENDED' })
      .where('id', '=', String(input.taskId))
      .execute();
    await trx.updateTable('inspection_request')
      .set({ status: 'ON_HOLD' })
      .where('task_id', '=', String(input.taskId))
      .where('status', '=', 'WAITING')
      .execute();

    await notify(trx, 'TASK_SUSPENDED', {
      taskId: input.taskId,
      reason,
        includeProjectQcs: waitingRequests.length > 0,
    });
  });

  return { ok: true, id: input.taskId } satisfies CommandResult;
};
