import { actionContext, requireContext } from '../authz/authorize';
import { ApiError, blockersForUncoveredAreas } from '../db/errors';
import { withAction } from '../db/withAction';
import { reassignForProject } from '../services/issue-handler';
export const MEMBER_END = async (rawCtx, input) => {
    const ctx = requireContext(rawCtx);
    let projectId = 0;
    let currentAreaIds = [];
    try {
        await withAction(actionContext(ctx), 'MEMBER_END', async (trx) => {
            const member = await trx
                .selectFrom('project_member as pm')
                .innerJoin('project as p', 'p.id', 'pm.project_id')
                .innerJoin('account as a', 'a.id', 'pm.account_id')
                .select([
                'pm.id as id',
                'pm.project_id as project_id',
                'pm.account_id as account_id',
                'pm.role as role',
                'pm.valid_to as valid_to',
                'p.status as project_status',
                'a.full_name as fullName',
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
            if (member.role === 'COORDINATOR') {
                const currentAssignments = await trx
                    .selectFrom('area_assignment')
                    .select('area_id as areaId')
                    .where('member_id', '=', member.id)
                    .where('valid_to', 'is', null)
                    .execute();
                currentAreaIds = currentAssignments.map((a) => Number(a.areaId));
            }
            if (member.role === 'PROJECT_MANAGER') {
                const otherManagers = await trx
                    .selectFrom('project_member as pm')
                    .innerJoin('account as a', 'a.id', 'pm.account_id')
                    .select('pm.id')
                    .where('pm.project_id', '=', member.project_id)
                    .where('pm.role', '=', 'PROJECT_MANAGER')
                    .where('pm.valid_to', 'is', null)
                    .where('pm.id', '<>', member.id)
                    .where('a.status', '=', 'ACTIVE')
                    .execute();
                if (otherManagers.length === 0) {
                    throw new ApiError('BLOCKED', 'Dự án phải còn ít nhất một Quản lý dự án hiệu lực', {
                        rule: 'FR-11',
                        blockers: [
                            {
                                kind: 'LAST_MANAGER',
                                refId: Number(member.id),
                                description: `${member.fullName} là Quản lý dự án duy nhất của dự án`,
                                todo: 'Quản trị viên chỉ định người thay ở Danh sách dự án (Thay Quản lý dự án).',
                            },
                        ],
                    });
                }
            }
            if (member.role === 'QC' && member.project_status === 'ACTIVE') {
                const otherQcs = await trx
                    .selectFrom('project_member as pm')
                    .innerJoin('account as a', 'a.id', 'pm.account_id')
                    .select('pm.id')
                    .where('pm.project_id', '=', member.project_id)
                    .where('pm.role', '=', 'QC')
                    .where('pm.valid_to', 'is', null)
                    .where('pm.id', '<>', member.id)
                    .where('a.status', '=', 'ACTIVE')
                    .execute();
                if (otherQcs.length === 0) {
                    throw new ApiError('BLOCKED', 'Dự án Đang thực hiện phải còn ít nhất một QC hiệu lực', {
                        rule: 'FR-11',
                        blockers: [
                            {
                                kind: 'LAST_QC',
                                refId: Number(member.id),
                                description: `${member.fullName} là QC hiệu lực duy nhất của dự án`,
                                todo: 'Thêm thành viên vai trò QC khác vào dự án rồi kết thúc vai trò.',
                            },
                        ],
                    });
                }
            }
            await trx
                .updateTable('project_member')
                .set({ valid_to: new Date() })
                .where('id', '=', member.id)
                .execute();
            await reassignForProject(trx, Number(member.project_id));
        });
    }
    catch (error) {
        if (error instanceof ApiError && error.rule === 'FR-11') {
            if (error.code === 'BLOCKED')
                throw error;
            if (error.message.includes('còn Công việc mở')) {
                const blockers = await blockersForUncoveredAreas(projectId, currentAreaIds, error.message, input.memberId);
                throw new ApiError('BLOCKED', error.message, { rule: 'FR-11', blockers });
            }
            if (error.message.includes('Quản lý dự án hiệu lực')) {
                throw new ApiError('BLOCKED', error.message, {
                    rule: 'FR-11',
                    blockers: [
                        {
                            kind: 'LAST_MANAGER',
                            refId: input.memberId,
                            description: error.message,
                            todo: 'Quản trị viên chỉ định người thay ở Danh sách dự án (Thay Quản lý dự án).',
                        },
                    ],
                });
            }
            if (error.message.includes('QC hiệu lực')) {
                throw new ApiError('BLOCKED', error.message, {
                    rule: 'FR-11',
                    blockers: [
                        {
                            kind: 'LAST_QC',
                            refId: input.memberId,
                            description: error.message,
                            todo: 'Thêm thành viên vai trò QC khác vào dự án rồi kết thúc vai trò.',
                        },
                    ],
                });
            }
        }
        throw error;
    }
    return { ok: true, id: input.memberId };
};
