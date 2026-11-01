import type { CommandResult } from '@vinacon/shared';
import { MESSAGES } from '@vinacon/shared';
import { sql } from 'kysely';
import { actionContext, requireContext } from '../authz/authorize';
import { ApiError } from '../db/errors';
import { withAction } from '../db/withAction';
import type { CommandHandler } from './types';

export const REVIEW_REQUEST_WITHDRAW: CommandHandler<'REVIEW_REQUEST_WITHDRAW'> = async (rawCtx, input) => {
  const ctx = requireContext(rawCtx);
  await withAction(actionContext(ctx), 'REVIEW_REQUEST_WITHDRAW', async (trx) => {
    const request = await trx.selectFrom('review_request')
      .select(['id', 'status'])
      .where('id', '=', String(input.reviewRequestId))
      .forUpdate()
      .executeTakeFirst();
    if (!request) throw new ApiError('NOT_FOUND', 'Không tìm thấy yêu cầu xem xét');
    if (request.status !== 'PENDING') {
      throw new ApiError('RULE', 'Chỉ rút được yêu cầu xem xét đang chờ xét', { rule: 'FR-20' });
    }

    await trx.updateTable('review_request').set({
      status: 'WITHDRAWN',
      withdrawn_at: sql`now()`,
      withdraw_reason: MESSAGES.LEADER_WITHDRAW_REASON,
    }).where('id', '=', request.id).execute();
  }, { reason: MESSAGES.LEADER_WITHDRAW_REASON });

  return { ok: true, id: input.reviewRequestId } satisfies CommandResult;
};
