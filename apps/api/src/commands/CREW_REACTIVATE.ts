import type { CommandResult } from '@vinacon/shared';
import { actionContext, requireContext } from '../authz/authorize';
import { ApiError } from '../db/errors';
import { withAction } from '../db/withAction';
import type { CommandHandler } from './types';

export const CREW_REACTIVATE: CommandHandler<'CREW_REACTIVATE'> = async (rawCtx, input) => {
  const ctx = requireContext(rawCtx);
  const row = await withAction(actionContext(ctx), 'CREW_REACTIVATE', async (trx) => {
    const crew = await trx.selectFrom('crew').select(['id', 'status']).where('id', '=', String(input.crewId)).forUpdate().executeTakeFirst();
    if (!crew) throw new ApiError('NOT_FOUND', 'Không tìm thấy Tổ');
    if (crew.status === 'ACTIVE') throw new ApiError('RULE', 'Tổ đang ở trạng thái Hoạt động', { rule: 'FR-05' });
    return trx.updateTable('crew').set({ status: 'ACTIVE' }).where('id', '=', crew.id).returning('id').executeTakeFirstOrThrow();
  });
  return { ok: true, id: Number(row.id) } satisfies CommandResult;
};
