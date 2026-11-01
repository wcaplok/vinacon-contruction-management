import { sql } from 'kysely';
import { actionContext, requireContext } from '../authz/authorize';
import { ApiError } from '../db/errors';
import { withAction } from '../db/withAction';
export const CREW_CREATE = async (rawCtx, input) => {
    const ctx = requireContext(rawCtx);
    const crewId = await withAction(actionContext(ctx), 'CREW_CREATE', async (trx) => {
        const trade = await trx.selectFrom('trade').select('id').where('id', '=', input.tradeId).executeTakeFirst();
        if (!trade)
            throw new ApiError('NOT_FOUND', 'Không tìm thấy nghề');
        const leader = await trx
            .selectFrom('account')
            .select(['id', 'full_name', 'status'])
            .where('id', '=', String(input.leaderAccountId))
            .forUpdate()
            .executeTakeFirst();
        if (!leader)
            throw new ApiError('NOT_FOUND', 'Không tìm thấy tài khoản Tổ trưởng');
        if (leader.status !== 'ACTIVE')
            throw new ApiError('RULE', 'Tổ trưởng phải là tài khoản đang Hoạt động', { rule: 'FR-05' });
        const crew = await trx
            .insertInto('crew')
            .values({
            code: input.code.trim(),
            name: input.name.trim(),
            trade_id: trade.id,
            status: 'ACTIVE',
            note: input.note?.trim() || null,
        })
            .returning('id')
            .executeTakeFirstOrThrow();
        await trx.insertInto('crew_member').values({
            crew_id: crew.id,
            full_name: leader.full_name,
            role: 'LEADER',
            account_id: leader.id,
            valid_from: sql `vinacon.vn_today()`,
        }).execute();
        return Number(crew.id);
    });
    return { ok: true, id: crewId };
};
