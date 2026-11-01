import { describe, expect, it } from 'vitest';
import { sql } from 'kysely';
import { db } from '../db/kysely';
import { withAction } from '../db/withAction';
import { loadProjectAccess } from '../auth/session';
import { scopeAllows } from '../authz/scopes';
import { reporterRightsHolders } from '../services/issue-handler';
import { cmd, expectError, login, q, uniquePhone, useTestDatabase } from './helpers';
useTestDatabase();
describe('TC-07: Đổi Tổ trưởng', () => {
    it('đổi Tổ trưởng, lưu hai mốc lịch sử và nhật ký có lý do', async () => {
        const admin = await login('0900000001');
        const crew = await db.selectFrom('crew').select(['id', 'name']).where('code', '=', 'TCT-01').executeTakeFirstOrThrow();
        const oldLeader = await db.selectFrom('account').select('id').where('phone', '=', '0900000011').executeTakeFirstOrThrow();
        const newLeader = await db.selectFrom('account').select(['id', 'full_name', 'status']).where('phone', '=', '0900000016').executeTakeFirstOrThrow();
        const today = await databaseToday();
        const reason = 'Điều chỉnh nhân sự Tổ theo TC-07';
        expect(newLeader.status).toBe('ACTIVE');
        const changed = await cmd(admin, 'CREW_CHANGE_LEADER', {
            crewId: Number(crew.id),
            newLeaderAccountId: Number(newLeader.id),
            reason,
        });
        expect(changed.response.status).toBe(200);
        const leaders = await db.selectFrom('crew_member')
            .select(['id', 'account_id', 'note', sql `valid_from::text`.as('valid_from'), sql `valid_to::text`.as('valid_to')])
            .where('crew_id', '=', crew.id)
            .where('role', '=', 'LEADER')
            .orderBy('id')
            .execute();
        const oldRow = leaders.find((row) => Number(row.account_id) === Number(oldLeader.id));
        const newRow = leaders.find((row) => Number(row.account_id) === Number(newLeader.id));
        expect(leaders.filter((row) => row.valid_to === null)).toHaveLength(1);
        expect(oldRow).toMatchObject({ valid_to: today });
        expect(newRow).toMatchObject({ id: String(changed.body.id), valid_from: today, valid_to: null, note: reason });
        const profile = await q(admin, 'CREW_PROFILE', { crewId: Number(crew.id) });
        expect(profile.response.ok).toBe(true);
        expect(profile.body.crew.leader).toMatchObject({ accountId: Number(newLeader.id), fullName: newLeader.full_name });
        expect(profile.body.leaderHistory).toEqual(expect.arrayContaining([
            expect.objectContaining({ accountId: Number(oldLeader.id), validTo: today }),
            expect.objectContaining({ accountId: Number(newLeader.id), validFrom: today, validTo: null }),
        ]));
        const audit = await db.selectFrom('audit_log')
            .select(['action', 'reason'])
            .where('object_type', '=', 'crew_member')
            .where('object_id', '=', String(changed.body.id))
            .where('action', '=', 'CREW_CHANGE_LEADER')
            .executeTakeFirstOrThrow();
        expect(audit.reason).toBe(reason);
    });
    it('chuyển quyền trên Công việc và thành viên Tổ mà không đổi trạng thái Công việc', async () => {
        const admin = await login('0900000001');
        const crew = await db.selectFrom('crew').select('id').where('code', '=', 'TCT-01').executeTakeFirstOrThrow();
        const project = await db.selectFrom('project').select('id').where('code', '=', 'NXA').executeTakeFirstOrThrow();
        const oldLeader = await login('0900000016', 'Vinacon2026', 'MOBILE');
        const newLeader = await login('0900000012', 'Vinacon2026', 'MOBILE');
        const { taskId } = await createAssignedTask(Number(crew.id));
        const before = await db.selectFrom('task').select('status').where('id', '=', String(taskId)).executeTakeFirstOrThrow();
        const assignmentBefore = await db.selectFrom('crew_assignment')
            .select(['id', 'crew_id', 'revoked_at'])
            .where('task_id', '=', String(taskId))
            .where('revoked_at', 'is', null)
            .executeTakeFirstOrThrow();
        const changed = await cmd(admin, 'CREW_CHANGE_LEADER', {
            crewId: Number(crew.id),
            newLeaderAccountId: newLeader.accountId,
            reason: 'Chuyển quyền thao tác TC-07',
        });
        expect(changed.response.status).toBe(200);
        const after = await db.selectFrom('task').select('status').where('id', '=', String(taskId)).executeTakeFirstOrThrow();
        const assignmentAfter = await db.selectFrom('crew_assignment')
            .select(['id', 'crew_id', 'revoked_at'])
            .where('id', '=', assignmentBefore.id)
            .executeTakeFirstOrThrow();
        expect(after.status).toBe(before.status);
        expect(assignmentAfter).toMatchObject({ id: assignmentBefore.id, crew_id: String(crew.id), revoked_at: null });
        const newMembers = await q(newLeader, 'CREW_MEMBERS', { crewId: Number(crew.id) });
        expect(newMembers.response.status).toBe(200);
        await expectError(q(oldLeader, 'CREW_MEMBERS', { crewId: Number(crew.id) }), 'NOT_FOUND');
        const newMe = await q(newLeader, 'ME');
        const oldMe = await q(oldLeader, 'ME');
        expect(newMe.body.projects.find((item) => item.id === Number(project.id))?.crewIds).toContain(Number(crew.id));
        expect(oldMe.body.projects.find((item) => item.id === Number(project.id))?.crewIds).not.toContain(Number(crew.id));
        const newContext = await contextForAccount(newLeader.accountId);
        const oldContext = await contextForAccount(oldLeader.accountId);
        expect(await scopeAllows(newContext, 'CREW_LEADER', 'OWN_CREW', { crewId: Number(crew.id) })).toBe(true);
        expect(await scopeAllows(newContext, 'CREW_LEADER', 'CREW_OF_TASK', { taskId })).toBe(true);
        expect(await scopeAllows(oldContext, 'CREW_LEADER', 'OWN_CREW', { crewId: Number(crew.id) })).toBe(false);
        expect(await scopeAllows(oldContext, 'CREW_LEADER', 'CREW_OF_TASK', { taskId })).toBe(false);
    });
    it('bàn giao vướng mắc đang mở và thông báo Tổ trưởng mới cùng Điều phối viên', async () => {
        const admin = await login('0900000001');
        const crew = await db.selectFrom('crew').select(['id', 'name']).where('code', '=', 'TCT-01').executeTakeFirstOrThrow();
        const project = await db.selectFrom('project').select('id').where('code', '=', 'NXA').executeTakeFirstOrThrow();
        const oldLeader = await login('0900000012', 'Vinacon2026', 'MOBILE');
        const newLeader = await db.selectFrom('account').select(['id', 'full_name']).where('phone', '=', '0900000011').executeTakeFirstOrThrow();
        const { taskId, areaId } = await createAssignedTask(Number(crew.id));
        const createdIssue = await withAction({ accountId: oldLeader.accountId, actingRole: 'CREW_LEADER' }, 'ISSUE_CREATE', async (trx) => {
            const row = await trx.insertInto('issue').values({
                task_id: String(taskId),
                crew_id: String(crew.id),
                category: 'OTHER',
                level: 'CREW',
                content: 'Vướng mắc dùng để kiểm tra đổi Tổ trưởng',
                is_blocking: false,
                reporter_id: String(oldLeader.accountId),
                handler_id: String(oldLeader.accountId),
                recorded_at: new Date(),
            }).returning('id').executeTakeFirstOrThrow();
            return Number(row.id);
        });
        const changed = await cmd(admin, 'CREW_CHANGE_LEADER', {
            crewId: Number(crew.id),
            newLeaderAccountId: Number(newLeader.id),
            reason: 'Bàn giao vướng mắc TC-07',
        });
        expect(changed.response.status).toBe(200);
        const issue = await db.selectFrom('issue').select('handler_id').where('id', '=', String(createdIssue)).executeTakeFirstOrThrow();
        expect(Number(issue.handler_id)).toBe(Number(newLeader.id));
        const rights = await reporterRightsHolders({
            id: createdIssue,
            reporterId: oldLeader.accountId,
            taskId,
            projectId: Number(project.id),
            areaId: Number(areaId),
            crewId: Number(crew.id),
        });
        expect(rights).toContainEqual({ accountId: Number(newLeader.id), role: 'CREW_LEADER' });
        const coordinator = await db.selectFrom('area_assignment as assignment')
            .innerJoin('project_member as member', 'member.id', 'assignment.member_id')
            .select('member.account_id as accountId')
            .where('assignment.project_id', '=', project.id)
            .where('assignment.area_id', '=', String(areaId))
            .where('assignment.valid_to', 'is', null)
            .where('member.role', '=', 'COORDINATOR')
            .where('member.valid_to', 'is', null)
            .executeTakeFirstOrThrow();
        const notifications = await db.selectFrom('notification')
            .select(['recipient_id', 'project_id', 'event_code', 'object_type', 'object_id', 'content'])
            .where('object_type', '=', 'crew')
            .where('object_id', '=', String(crew.id))
            .where('event_code', '=', 'CREW_LEADER_CHANGED')
            .execute();
        expect(notifications).toEqual(expect.arrayContaining([
            expect.objectContaining({
                recipient_id: String(newLeader.id),
                project_id: null,
                event_code: 'CREW_LEADER_CHANGED',
                content: `${newLeader.full_name} là Tổ trưởng của ${crew.name} từ hôm nay.`,
            }),
            expect.objectContaining({
                recipient_id: String(coordinator.accountId),
                project_id: String(project.id),
                event_code: 'CREW_LEADER_CHANGED',
            }),
        ]));
        const transferred = await db.selectFrom('notification')
            .select(['recipient_id', 'event_code', 'object_id'])
            .where('object_type', '=', 'issue')
            .where('object_id', '=', String(createdIssue))
            .where('event_code', '=', 'ISSUE_TRANSFERRED')
            .executeTakeFirstOrThrow();
        expect(transferred.recipient_id).toBe(String(newLeader.id));
    });
    it('từ chối tài khoản Đã khóa, Tổ trưởng hiện tại và lý do trống', async () => {
        const admin = await login('0900000001');
        const crew = await db.selectFrom('crew').select('id').where('code', '=', 'TCT-01').executeTakeFirstOrThrow();
        const current = await db.selectFrom('crew_member')
            .select('account_id')
            .where('crew_id', '=', crew.id)
            .where('role', '=', 'LEADER')
            .where('valid_to', 'is', null)
            .executeTakeFirstOrThrow();
        const candidate = await cmd(admin, 'ACCOUNT_CREATE', {
            fullName: 'Tổ trưởng đã khóa TC-07',
            phone: uniquePhone(),
            isAdmin: false,
        });
        await cmd(admin, 'ACCOUNT_LOCK', { accountId: candidate.body.id, reason: 'Ca kiểm thử FR-07' });
        await expectError(cmd(admin, 'CREW_CHANGE_LEADER', {
            crewId: Number(crew.id), newLeaderAccountId: candidate.body.id, reason: 'Thay Tổ trưởng',
        }), 'RULE', 'FR-07');
        await expectError(cmd(admin, 'CREW_CHANGE_LEADER', {
            crewId: Number(crew.id), newLeaderAccountId: Number(current.account_id), reason: 'Chọn trùng',
        }), 'RULE', 'FR-07');
        await expectError(cmd(admin, 'CREW_CHANGE_LEADER', {
            crewId: Number(crew.id), newLeaderAccountId: candidate.body.id, reason: '   ',
        }), 'VALIDATION');
        const unchanged = await db.selectFrom('crew_member')
            .select('account_id')
            .where('crew_id', '=', crew.id)
            .where('role', '=', 'LEADER')
            .where('valid_to', 'is', null)
            .executeTakeFirstOrThrow();
        expect(unchanged.account_id).toBe(current.account_id);
    });
    it('đổi Tổ trưởng cho Tổ Ngừng hoạt động có Tổ trưởng bị khóa rồi kích hoạt lại', async () => {
        const admin = await login('0900000001');
        const trade = await db.selectFrom('trade').select('id').where('name', '=', 'Cốt thép').executeTakeFirstOrThrow();
        const oldLeader = await cmd(admin, 'ACCOUNT_CREATE', {
            fullName: 'Tổ trưởng bị khóa TC-07',
            phone: uniquePhone(),
            isAdmin: false,
        });
        const crew = await cmd(admin, 'CREW_CREATE', {
            code: `TC07-${Date.now()}`,
            name: 'Tổ kiểm tra kích hoạt lại TC-07',
            tradeId: Number(trade.id),
            leaderAccountId: oldLeader.body.id,
        });
        await cmd(admin, 'CREW_DEACTIVATE', { crewId: crew.body.id });
        await cmd(admin, 'ACCOUNT_LOCK', { accountId: oldLeader.body.id, reason: 'Ca kiểm thử FR-07' });
        await expectError(cmd(admin, 'CREW_REACTIVATE', { crewId: crew.body.id }), 'RULE', 'FR-05');
        const replacement = await db.selectFrom('account').select('id').where('phone', '=', '0900000012').executeTakeFirstOrThrow();
        expect((await cmd(admin, 'CREW_CHANGE_LEADER', {
            crewId: crew.body.id,
            newLeaderAccountId: Number(replacement.id),
            reason: 'Thay Tổ trưởng trước khi kích hoạt lại',
        })).response.status).toBe(200);
        expect((await cmd(admin, 'CREW_REACTIVATE', { crewId: crew.body.id })).response.status).toBe(200);
        const status = await db.selectFrom('crew').select('status').where('id', '=', String(crew.body.id)).executeTakeFirstOrThrow();
        expect(status.status).toBe('ACTIVE');
    });
    it('chỉ Quản trị viên trên Web được đổi Tổ trưởng', async () => {
        const crew = await db.selectFrom('crew').select('id').where('code', '=', 'TCT-01').executeTakeFirstOrThrow();
        const input = { crewId: Number(crew.id), newLeaderAccountId: 12, reason: 'Kiểm quyền TC-07' };
        const manager = await login('0900000002');
        const coordinator = await login('0900000003');
        const leader = await login('0900000011', 'Vinacon2026', 'MOBILE');
        for (const session of [manager, coordinator, leader]) {
            await expectError(cmd(session, 'CREW_CHANGE_LEADER', input), 'FORBIDDEN');
        }
    });
});
async function createAssignedTask(crewId) {
    const coordinator = await login('0900000003');
    const project = await db.selectFrom('project').select('id').where('code', '=', 'NXA').executeTakeFirstOrThrow();
    const area = await db.selectFrom('area').select('id').where('project_id', '=', project.id).where('code', '=', 'K1').executeTakeFirstOrThrow();
    const workType = await db.selectFrom('work_type').select('id').where('project_id', '=', project.id).where('code', '=', 'LCV-02').executeTakeFirstOrThrow();
    const version = await db.selectFrom('catalog_version').select('id').where('work_type_id', '=', workType.id).where('status', '=', 'EFFECTIVE').executeTakeFirstOrThrow();
    const dates = await sql `SELECT vinacon.vn_today()::text AS today`.execute(db);
    const today = dates.rows[0]?.today;
    if (!today)
        throw new Error('Không đọc được ngày kiểm thử của CSDL');
    const taskId = await withAction({ accountId: coordinator.accountId, actingRole: 'COORDINATOR' }, 'TASK_CREATE', async (trx) => {
        const row = await trx.insertInto('task').values({
            project_id: project.id,
            area_id: area.id,
            work_type_id: workType.id,
            catalog_version_id: version.id,
            code: `TC07-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
            name: 'Công việc kiểm tra đổi Tổ trưởng',
            planned_start_date: today,
            due_date: offsetDate(today, 2),
            created_by: coordinator.accountId,
        }).returning('id').executeTakeFirstOrThrow();
        return Number(row.id);
    });
    await withAction({ accountId: coordinator.accountId, actingRole: 'COORDINATOR' }, 'ASSIGN', async (trx) => {
        await trx.insertInto('crew_assignment').values({
            task_id: String(taskId),
            crew_id: String(crewId),
            assigned_by: String(coordinator.accountId),
        }).execute();
        await trx.updateTable('task').set({ status: 'AWAITING_ACCEPTANCE' }).where('id', '=', String(taskId)).execute();
    });
    return { taskId, projectId: Number(project.id), areaId: Number(area.id) };
}
async function databaseToday() {
    const result = await sql `SELECT vinacon.vn_today()::text AS today`.execute(db);
    const today = result.rows[0]?.today;
    if (!today)
        throw new Error('Không đọc được ngày kiểm thử của CSDL');
    return today;
}
async function contextForAccount(accountId) {
    const account = await db.selectFrom('account')
        .select(['phone', 'full_name as fullName', 'is_admin as isAdmin', 'must_change_password as mustChangePassword'])
        .where('id', '=', String(accountId))
        .executeTakeFirstOrThrow();
    return {
        accountId,
        phone: account.phone,
        fullName: account.fullName,
        isAdmin: account.isAdmin,
        mustChangePassword: account.mustChangePassword,
        channel: 'MOBILE',
        sessionId: 'tc-07-session',
        projects: await loadProjectAccess(accountId),
    };
}
function offsetDate(value, days) {
    const date = new Date(`${value}T00:00:00Z`);
    date.setUTCDate(date.getUTCDate() + days);
    return date.toISOString().slice(0, 10);
}
