import type { CommandResult } from '@vinacon/shared';
import type { Updateable } from 'kysely';
import type { DB } from '../db/types';
import { actionContext, requireContext } from '../authz/authorize';
import { ApiError } from '../db/errors';
import { withAction } from '../db/withAction';
import type { CommandHandler } from './types';

export const ACCOUNT_UPDATE: CommandHandler<'ACCOUNT_UPDATE'> = async (rawCtx, input) => {
  const ctx = requireContext(rawCtx);
  const values: Updateable<DB['account']> = {};
  if (input.fullName !== undefined) values.full_name = input.fullName;
  if (input.phone !== undefined) values.phone = input.phone;
  if (input.email !== undefined) values.email = input.email;
  if (input.jobTitle !== undefined) values.job_title = input.jobTitle ?? null;
  if (input.isAdmin !== undefined) values.is_admin = input.isAdmin;
  if (Object.keys(values).length === 0) throw new ApiError('VALIDATION', 'Chưa có thông tin cần cập nhật');
  const row = await withAction(actionContext(ctx), 'ACCOUNT_UPDATE', async (trx) =>
    trx.updateTable('account').set(values).where('id', '=', String(input.accountId)).returning('id').executeTakeFirst(),
  );
  if (!row) throw new ApiError('NOT_FOUND', 'Không tìm thấy tài khoản');
  return { ok: true, id: Number(row.id) } satisfies CommandResult;
};
