import type { CommandResult } from '@vinacon/shared';
import { actionContext, requireContext } from '../authz/authorize';
import { ApiError } from '../db/errors';
import { withAction } from '../db/withAction';
import type { CommandHandler } from './types';

export const ACCOUNT_UNLOCK: CommandHandler<'ACCOUNT_UNLOCK'> = async (rawCtx, input) => {
  const ctx = requireContext(rawCtx);
  const row = await withAction(actionContext(ctx), 'ACCOUNT_UNLOCK', async (trx) =>
    trx
      .updateTable('account')
      .set({ status: 'ACTIVE', lock_reason: null, locked_at: null, failed_login_count: 0, login_blocked_until: null })
      .where('id', '=', String(input.accountId))
      .returning('id')
      .executeTakeFirst(),
  );
  if (!row) throw new ApiError('NOT_FOUND', 'Không tìm thấy tài khoản');
  return { ok: true, id: Number(row.id) } satisfies CommandResult;
};
