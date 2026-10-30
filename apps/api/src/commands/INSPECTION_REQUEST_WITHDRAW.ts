import type { CommandResult } from '@vinacon/shared';
import { sql } from 'kysely';
import { actionContext, requireContext } from '../authz/authorize';
import { ApiError } from '../db/errors';
import { withAction } from '../db/withAction';
import type { CommandHandler } from './types';

export const INSPECTION_REQUEST_WITHDRAW: CommandHandler<'INSPECTION_REQUEST_WITHDRAW'> = async (rawCtx, input) => {
  const ctx = requireContext(rawCtx);
  await withAction(actionContext(ctx), 'INSPECTION_REQUEST_WITHDRAW', async (trx) => {
    const request = await trx.selectFrom('inspection_request')
      .select(['id', 'request_type as type', 'status'])
      .where('id', '=', String(input.requestId))
      .forUpdate()
      .executeTakeFirst();
    if (!request) throw new ApiError('NOT_FOUND', 'Không tìm thấy yêu cầu kiểm');
    if (request.type !== 'BEFORE' || request.status !== 'WAITING') {
      throw new ApiError('RULE', 'Chỉ rút được yêu cầu kiểm mốc trước thi công đang chờ QC', { rule: 'FR-23' });
    }

    await trx.updateTable('inspection_request').set({
      status: 'WITHDRAWN',
      closed_at: sql`now()`,
      withdraw_reason: 'Tổ trưởng rút',
    }).where('id', '=', request.id).execute();
  });

  return { ok: true, id: input.requestId } satisfies CommandResult;
};
