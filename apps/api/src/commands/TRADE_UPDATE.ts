import type { CommandResult } from '@vinacon/shared';
import { actionContext, requireContext } from '../authz/authorize';
import { ApiError } from '../db/errors';
import { withAction } from '../db/withAction';
import type { CommandHandler } from './types';

export const TRADE_UPDATE: CommandHandler<'TRADE_UPDATE'> = async (rawCtx, input) => {
  const ctx = requireContext(rawCtx);
  const tradeId = await withAction(actionContext(ctx), 'TRADE_UPDATE', async (trx) => {
    const current = await trx.selectFrom('trade').select('id').where('id', '=', input.tradeId).forUpdate().executeTakeFirst();
    if (!current) throw new ApiError('NOT_FOUND', 'Không tìm thấy nghề');

    await trx.updateTable('trade').set({ name: input.name }).where('id', '=', current.id).execute();
    return Number(current.id);
  });
  return { ok: true, id: tradeId } satisfies CommandResult;
};
