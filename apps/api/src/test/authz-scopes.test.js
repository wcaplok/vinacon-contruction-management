import { describe, expect, it } from 'vitest';
import { db } from '../db/kysely';
import { loadProjectAccess } from '../auth/session';
import { scopeAllows } from '../authz/scopes';
import { useTestDatabase } from './helpers';
useTestDatabase();
describe('Phạm vi quyền nền', () => {
    it('kiểm tra quyền công ty, tài khoản và dự án', async () => {
        const admin = await contextForPhone('0900000001');
        const manager = await contextForPhone('0900000002');
        const projectId = Number((await db.selectFrom('project').select('id').executeTakeFirstOrThrow()).id);
        expect(await scopeAllows(admin, 'ADMIN', 'COMPANY', {})).toBe(true);
        expect(await scopeAllows(manager, 'PROJECT_MANAGER', 'COMPANY', {})).toBe(false);
        expect(await scopeAllows(manager, 'PROJECT_MANAGER', 'SELF', { accountId: manager.accountId })).toBe(true);
        expect(await scopeAllows(manager, 'PROJECT_MANAGER', 'SELF', { accountId: admin.accountId })).toBe(false);
        expect(await scopeAllows(manager, 'PROJECT_MANAGER', 'PROJECT', { projectId })).toBe(true);
        expect(await scopeAllows(manager, 'PROJECT_MANAGER', 'PROJECT', { projectId: projectId + 99 })).toBe(false);
    });
    it('chỉ cho Điều phối viên thao tác trong khu vực được giao', async () => {
        const coordinator = await contextForPhone('0900000003');
        const projectId = Number((await db.selectFrom('project').select('id').executeTakeFirstOrThrow()).id);
        const project = coordinator.projects.get(projectId);
        const assignedAreaId = [...(project?.areaIds ?? [])][0];
        const unassignedArea = await db
            .selectFrom('area')
            .select('id')
            .where('project_id', '=', String(projectId))
            .where('id', 'not in', [...(project?.areaIds ?? [])].map(String))
            .executeTakeFirstOrThrow();
        expect(assignedAreaId).toBeDefined();
        expect(await scopeAllows(coordinator, 'COORDINATOR', 'AREA', { projectId, areaId: assignedAreaId })).toBe(true);
        expect(await scopeAllows(coordinator, 'COORDINATOR', 'AREA', { projectId, areaId: Number(unassignedArea.id) })).toBe(false);
        expect(await scopeAllows(coordinator, 'PROJECT_MANAGER', 'AREA', { projectId, areaId: assignedAreaId })).toBe(false);
    });
    it('giữ quyền AREA khi đầu vào có Loại công việc hoặc Tổ làm khóa tham chiếu', async () => {
        const coordinator = await contextForPhone('0900000003');
        const projectId = Number((await db.selectFrom('project').select('id').executeTakeFirstOrThrow()).id);
        const project = coordinator.projects.get(projectId);
        const assignedAreaId = [...(project?.areaIds ?? [])][0];
        const workType = await db
            .selectFrom('work_type')
            .select('id')
            .where('project_id', '=', String(projectId))
            .executeTakeFirstOrThrow();
        const crew = await db.selectFrom('crew').select('id').executeTakeFirstOrThrow();
        expect(await scopeAllows(coordinator, 'COORDINATOR', 'AREA', {
            projectId,
            areaId: assignedAreaId,
            workTypeId: Number(workType.id),
        })).toBe(true);
        expect(await scopeAllows(coordinator, 'COORDINATOR', 'AREA', {
            projectId,
            areaId: assignedAreaId,
            crewId: Number(crew.id),
        })).toBe(true);
    });
    it('kiểm mọi khu vực khi một lệnh nhận nhiều khu vực đích', async () => {
        const coordinator = await contextForPhone('0900000003');
        const projectId = Number((await db.selectFrom('project').select('id').executeTakeFirstOrThrow()).id);
        const assignedAreaIds = [...(coordinator.projects.get(projectId)?.areaIds ?? [])];
        const unassigned = await db
            .selectFrom('area')
            .select('id')
            .where('project_id', '=', String(projectId))
            .where('id', 'not in', assignedAreaIds.map(String))
            .executeTakeFirstOrThrow();
        expect(await scopeAllows(coordinator, 'COORDINATOR', 'AREA', {
            projectId,
            areaIds: [assignedAreaIds[0], Number(unassigned.id)],
        })).toBe(false);
    });
    it('cho phép các truy vấn PROJECT không có projectId lọc tiếp ở bộ xử lý', async () => {
        const manager = await contextForPhone('0900000002');
        const crew = await db.selectFrom('crew').select('id').executeTakeFirstOrThrow();
        const projectId = Number((await db.selectFrom('project').select('id').executeTakeFirstOrThrow()).id);
        expect(await scopeAllows(manager, 'PROJECT_MANAGER', 'PROJECT', {})).toBe(true);
        expect(await scopeAllows(manager, 'PROJECT_MANAGER', 'PROJECT', { crewId: Number(crew.id) })).toBe(true);
        expect(await scopeAllows(manager, 'PROJECT_MANAGER', 'PROJECT', { projectId, crewId: Number(crew.id) })).toBe(true);
    });
    it('dùng excludeProjectId làm dự án của truy vấn nguồn danh mục', async () => {
        const qc = await contextForPhone('0900000005');
        const projectId = [...qc.projects]
            .find(([, project]) => project.roles.has('QC'))?.[0];
        expect(projectId).toBeDefined();
        expect(await scopeAllows(qc, 'QC', 'PROJECT', { excludeProjectId: projectId })).toBe(true);
    });
    it('giới hạn Tổ trưởng trong Tổ đang phụ trách', async () => {
        const leader = await contextForPhone('0900000011');
        const ownMember = await db
            .selectFrom('crew_member')
            .select(['id', 'crew_id as crewId'])
            .where('account_id', '=', String(leader.accountId))
            .where('role', '=', 'LEADER')
            .where('valid_to', 'is', null)
            .executeTakeFirstOrThrow();
        const otherMember = await db
            .selectFrom('crew_member')
            .select(['id', 'crew_id as crewId'])
            .where('crew_id', '!=', String(ownMember.crewId))
            .where('valid_to', 'is', null)
            .executeTakeFirstOrThrow();
        const companyLeader = { ...leader, projects: new Map() };
        expect(await scopeAllows(leader, 'CREW_LEADER', 'OWN_CREW', { crewId: Number(ownMember.crewId) })).toBe(true);
        expect(await scopeAllows(leader, 'CREW_LEADER', 'OWN_CREW', { crewMemberId: Number(ownMember.id) })).toBe(true);
        expect(await scopeAllows(companyLeader, 'CREW_LEADER', 'OWN_CREW', { crewId: Number(ownMember.crewId) })).toBe(true);
        expect(await scopeAllows(companyLeader, 'CREW_LEADER', 'OWN_CREW', { crewMemberId: Number(ownMember.id) })).toBe(true);
        expect(await scopeAllows(leader, 'CREW_LEADER', 'OWN_CREW', { crewMemberId: Number(otherMember.id) })).toBe(false);
        expect(await scopeAllows(leader, 'CREW_LEADER', 'CREW_OF_TASK', { taskId: 999999 })).toBe(false);
        expect(await scopeAllows(leader, 'CREW_LEADER', 'CREW_OF_TASK', { fileKey: 'khong-ton-tai' })).toBe(false);
        expect(await scopeAllows(leader, 'CREW_LEADER', 'ISSUE_HANDLER', { issueId: 999999 })).toBe(false);
        expect(await scopeAllows(leader, 'CREW_LEADER', 'ISSUE_REPORTER', { issueId: 999999 })).toBe(false);
        expect(await scopeAllows(leader, 'CREW_LEADER', 'REQUESTER', { reviewRequestId: 999999 })).toBe(false);
    });
});
async function contextForPhone(phone) {
    const account = await db
        .selectFrom('account')
        .select(['id', 'phone', 'full_name as fullName', 'is_admin as isAdmin', 'must_change_password as mustChangePassword'])
        .where('phone', '=', phone)
        .executeTakeFirstOrThrow();
    return {
        accountId: Number(account.id),
        phone: account.phone,
        fullName: account.fullName,
        isAdmin: account.isAdmin,
        mustChangePassword: account.mustChangePassword,
        channel: 'WEB',
        sessionId: 'scope-test-session',
        projects: await loadProjectAccess(Number(account.id)),
    };
}
