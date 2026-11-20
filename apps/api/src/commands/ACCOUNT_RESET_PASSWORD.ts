import bcrypt from 'bcryptjs';
import type { CommandResult } from '@vinacon/shared';
import { actionContext, requireContext } from '../authz/authorize';
import { ApiError } from '../db/errors';
import { withAction } from '../db/withAction';
import { temporaryPassword } from './auth';
import type { CommandHandler } from './types';

export const ACCOUNT_RESET_PASSWORD: CommandHandler<'ACCOUNT_RESET_PASSWORD'> = async (rawCtx, input) => {
  const ctx = requireContext(rawCtx);
  const tempPassword = temporaryPassword();
  const passwordHash = await bcrypt.hash(tempPassword, 10);
  const row = await withAction(actionContext(ctx), 'ACCOUNT_RESET_PASSWORD', async (trx) => {
    const updated = await trx
      .updateTable('account')
      .set({ password_hash: passwordHash, must_change_password: true, failed_login_count: 0, login_blocked_until: null })
      .where('id', '=', String(input.accountId))
      .returning('id')
      .executeTakeFirst();
    if (!updated) return null;

    await trx.updateTable('auth_session')
      .set({ device_platform: null, push_token: null })
      .where('account_id', '=', String(input.accountId))
      .where('channel', '=', 'MOBILE')
      .where('ended_at', 'is', null)
      .execute();
    return updated;
  });
  if (!row) throw new ApiError('NOT_FOUND', 'Không tìm thấy tài khoản');
  return { ok: true, id: Number(row.id), data: { tempPassword } } satisfies CommandResult;
};
