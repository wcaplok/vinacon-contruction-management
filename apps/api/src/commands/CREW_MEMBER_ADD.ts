import { sql } from 'kysely';
import type { CommandResult } from '@vinacon/shared';
import { actionContext, requireContext } from '../authz/authorize';
import { ApiError } from '../db/errors';
import { withAction } from '../db/withAction';
import type { CommandHandler } from './types';

export const CREW_MEMBER_ADD: CommandHandler<'CREW_MEMBER_ADD'> = async (rawCtx, input) => {
  const ctx = requireContext(rawCtx);
  const id = await withAction(actionContext(ctx), 'CREW_MEMBER_ADD', async (trx) => {
    const crew = await trx.selectFrom('crew').select('id').where('id', '=', String(input.crewId)).executeTakeFirst();
    if (!crew) throw new ApiError('NOT_FOUND', 'Không tìm thấy Tổ');

    const row = await trx.insertInto('crew_member').values({
      crew_id: crew.id,
      full_name: input.fullName.trim(),
      role: 'WORKER',
      account_id: null,
      valid_from: sql`vinacon.vn_today()`,
      valid_to: null,
      note: input.note?.trim() || null,
    }).returning('id').executeTakeFirstOrThrow();
    return Number(row.id);
  });
  return { ok: true, id } satisfies CommandResult;
};
