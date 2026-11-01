import type { CommandResult } from '@vinacon/shared';
import { actionContext, requireContext } from '../authz/authorize';
import { ApiError } from '../db/errors';
import { withAction } from '../db/withAction';
import { markNotificationRead } from '../services/notify';
import type { CommandHandler } from './types';

export const NOTIFICATION_MARK_READ: CommandHandler<'NOTIFICATION_MARK_READ'> = async (rawCtx, input) => {
  const ctx = requireContext(rawCtx);
  await withAction(actionContext(ctx), 'NOTIFICATION_MARK_READ', async (trx) => {
    const updated = await markNotificationRead(trx, input.notificationId, ctx.accountId);
    if (!updated) throw new ApiError('NOT_FOUND', 'Không tìm thấy thông báo');
  });
  return { ok: true, id: input.notificationId } satisfies CommandResult;
};
