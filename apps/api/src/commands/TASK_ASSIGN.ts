import type { CommandResult } from '@vinacon/shared';
import { actionContext, requireContext } from '../authz/authorize';
import { setAction, withAction } from '../db/withAction';
import { notify } from '../services/notify';
import type { CommandHandler } from './types';

export const TASK_ASSIGN: CommandHandler<'TASK_ASSIGN'> = async (rawCtx, input) => {
  const ctx = requireContext(rawCtx);
  const taskIds = [...new Set(input.taskIds.map(String))];

  await withAction(actionContext(ctx), 'ASSIGN', async (trx) => {
    for (const taskId of taskIds) {
      await setAction(trx, 'ASSIGN');
      await trx.insertInto('crew_assignment').values({
        task_id: taskId,
        crew_id: String(input.crewId),
        assigned_by: String(ctx.accountId),
      }).execute();
      await trx.updateTable('task')
        .set({ status: 'AWAITING_ACCEPTANCE' })
        .where('id', '=', taskId)
        .execute();
      await notify(trx, 'TASK_ASSIGNED', { taskId: Number(taskId) });
    }
  });

  return { ok: true, id: Number(taskIds[0]), data: { taskIds: taskIds.map(Number) } } satisfies CommandResult;
};
