import type { CommandResult } from '@vinacon/shared';
import { actionContext, requireContext } from '../authz/authorize';
import { ApiError, blockersForOpenCrewTasks } from '../db/errors';
import { withAction } from '../db/withAction';
import type { CommandHandler } from './types';

export const CREW_DEACTIVATE: CommandHandler<'CREW_DEACTIVATE'> = async (rawCtx, input) => {
  const ctx = requireContext(rawCtx);
  try {
    await withAction(actionContext(ctx), 'CREW_DEACTIVATE', async (trx) => {
      const crew = await trx.selectFrom('crew').select(['id', 'status']).where('id', '=', String(input.crewId)).forUpdate().executeTakeFirst();
      if (!crew) throw new ApiError('NOT_FOUND', 'Không tìm thấy Tổ');
      if (crew.status === 'INACTIVE') throw new ApiError('RULE', 'Tổ đã ở trạng thái Ngừng hoạt động', { rule: 'FR-05' });
      await trx.updateTable('crew').set({ status: 'INACTIVE' }).where('id', '=', crew.id).execute();
    });
  } catch (error) {
    if (error instanceof ApiError && error.rule === 'FR-05' && /^Tổ còn \d+ Công việc chưa Hoàn tất hoặc Đã hủy$/.test(error.message)) {
      const blockers = await blockersForOpenCrewTasks(input.crewId);
      throw new ApiError('BLOCKED', error.message, { rule: 'FR-05', blockers });
    }
    throw error;
  }
  return { ok: true, id: input.crewId } satisfies CommandResult;
};
