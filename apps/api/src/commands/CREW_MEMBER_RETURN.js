import { sql } from 'kysely';
import { actionContext, requireContext } from '../authz/authorize';
import { ApiError } from '../db/errors';
import { withAction } from '../db/withAction';
export const CREW_MEMBER_RETURN = async (rawCtx, input) => {
    const ctx = requireContext(rawCtx);
    const id = await withAction(actionContext(ctx), 'CREW_MEMBER_RETURN', async (trx) => {
        const member = await trx.selectFrom('crew_member')
            .select(['id', 'crew_id', 'full_name', 'role', 'valid_to', 'note'])
            .where('id', '=', String(input.crewMemberId))
            .forUpdate()
            .executeTakeFirst();
        if (!member)
            throw new ApiError('NOT_FOUND', 'Không tìm thấy thành viên Tổ');
        if (member.role !== 'WORKER') {
            throw new ApiError('RULE', 'Chỉ áp dụng cho thành viên có vai trò Công nhân', { rule: 'FR-06' });
        }
        if (member.valid_to === null) {
            throw new ApiError('RULE', 'Thành viên đang làm trong Tổ, chưa nghỉ', { rule: 'FR-06' });
        }
        // Cần xác thực khi khảo sát thực tế: crew_member không có mã Công nhân; tên và ghi chú là khóa nhận diện tạm.
        await trx.selectFrom('crew')
            .select('id')
            .where('id', '=', member.crew_id)
            .forUpdate()
            .executeTakeFirstOrThrow();
        const activeDuplicate = await trx.selectFrom('crew_member')
            .select('id')
            .where((eb) => eb.and([
            eb('crew_id', '=', member.crew_id),
            eb('full_name', '=', member.full_name),
            eb('role', '=', 'WORKER'),
            eb('valid_to', 'is', null),
        ]))
            .where(sql `note IS NOT DISTINCT FROM ${member.note}`)
            .executeTakeFirst();
        if (activeDuplicate) {
            throw new ApiError('RULE', 'Thành viên này đang làm trong Tổ', { rule: 'FR-06' });
        }
        const row = await trx.updateTable('crew_member')
            .set({ valid_from: sql `vinacon.vn_today()`, valid_to: null })
            .where('id', '=', member.id)
            .returning('id')
            .executeTakeFirstOrThrow();
        return Number(row.id);
    });
    return { ok: true, id };
};
