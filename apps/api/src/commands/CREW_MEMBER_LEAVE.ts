import { sql } from 'kysely';
import type { CommandResult } from '@vinacon/shared';
import { actionContext, requireContext } from '../authz/authorize';
import { ApiError } from '../db/errors';
import { withAction } from '../db/withAction';
import type { CommandHandler } from './types';

export const CREW_MEMBER_LEAVE: CommandHandler<'CREW_MEMBER_LEAVE'> = async (rawCtx, input) => {
  const ctx = requireContext(rawCtx);
  await withAction(actionContext(ctx), 'CREW_MEMBER_LEAVE', async (trx) => {
    const member = await trx.selectFrom('crew_member')
      .select(['id', 'role', 'valid_to'])
      .where('id', '=', String(input.crewMemberId))
      .forUpdate()
      .executeTakeFirst();
    if (!member) throw new ApiError('NOT_FOUND', 'Không tìm thấy thành viên Tổ');
    if (member.role !== 'WORKER') {
      throw new ApiError('RULE', 'Dòng Tổ trưởng không thực hiện thao tác Nghỉ; dùng Đổi Tổ trưởng', { rule: 'FR-06' });
    }
    if (member.valid_to !== null) {
      throw new ApiError('RULE', 'Thành viên đã nghỉ ở đợt này', { rule: 'FR-06' });
    }

    await trx.updateTable('crew_member')
      .set({ valid_to: sql`vinacon.vn_today()` })
      .where('id', '=', member.id)
      .execute();
  });
  return { ok: true, id: input.crewMemberId } satisfies CommandResult;
};
