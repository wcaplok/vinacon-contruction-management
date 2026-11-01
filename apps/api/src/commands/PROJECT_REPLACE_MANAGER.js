import { actionContext, requireContext } from '../authz/authorize';
import { ApiError } from '../db/errors';
import { setAction, withAction } from '../db/withAction';
import { reassignForProject } from '../services/issue-handler';
export const PROJECT_REPLACE_MANAGER = async (rawCtx, input) => {
    const ctx = requireContext(rawCtx);
    await withAction(actionContext(ctx), 'MEMBER_ADD', async (trx) => {
        const project = await trx.selectFrom('project').select(['id', 'status']).where('id', '=', String(input.projectId)).forUpdate().executeTakeFirst();
        if (!project)
            throw new ApiError('NOT_FOUND', 'Không tìm thấy dự án');
        if (project.status === 'CLOSED') {
            throw new ApiError('RULE', 'Dự án Đã kết thúc chỉ còn để xem và tra cứu', { rule: 'FR-09' });
        }
        const newManager = await trx.selectFrom('account').select(['id', 'status']).where('id', '=', String(input.newManagerAccountId)).forUpdate().executeTakeFirst();
        if (!newManager)
            throw new ApiError('NOT_FOUND', 'Không tìm thấy tài khoản Quản lý dự án');
        if (newManager.status !== 'ACTIVE')
            throw new ApiError('RULE', 'Quản lý dự án phải là tài khoản đang Hoạt động', { rule: 'FR-09' });
        const endMember = input.endMemberId === undefined
            ? undefined
            : await trx.selectFrom('project_member')
                .select(['id', 'account_id'])
                .where('id', '=', String(input.endMemberId))
                .where('project_id', '=', project.id)
                .where('role', '=', 'PROJECT_MANAGER')
                .where('valid_to', 'is', null)
                .forUpdate()
                .executeTakeFirst();
        if (input.endMemberId !== undefined && !endMember)
            throw new ApiError('NOT_FOUND', 'Không tìm thấy Quản lý dự án đang hiệu lực');
        if (endMember && Number(endMember.account_id) === input.newManagerAccountId) {
            throw new ApiError('CONFLICT', 'Tài khoản này đã là Quản lý dự án hiện tại', { rule: 'uq_member_active' });
        }
        const activeManager = await trx.selectFrom('project_member')
            .select('id')
            .where('project_id', '=', project.id)
            .where('account_id', '=', newManager.id)
            .where('role', '=', 'PROJECT_MANAGER')
            .where('valid_to', 'is', null)
            .executeTakeFirst();
        if (activeManager && input.endMemberId === undefined) {
            throw new ApiError('CONFLICT', 'Người này đã có vai trò này trong dự án', { rule: 'uq_member_active' });
        }
        if (!activeManager) {
            await trx.insertInto('project_member').values({
                project_id: project.id,
                account_id: newManager.id,
                role: 'PROJECT_MANAGER',
            }).execute();
        }
        if (endMember) {
            await setAction(trx, 'MEMBER_END');
            await trx.updateTable('project_member')
                .set({ valid_to: new Date() })
                .where('id', '=', endMember.id)
                .execute();
        }
        await reassignForProject(trx, input.projectId);
    });
    return { ok: true, id: input.projectId };
};
