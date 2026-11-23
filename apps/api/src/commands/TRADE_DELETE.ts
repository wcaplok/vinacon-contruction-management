import type { CommandResult } from '@vinacon/shared';
import { actionContext, requireContext } from '../authz/authorize';
import { ApiError } from '../db/errors';
import { withAction } from '../db/withAction';
import type { CommandHandler } from './types';

export const TRADE_DELETE: CommandHandler<'TRADE_DELETE'> = async (rawCtx, input) => {
  const ctx = requireContext(rawCtx);
  await withAction(actionContext(ctx), 'TRADE_DELETE', async (trx) => {
    const current = await trx.selectFrom('trade').select(['id', 'name']).where('id', '=', input.tradeId).forUpdate().executeTakeFirst();
    if (!current) throw new ApiError('NOT_FOUND', 'Không tìm thấy nghề');

    const crewUsage = await trx
      .selectFrom('crew')
      .select(({ fn }) => fn.countAll().as('count'))
      .where('trade_id', '=', current.id)
      .executeTakeFirstOrThrow();
    const workTypeUsage = await trx
      .selectFrom('work_type')
      .select(({ fn }) => fn.countAll().as('count'))
      .where('trade_id', '=', current.id)
      .executeTakeFirstOrThrow();
    const crewCount = Number(crewUsage.count);
    const workTypeCount = Number(workTypeUsage.count);

    if (crewCount > 0 || workTypeCount > 0) {
      throw new ApiError(
        'BLOCKED',
        `Chưa xóa được nghề “${current.name}” vì đang được ${crewCount} Tổ và ${workTypeCount} Loại công việc sử dụng.`,
        { rule: 'FR-05' },
      );
    }

    await trx.deleteFrom('trade').where('id', '=', current.id).execute();
  });
  return { ok: true, id: input.tradeId } satisfies CommandResult;
};
