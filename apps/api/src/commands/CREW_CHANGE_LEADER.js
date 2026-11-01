import { sql } from 'kysely';
import { actionContext, requireContext } from '../authz/authorize';
import { ApiError } from '../db/errors';
import { withAction } from '../db/withAction';
import { reassignForCrewLeaderChange } from '../services/issue-handler';
import { notify } from '../services/notify';
export const CREW_CHANGE_LEADER = async (rawCtx, input) => {
    const ctx = requireContext(rawCtx);
    const reason = input.reason.trim();
    const id = await withAction(actionContext(ctx), 'CREW_CHANGE_LEADER', async (trx) => {
        const crew = await trx.selectFrom('crew')
            .select(['id', 'name'])
            .where('id', '=', String(input.crewId))
            .forUpdate()
            .executeTakeFirst();
        if (!crew)
            throw new ApiError('NOT_FOUND', 'Không tìm thấy Tổ');
        const newLeader = await trx.selectFrom('account')
            .select(['id', 'full_name', 'status'])
            .where('id', '=', String(input.newLeaderAccountId))
            .forUpdate()
            .executeTakeFirst();
        if (!newLeader)
            throw new ApiError('NOT_FOUND', 'Không tìm thấy tài khoản Tổ trưởng mới');
        if (newLeader.status !== 'ACTIVE') {
            throw new ApiError('RULE', 'Tổ trưởng phải là tài khoản đang Hoạt động', { rule: 'FR-07' });
        }
        const currentLeader = await trx.selectFrom('crew_member')
            .select(['id', 'account_id'])
            .where('crew_id', '=', crew.id)
            .where('role', '=', 'LEADER')
            .where('valid_to', 'is', null)
            .forUpdate()
            .executeTakeFirst();
        if (currentLeader && Number(currentLeader.account_id) === Number(newLeader.id)) {
            throw new ApiError('RULE', 'Tài khoản được chọn đang là Tổ trưởng hiện tại của Tổ', { rule: 'FR-07' });
        }
        if (currentLeader) {
            await trx.updateTable('crew_member')
                .set({ valid_to: sql `vinacon.vn_today()` })
                .where('id', '=', currentLeader.id)
                .execute();
        }
        const created = await trx.insertInto('crew_member').values({
            crew_id: crew.id,
            full_name: newLeader.full_name,
            role: 'LEADER',
            account_id: newLeader.id,
            valid_from: sql `vinacon.vn_today()`,
            valid_to: null,
            note: reason,
        }).returning('id').executeTakeFirstOrThrow();
        if (currentLeader?.account_id !== null && currentLeader?.account_id !== undefined) {
            await reassignForCrewLeaderChange(trx, Number(crew.id), Number(currentLeader.account_id));
        }
        await notify(trx, 'CREW_LEADER_CHANGED', {
            crewId: Number(crew.id),
            crewName: crew.name,
            newLeaderAccountId: Number(newLeader.id),
            newLeaderName: newLeader.full_name,
        });
        return Number(created.id);
    }, { reason });
    return { ok: true, id };
};
