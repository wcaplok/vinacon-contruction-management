import type { Updateable } from 'kysely';
import type { CommandResult } from '@vinacon/shared';
import type { DB } from '../db/types';
import { actionContext, requireContext } from '../authz/authorize';
import { ApiError } from '../db/errors';
import { withAction } from '../db/withAction';
import type { CommandHandler } from './types';

export const CREW_UPDATE: CommandHandler<'CREW_UPDATE'> = async (rawCtx, input) => {
  const ctx = requireContext(rawCtx);
  const values: Updateable<DB['crew']> = {};
  if (input.name !== undefined) values.name = input.name.trim();
  if (input.tradeId !== undefined) values.trade_id = input.tradeId;
  if (input.note !== undefined) values.note = input.note?.trim() || null;
  if (Object.keys(values).length === 0) throw new ApiError('VALIDATION', 'Chưa có thông tin cần cập nhật');

  const row = await withAction(actionContext(ctx), 'CREW_UPDATE', async (trx) => {
    if (input.tradeId !== undefined) {
      const trade = await trx.selectFrom('trade').select('id').where('id', '=', input.tradeId).executeTakeFirst();
      if (!trade) throw new ApiError('NOT_FOUND', 'Không tìm thấy nghề');
    }
    return trx
      .updateTable('crew')
      .set(values)
      .where('id', '=', String(input.crewId))
      .returning('id')
      .executeTakeFirst();
  });
  if (!row) throw new ApiError('NOT_FOUND', 'Không tìm thấy Tổ');
  return { ok: true, id: Number(row.id) } satisfies CommandResult;
};
