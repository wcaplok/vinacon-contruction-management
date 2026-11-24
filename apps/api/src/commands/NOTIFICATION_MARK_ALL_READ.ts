import type { CommandResult } from '@vinacon/shared';
import { actionContext, requireContext } from '../authz/authorize';
import { withAction } from '../db/withAction';
import { markAllNotificationsRead } from '../services/notify';
import { publishQueryChanges } from '../services/query-changes';
import type { CommandHandler } from './types';

export const NOTIFICATION_MARK_ALL_READ: CommandHandler<'NOTIFICATION_MARK_ALL_READ'> = async (rawCtx, input) => {
  const ctx = requireContext(rawCtx);
  const updated = await withAction(actionContext(ctx), 'NOTIFICATION_MARK_ALL_READ', (trx) =>
    markAllNotificationsRead(trx, ctx.accountId, input.projectId));
  if (updated > 0n) publishQueryChanges({ queries: ['NOTIFICATIONS'], projectIds: [] }, ctx.accountId);
  return { ok: true, id: null } satisfies CommandResult;
};
