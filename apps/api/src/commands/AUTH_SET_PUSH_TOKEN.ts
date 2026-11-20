import type { CommandResult } from '@vinacon/shared';
import { actionContext, requireContext } from '../authz/authorize';
import { ApiError } from '../db/errors';
import { withAction } from '../db/withAction';
import type { CommandHandler } from './types';

export const AUTH_SET_PUSH_TOKEN: CommandHandler<'AUTH_SET_PUSH_TOKEN'> = async (rawCtx, input) => {
  const ctx = requireContext(rawCtx);
  if (ctx.channel !== 'MOBILE') {
    throw new ApiError('WRONG_CHANNEL', 'Chỉ phiên ứng dụng di động mới cập nhật được mã thông báo đẩy');
  }

  const updated = await withAction(actionContext(ctx), 'SET_PUSH_TOKEN', async (trx) => trx
    .updateTable('auth_session')
    .set(input.pushToken
      ? { device_platform: input.devicePlatform, push_token: input.pushToken }
      : { device_platform: null, push_token: null })
    .where('id', '=', ctx.sessionId)
    .where('account_id', '=', String(ctx.accountId))
    .where('channel', '=', 'MOBILE')
    .where('ended_at', 'is', null)
    .returning('id')
    .executeTakeFirst());

  if (!updated) throw new ApiError('NOT_FOUND', 'Không tìm thấy phiên ứng dụng di động đang hoạt động');
  return { ok: true, id: ctx.accountId } satisfies CommandResult;
};
