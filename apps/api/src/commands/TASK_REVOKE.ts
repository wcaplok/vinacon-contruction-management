import type { CommandResult } from '@vinacon/shared';
import { actionContext, requireContext } from '../authz/authorize';
import { withAction } from '../db/withAction';
import { revokeTask } from '../services/task-ops';
import type { CommandHandler } from './types';

export const TASK_REVOKE: CommandHandler<'TASK_REVOKE'> = async (rawCtx, input) => {
  const ctx = requireContext(rawCtx);
  await withAction(actionContext(ctx), 'REVOKE', async (trx) => {
    await revokeTask(trx, {
      taskId: input.taskId,
      reason: input.reason.trim(),
      actorAccountId: ctx.accountId,
      ...(input.newCrewId === undefined ? {} : { newCrewId: input.newCrewId }),
    });
  }, { reason: input.reason.trim() });
  return { ok: true, id: input.taskId } satisfies CommandResult;
};
