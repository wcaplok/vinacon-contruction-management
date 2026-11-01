import { actionContext, requireContext } from '../authz/authorize';
import { ApiError, blockersForUncoveredAreas } from '../db/errors';
import { withAction } from '../db/withAction';
import { reassignForProject } from '../services/issue-handler';
export const MEMBER_SET_AREAS = async (rawCtx, input) => {
    const ctx = requireContext(rawCtx);
    let projectId = 0;
    let removedAreaIds = [];
    try {
        await withAction(actionContext(ctx), 'MEMBER_SET_AREAS', async (trx) => {
            const member = await trx
                .selectFrom('project_member as pm')
                .innerJoin('project as p', 'p.id', 'pm.project_id')
                .select([
                'pm.id as id',
                'pm.project_id as project_id',
                'pm.account_id as account_id',
                'pm.role as role',
                'pm.valid_to as valid_to',
                'p.status as project_status',
            ])
                .where('pm.id', '=', String(input.memberId))
                .forUpdate('pm')
                .executeTakeFirst();
            if (!member)
                throw new ApiError('NOT_FOUND', 'Không tìm thấy thành viên dự án');
            projectId = Number(member.project_id);
            if (member.project_status === 'CLOSED') {
                throw new ApiError('RULE', 'Dự án Đã kết thúc chỉ còn để xem và tra cứu; mở lại dự án trước', { rule: 'FR-09' });
            }
            if (member.valid_to !== null) {
                throw new ApiError('RULE', 'Vai trò thành viên đã kết thúc', { rule: 'FR-11' });
            }
            if (member.role !== 'COORDINATOR') {
                throw new ApiError('RULE', 'Khu vực phụ trách chỉ gán cho Điều phối viên còn hiệu lực', { rule: 'FR-11' });
            }
            const desiredAreaIds = [...new Set(input.areaIds)];
            if (desiredAreaIds.length > 0) {
                const areas = await trx
                    .selectFrom('area')
                    .select('id')
                    .where('project_id', '=', member.project_id)
                    .where('id', 'in', desiredAreaIds.map(String))
                    .execute();
                if (areas.length !== desiredAreaIds.length) {
                    throw new ApiError('NOT_FOUND', 'Không tìm thấy khu vực trong dự án');
                }
            }
            const currentAssignments = await trx
                .selectFrom('area_assignment')
                .select('area_id as areaId')
                .where('member_id', '=', member.id)
                .where('valid_to', 'is', null)
                .forUpdate()
                .execute();
            const currentAreaIds = currentAssignments.map((a) => Number(a.areaId));
            removedAreaIds = currentAreaIds.filter((id) => !desiredAreaIds.includes(id));
            const addedAreaIds = desiredAreaIds.filter((id) => !currentAreaIds.includes(id));
            if (removedAreaIds.length > 0) {
                await trx
                    .updateTable('area_assignment')
                    .set({ valid_to: new Date() })
                    .where('member_id', '=', member.id)
                    .where('valid_to', 'is', null)
                    .where('area_id', 'in', removedAreaIds.map(String))
                    .execute();
            }
            if (addedAreaIds.length > 0) {
                for (const areaId of addedAreaIds) {
                    await trx
                        .insertInto('area_assignment')
                        .values({
                        member_id: member.id,
                        area_id: String(areaId),
                        project_id: member.project_id,
                    })
                        .execute();
                }
            }
            await reassignForProject(trx, Number(member.project_id));
        });
    }
    catch (error) {
        if (error instanceof ApiError && error.rule === 'FR-11' && error.message.includes('còn Công việc mở')) {
            const blockers = await blockersForUncoveredAreas(projectId, removedAreaIds, error.message, input.memberId);
            throw new ApiError('BLOCKED', error.message, { rule: 'FR-11', blockers });
        }
        throw error;
    }
    return { ok: true, id: input.memberId };
};
