import type { CommandResult } from '@vinacon/shared';
import { actionContext, requireContext } from '../authz/authorize';
import { ApiError } from '../db/errors';
import { withAction } from '../db/withAction';
import { markNotificationRead } from '../services/notify';
import { publishQueryChanges } from '../services/query-changes';
import type { CommandHandler } from './types';

export const NOTIFICATION_MARK_READ: CommandHandler<'NOTIFICATION_MARK_READ'> = async (rawCtx, input) => {
  const ctx = requireContext(rawCtx);
  const changed = await withAction(actionContext(ctx), 'NOTIFICATION_MARK_READ', async (trx) => {
    const result = await markNotificationRead(trx, input.notificationId, ctx.accountId);
    if (result === null) throw new ApiError('NOT_FOUND', 'Không tìm thấy thông báo');
    return result;
  });
  if (changed) publishQueryChanges({ queries: ['NOTIFICATIONS'], projectIds: [] }, ctx.accountId);
  return { ok: true, id: input.notificationId } satisfies CommandResult;
};
