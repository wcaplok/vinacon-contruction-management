import type { Updateable } from 'kysely';
import type { CommandResult } from '@vinacon/shared';
import type { DB } from '../db/types';
import { actionContext, requireContext } from '../authz/authorize';
import { ApiError } from '../db/errors';
import { withAction } from '../db/withAction';
import type { CommandHandler } from './types';

export const CREW_MEMBER_EDIT: CommandHandler<'CREW_MEMBER_EDIT'> = async (rawCtx, input) => {
  const ctx = requireContext(rawCtx);
  const values: Updateable<DB['crew_member']> = {};
  if (input.fullName !== undefined) values.full_name = input.fullName.trim();
  if (input.note !== undefined) values.note = input.note?.trim() || null;
  if (input.validFrom !== undefined) values.valid_from = input.validFrom;
  if (input.validTo !== undefined) values.valid_to = input.validTo;
  if (Object.keys(values).length === 0) throw new ApiError('VALIDATION', 'Chưa có thông tin cần cập nhật');

  const id = await withAction(actionContext(ctx), 'CREW_MEMBER_EDIT', async (trx) => {
    const member = await trx.selectFrom('crew_member')
      .select(['id', 'role'])
      .where('id', '=', String(input.crewMemberId))
      .forUpdate()
      .executeTakeFirst();
    if (!member) throw new ApiError('NOT_FOUND', 'Không tìm thấy thành viên Tổ');
    if (member.role !== 'WORKER') {
      throw new ApiError('RULE', 'Dòng Tổ trưởng không sửa tại đây; dùng chức năng Đổi Tổ trưởng', { rule: 'FR-06' });
    }

    const updated = await trx.updateTable('crew_member')
      .set(values)
      .where('id', '=', member.id)
      .returning('id')
      .executeTakeFirst();
    if (!updated) throw new ApiError('NOT_FOUND', 'Không tìm thấy thành viên Tổ');
    return Number(updated.id);
  });
  return { ok: true, id } satisfies CommandResult;
};
