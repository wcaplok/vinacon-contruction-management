import { actionContext, requireContext } from '../authz/authorize';
import { ApiError } from '../db/errors';
import { withAction } from '../db/withAction';
export const MEMBER_ADD = async (rawCtx, input) => {
    const ctx = requireContext(rawCtx);
    const memberId = await withAction(actionContext(ctx), 'MEMBER_ADD', async (trx) => {
        const project = await trx
            .selectFrom('project')
            .select(['id', 'status'])
            .where('id', '=', String(input.projectId))
            .forUpdate()
            .executeTakeFirst();
        if (!project)
            throw new ApiError('NOT_FOUND', 'Không tìm thấy dự án');
        if (project.status === 'CLOSED') {
            throw new ApiError('RULE', 'Dự án Đã kết thúc chỉ còn để xem và tra cứu; mở lại dự án trước', { rule: 'FR-09' });
        }
        const account = await trx
            .selectFrom('account')
            .select(['id', 'status'])
            .where('id', '=', String(input.accountId))
            .executeTakeFirst();
        if (!account)
            throw new ApiError('NOT_FOUND', 'Không tìm thấy tài khoản');
        if (account.status !== 'ACTIVE') {
            throw new ApiError('RULE', 'Tài khoản phải đang Hoạt động', { rule: 'FR-11' });
        }
        if (input.role !== 'COORDINATOR' && input.areaIds.length > 0) {
            throw new ApiError('RULE', 'Khu vực phụ trách chỉ gán cho Điều phối viên còn hiệu lực', { rule: 'FR-11' });
        }
        const areaIds = [...new Set(input.areaIds)];
        if (areaIds.length > 0) {
            const areas = await trx
                .selectFrom('area')
                .select('id')
                .where('project_id', '=', project.id)
                .where('id', 'in', areaIds.map(String))
                .execute();
            if (areas.length !== areaIds.length) {
                throw new ApiError('NOT_FOUND', 'Không tìm thấy khu vực trong dự án');
            }
        }
        const member = await trx
            .insertInto('project_member')
            .values({
            project_id: project.id,
            account_id: account.id,
            role: input.role,
        })
            .returning('id')
            .executeTakeFirstOrThrow();
        if (input.role === 'COORDINATOR' && areaIds.length > 0) {
            for (const areaId of areaIds) {
                await trx
                    .insertInto('area_assignment')
                    .values({
                    member_id: member.id,
                    area_id: String(areaId),
                    project_id: project.id,
                })
                    .execute();
            }
        }
        return Number(member.id);
    });
    return { ok: true, id: memberId };
};
