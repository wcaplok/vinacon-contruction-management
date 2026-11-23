import type { CommandResult } from '@vinacon/shared';
import { actionContext, requireContext } from '../authz/authorize';
import { withAction } from '../db/withAction';
import type { CommandHandler } from './types';

export const TRADE_CREATE: CommandHandler<'TRADE_CREATE'> = async (rawCtx, input) => {
  const ctx = requireContext(rawCtx);
  const row = await withAction(actionContext(ctx), 'TRADE_CREATE', async (trx) =>
    trx.insertInto('trade').values({ name: input.name }).returning('id').executeTakeFirstOrThrow(),
  );
  return { ok: true, id: Number(row.id) } satisfies CommandResult;
};
