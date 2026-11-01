import { describe, expect, it } from 'vitest';
import { db } from '../db/kysely';
import { withAction } from '../db/withAction';
import { cmd, expectError, getError, login, q, useTestDatabase, } from './helpers';
useTestDatabase();
async function createOpenTask(projectId, areaId, workTypeId, catalogVersionId, actorId, code) {
    return withAction({ accountId: actorId, actingRole: 'COORDINATOR' }, 'TASK_CREATE', async (trx) => {
        const task = await trx
            .insertInto('task')
            .values({
            project_id: String(projectId),
            area_id: String(areaId),
            work_type_id: String(workTypeId),
            catalog_version_id: String(catalogVersionId),
            code,
            name: `Công việc kiểm thử ${code}`,
            planned_start_date: '2026-10-25',
            due_date: '2026-10-30',
            created_by: String(actorId),
        })
            .returning('id')
            .executeTakeFirstOrThrow();
        return Number(task.id);
    });
}
async function assignTask(taskId, crewId, actorId) {
    await withAction({ accountId: actorId, actingRole: 'COORDINATOR' }, 'ASSIGN', async (trx) => {
        await trx
            .insertInto('crew_assignment')
            .values({
            task_id: String(taskId),
            crew_id: String(crewId),
            assigned_by: String(actorId),
        })
            .execute();
        await trx.updateTable('task').set({ status: 'AWAITING_ACCEPTANCE' }).where('id', '=', String(taskId)).execute();
    });
}
async function recordChecklist(taskId, versionId, accountId) {
    const items = await db
        .selectFrom('checklist_item')
        .select('id')
        .where('version_id', '=', String(versionId))
        .where('is_mandatory', '=', true)
        .execute();
    if (items.length === 0)
        return;
    await withAction({ accountId, actingRole: 'COORDINATOR' }, 'CHECKLIST', async (trx) => {
        await trx
            .insertInto('checklist_result')
            .values(items.map((item) => ({
            task_id: String(taskId),
            checklist_item_id: String(item.id),
            version_id: String(versionId),
            result: 'PASS',
            recorded_by: String(accountId),
            recorded_at: new Date(),
        })))
            .execute();
    });
}
describe('TC-12: Quản lý Tổ tham gia dự án (FR-12)', () => {
    it('1. chọn Tổ ACTIVE vào dự án, kiểm tra quyền Tổ trưởng, chặn trùng và Tổ INACTIVE (TC-12, FR-12)', async () => {
        const admin = await login('0900000001');
        const manager = await login('0900000002'); // Trần Văn Quang (PM NXA)
        const coordinator = await login('0900000003'); // Phạm Minh Đức (CO)
        const qc = await login('0900000005'); // Nguyễn Văn Bình (QC)
        const crewLeader = await login('0900000011', 'Vinacon2026', 'MOBILE'); // Vũ Văn Hùng (Leader TCT-01)
        // Tạo dự án mới DA-TC12
        const createProjRes = await cmd(admin, 'PROJECT_CREATE', {
            code: 'DA-TC12',
            name: 'Dự án kiểm thử TC-12',
            managerAccountId: manager.accountId,
        });
        expect(createProjRes.response.status).toBe(200);
        const newProjectId = createProjRes.body.id;
        // Tìm crew TCT-01
        const tct01 = await db.selectFrom('crew').select('id').where('code', '=', 'TCT-01').executeTakeFirstOrThrow();
        const tct01Id = Number(tct01.id);
        // Trước khi chọn Tổ vào dự án mới: Tổ trưởng gọi ME trên MOBILE không thấy DA-TC12
        const meBefore = await q(crewLeader, 'ME');
        expect(meBefore.response.status).toBe(200);
        expect(meBefore.body.projects.some((p) => p.id === newProjectId)).toBe(false);
        // Người không phải Quản lý dự án gọi PROJECT_CREW_ADD -> 403 FORBIDDEN
        await expectError(cmd(coordinator, 'PROJECT_CREW_ADD', { projectId: newProjectId, crewId: tct01Id }), 'FORBIDDEN');
        await expectError(cmd(qc, 'PROJECT_CREW_ADD', { projectId: newProjectId, crewId: tct01Id }), 'FORBIDDEN');
        // Quản lý dự án gọi PROJECT_CREW_ADD đưa TCT-01 vào DA-TC12
        const addRes = await cmd(manager, 'PROJECT_CREW_ADD', {
            projectId: newProjectId,
            crewId: tct01Id,
        });
        expect(addRes.response.status).toBe(200);
        expect(addRes.body.ok).toBe(true);
        // Kiểm tra truy vấn PROJECT_CREWS trả về TCT-01
        const listRes = await q(manager, 'PROJECT_CREWS', { projectId: newProjectId });
        expect(listRes.response.status).toBe(200);
        const crewItem = listRes.body.find((c) => c.crewId === tct01Id);
        expect(crewItem).toBeDefined();
        expect(crewItem.code).toBe('TCT-01');
        expect(crewItem.leftOn).toBeNull();
        // Sau khi chọn: Tổ trưởng gọi ME trên MOBILE thấy ngay DA-TC12 với vai trò CREW_LEADER
        const meAfter = await q(crewLeader, 'ME');
        expect(meAfter.response.status).toBe(200);
        const projInMe = meAfter.body.projects.find((p) => p.id === newProjectId);
        expect(projInMe).toBeDefined();
        expect(projInMe.roles).toContain('CREW_LEADER');
        expect(projInMe.crewIds).toContain(tct01Id);
        // Chọn lại cùng Tổ đang tham gia DA-TC12 -> 409 CONFLICT (uq_project_crew_active)
        const dupRes = await expectError(cmd(manager, 'PROJECT_CREW_ADD', { projectId: newProjectId, crewId: tct01Id }), 'CONFLICT', 'uq_project_crew_active');
        expect(dupRes.message).toContain('Tổ đã ở trong dự án');
        // Ngừng hoạt động 1 Tổ khác (TNE-01) rồi chọn vào dự án -> 422 RULE (FR-12)
        const tne01 = await db.selectFrom('crew').select('id').where('code', '=', 'TNE-01').executeTakeFirstOrThrow();
        const deactRes = await cmd(admin, 'CREW_DEACTIVATE', { crewId: Number(tne01.id) });
        expect(deactRes.response.status).toBe(200);
        const inactiveRes = await expectError(cmd(manager, 'PROJECT_CREW_ADD', { projectId: newProjectId, crewId: Number(tne01.id) }), 'RULE', 'FR-12');
        expect(inactiveRes.message).toContain('Chỉ chọn được Tổ đang Hoạt động');
    });
    it('2. chặn rút Tổ khi còn Công việc chưa Hoàn tất hoặc Đã hủy kèm danh sách blockers (TC-12, FR-12)', async () => {
        const manager = await login('0900000002');
        const coordinator = await login('0900000003');
        const crewLeader = await login('0900000011', 'Vinacon2026', 'MOBILE');
        const projectId = 1; // NXA
        const tct01 = await db.selectFrom('crew').select('id').where('code', '=', 'TCT-01').executeTakeFirstOrThrow();
        const crewId = Number(tct01.id);
        const pc = await db
            .selectFrom('project_crew')
            .select('id')
            .where('project_id', '=', String(projectId))
            .where('crew_id', '=', String(crewId))
            .where('left_on', 'is', null)
            .executeTakeFirstOrThrow();
        const projectCrewId = Number(pc.id);
        const area = await db.selectFrom('area').select('id').where('project_id', '=', String(projectId)).where('code', '=', 'K1').executeTakeFirstOrThrow();
        const workType = await db.selectFrom('work_type').select('id').where('project_id', '=', String(projectId)).where('code', '=', 'LCV-02').executeTakeFirstOrThrow();
        const version = await db.selectFrom('catalog_version').select('id').where('work_type_id', '=', workType.id).where('status', '=', 'EFFECTIVE').executeTakeFirstOrThrow();
        // Task 1: IN_PROGRESS
        const task1Id = await createOpenTask(projectId, Number(area.id), Number(workType.id), Number(version.id), coordinator.accountId, `TC12-IP-${Date.now()}`);
        await assignTask(task1Id, crewId, coordinator.accountId);
        await withAction({ accountId: crewLeader.accountId, actingRole: 'CREW_LEADER' }, 'ACCEPT', async (trx) => {
            await trx.updateTable('crew_assignment').set({ accepted_by: String(crewLeader.accountId), accepted_at: new Date() }).where('task_id', '=', String(task1Id)).execute();
            await trx.updateTable('task').set({ status: 'ACCEPTED' }).where('id', '=', String(task1Id)).execute();
        });
        await recordChecklist(task1Id, Number(version.id), coordinator.accountId);
        await withAction({ accountId: crewLeader.accountId, actingRole: 'CREW_LEADER' }, 'START', async (trx) => {
            await trx.updateTable('task').set({ status: 'IN_PROGRESS' }).where('id', '=', String(task1Id)).execute();
        });
        // Task 2: CONSTRUCTION_DONE
        const task2Id = await createOpenTask(projectId, Number(area.id), Number(workType.id), Number(version.id), coordinator.accountId, `TC12-CD-${Date.now()}`);
        await assignTask(task2Id, crewId, coordinator.accountId);
        await withAction({ accountId: crewLeader.accountId, actingRole: 'CREW_LEADER' }, 'ACCEPT', async (trx) => {
            await trx.updateTable('crew_assignment').set({ accepted_by: String(crewLeader.accountId), accepted_at: new Date() }).where('task_id', '=', String(task2Id)).execute();
            await trx.updateTable('task').set({ status: 'ACCEPTED' }).where('id', '=', String(task2Id)).execute();
        });
        await recordChecklist(task2Id, Number(version.id), coordinator.accountId);
        await withAction({ accountId: crewLeader.accountId, actingRole: 'CREW_LEADER' }, 'START', async (trx) => {
            await trx.updateTable('task').set({ status: 'IN_PROGRESS' }).where('id', '=', String(task2Id)).execute();
        });
        await withAction({ accountId: crewLeader.accountId, actingRole: 'CREW_LEADER' }, 'REPORT_DONE', async (trx) => {
            await trx.updateTable('task').set({ status: 'CONSTRUCTION_DONE' }).where('id', '=', String(task2Id)).execute();
        });
        // Task 3: SUSPENDED (từ IN_PROGRESS)
        const task3Id = await createOpenTask(projectId, Number(area.id), Number(workType.id), Number(version.id), coordinator.accountId, `TC12-SP-${Date.now()}`);
        await assignTask(task3Id, crewId, coordinator.accountId);
        await withAction({ accountId: crewLeader.accountId, actingRole: 'CREW_LEADER' }, 'ACCEPT', async (trx) => {
            await trx.updateTable('crew_assignment').set({ accepted_by: String(crewLeader.accountId), accepted_at: new Date() }).where('task_id', '=', String(task3Id)).execute();
            await trx.updateTable('task').set({ status: 'ACCEPTED' }).where('id', '=', String(task3Id)).execute();
        });
        await recordChecklist(task3Id, Number(version.id), coordinator.accountId);
        await withAction({ accountId: crewLeader.accountId, actingRole: 'CREW_LEADER' }, 'START', async (trx) => {
            await trx.updateTable('task').set({ status: 'IN_PROGRESS' }).where('id', '=', String(task3Id)).execute();
        });
        await withAction({ accountId: manager.accountId, actingRole: 'PROJECT_MANAGER' }, 'SUSPEND', async (trx) => {
            await trx.updateTable('task').set({ status: 'SUSPENDED' }).where('id', '=', String(task3Id)).execute();
        }, { reason: 'Tạm dừng để kiểm tra blocker FR-12' });
        // Quản lý dự án gọi PROJECT_CREW_REMOVE -> 422 BLOCKED (FR-12)
        const removeRes = await cmd(manager, 'PROJECT_CREW_REMOVE', {
            projectCrewId,
            reason: 'Rút Tổ để chuyển sang công trình khác',
        });
        expect(removeRes.response.status).toBe(422);
        const removeError = (await getError(removeRes));
        expect(removeError.code).toBe('BLOCKED');
        expect(removeError.rule).toBe('FR-12');
        expect(removeError.blockers).toBeDefined();
        expect(removeError.blockers.length).toBeGreaterThanOrEqual(3);
        // Kiểm tra todo và description phân loại theo trạng thái
        const blocker1 = removeError.blockers.find((b) => b.refId === task1Id);
        expect(blocker1).toBeDefined();
        expect(blocker1.todo).toBe('Điều phối viên thu hồi, đổi Tổ hoặc Quản lý dự án hủy Công việc.');
        expect(blocker1.screen).toBe('MH-W16');
        const blocker2 = removeError.blockers.find((b) => b.refId === task2Id);
        expect(blocker2).toBeDefined();
        expect(blocker2.todo).toBe('Không thu hồi được; làm tiếp đến Hoàn tất hoặc Quản lý dự án hủy Công việc.');
        expect(blocker2.screen).toBe('MH-W16');
        const blocker3 = removeError.blockers.find((b) => b.refId === task3Id);
        expect(blocker3).toBeDefined();
        expect(blocker3.description).toContain('trước khi dừng: Đang thực hiện');
        expect(blocker3.todo).toBe('Điều phối viên thu hồi, đổi Tổ hoặc Quản lý dự án hủy Công việc.');
    });
    it('3. rút Tổ thành công khi Công việc đã kết thúc, chuyển vướng mắc (ISSUE_TRANSFERRED), bảo toàn lịch sử và chọn lại được (TC-12, FR-12, RL-19)', async () => {
        const manager = await login('0900000002');
        const crewLeader = await login('0900000011', 'Vinacon2026', 'MOBILE');
        const projectId = 1;
        const tct01 = await db.selectFrom('crew').select('id').where('code', '=', 'TCT-01').executeTakeFirstOrThrow();
        const crewId = Number(tct01.id);
        const pc = await db
            .selectFrom('project_crew')
            .select('id')
            .where('project_id', '=', String(projectId))
            .where('crew_id', '=', String(crewId))
            .where('left_on', 'is', null)
            .executeTakeFirstOrThrow();
        const projectCrewId = Number(pc.id);
        // Tìm các task đang mở của TCT-01 trong dự án 1 và chuyển sang CANCELLED
        const openTasks = await db
            .selectFrom('crew_assignment as a')
            .innerJoin('task as t', 't.id', 'a.task_id')
            .select(['t.id as id', 't.status as status'])
            .where('a.crew_id', '=', String(crewId))
            .where('t.project_id', '=', String(projectId))
            .where('a.revoked_at', 'is', null)
            .where('t.status', 'not in', ['COMPLETED', 'CANCELLED'])
            .execute();
        for (const ot of openTasks) {
            await withAction({ accountId: manager.accountId, actingRole: 'PROJECT_MANAGER' }, 'CANCEL', async (trx) => {
                await trx.updateTable('task').set({ status: 'CANCELLED' }).where('id', '=', ot.id).execute();
            }, { reason: 'Hủy để hoàn thành việc rút Tổ' });
        }
        // Tạo một vướng mắc cấp CREW do Tổ trưởng Vũ Văn Hùng đang giữ
        const canceledTaskId = openTasks[0]?.id;
        let issueId = 0;
        if (canceledTaskId) {
            const createdIssue = await withAction({ accountId: crewLeader.accountId, actingRole: 'CREW_LEADER' }, 'ISSUE_CREATE', async (trx) => {
                const row = await trx.insertInto('issue').values({
                    task_id: String(canceledTaskId),
                    crew_id: String(crewId),
                    category: 'OTHER',
                    level: 'CREW',
                    content: 'Vướng mắc do Tổ trưởng đang xử lý trước khi rút Tổ',
                    reporter_id: String(crewLeader.accountId),
                    handler_id: String(crewLeader.accountId),
                    recorded_at: new Date(),
                }).returning('id').executeTakeFirstOrThrow();
                return Number(row.id);
            });
            issueId = createdIssue;
        }
        // Quản lý dự án rút Tổ thành công
        const leaveReason = 'Hoàn thành đợt thi công móng';
        const removeRes = await cmd(manager, 'PROJECT_CREW_REMOVE', {
            projectCrewId,
            reason: leaveReason,
        });
        expect(removeRes.response.status).toBe(200);
        expect(removeRes.body.ok).toBe(true);
        // Tổ trưởng không còn thấy dự án 1 trong ME
        const meRes = await q(crewLeader, 'ME');
        const proj1 = meRes.body.projects.find((p) => p.id === projectId);
        expect(proj1?.crewIds.includes(crewId) ?? false).toBe(false);
        // Vướng mắc cấp CREW tự động chuyển sang handler khác
        if (issueId > 0) {
            const issueRow = await db.selectFrom('issue').select(['handler_id', 'status']).where('id', '=', String(issueId)).executeTakeFirstOrThrow();
            expect(Number(issueRow.handler_id)).not.toBe(crewLeader.accountId);
        }
        // Tra cứu PROJECT_CREWS: mặc định (không includeLeft) -> không còn TCT-01
        const activeList = await q(manager, 'PROJECT_CREWS', { projectId });
        expect(activeList.body.some((c) => c.crewId === crewId)).toBe(false);
        // Tra cứu PROJECT_CREWS: includeLeft: true -> có TCT-01 với leftOn và leaveReason
        const allList = await q(manager, 'PROJECT_CREWS', { projectId, includeLeft: true });
        const leftItem = allList.body.find((c) => c.projectCrewId === projectCrewId);
        expect(leftItem).toBeDefined();
        expect(leftItem.leftOn).not.toBeNull();
        expect(leftItem.leaveReason).toBe(leaveReason);
        // Hồ sơ Tổ (CREW_PROFILE) và dữ liệu cũ vẫn tra cứu được nguyên vẹn (RL-19)
        const profileRes = await q(manager, 'CREW_PROFILE', { crewId });
        expect(profileRes.response.status).toBe(200);
        const projInProfile = profileRes.body.projects.find((p) => p.projectCrewId === projectCrewId);
        expect(projInProfile).toBeDefined();
        expect(projInProfile.leftOn).not.toBeNull();
        // Chọn lại Tổ TCT-01 vào dự án bằng đợt mới thành công
        const reAddRes = await cmd(manager, 'PROJECT_CREW_ADD', {
            projectId,
            crewId,
        });
        expect(reAddRes.response.status).toBe(200);
        const newProjectCrewId = reAddRes.body.id;
        expect(newProjectCrewId).not.toBe(projectCrewId);
        // Tổ trưởng thấy lại dự án 1
        const meReAdd = await q(crewLeader, 'ME');
        const proj1ReAdd = meReAdd.body.projects.find((p) => p.id === projectId);
        expect(proj1ReAdd).toBeDefined();
        expect(proj1ReAdd.crewIds).toContain(crewId);
    });
    it('4. kiểm tra ràng buộc ngày (ck_pc_dates), thiếu lý do và chặn khi dự án Đã kết thúc (FR-09, FR-12)', async () => {
        const manager = await login('0900000002');
        const admin = await login('0900000001');
        const qc = await login('0900000005');
        const projectId = 1;
        const tcp01 = await db.selectFrom('crew').select('id').where('code', '=', 'TCP-01').executeTakeFirstOrThrow();
        const pc = await db
            .selectFrom('project_crew')
            .select(['id', 'joined_on as joinedOn'])
            .where('project_id', '=', String(projectId))
            .where('crew_id', '=', String(tcp01.id))
            .where('left_on', 'is', null)
            .executeTakeFirstOrThrow();
        const projectCrewId = Number(pc.id);
        // 4.1. Lý do rỗng -> 400 VALIDATION
        await expectError(cmd(manager, 'PROJECT_CREW_REMOVE', { projectCrewId, reason: '   ' }), 'VALIDATION');
        // 4.2. Ngày rút trước ngày vào (ck_pc_dates) -> 400 VALIDATION
        await expectError(cmd(manager, 'PROJECT_CREW_REMOVE', {
            projectCrewId,
            reason: 'Rút Tổ với ngày sai',
            leftOn: '2020-01-01',
        }), 'VALIDATION', 'ck_pc_dates');
        // 4.3. Dự án Đã kết thúc (CLOSED) -> chặn cả ADD và REMOVE với 422 RULE (FR-09)
        // Tạo dự án riêng để đóng
        const closedProj = await cmd(admin, 'PROJECT_CREATE', {
            code: 'DA-CLSD',
            name: 'Dự án đóng kiểm thử',
            managerAccountId: manager.accountId,
        });
        const closedProjId = closedProj.body.id;
        // Đưa TCP-01 vào trước khi đóng
        const addBeforeClose = await cmd(manager, 'PROJECT_CREW_ADD', {
            projectId: closedProjId,
            crewId: Number(tcp01.id),
        });
        const closedProjectCrewId = addBeforeClose.body.id;
        // Thêm QC và kích hoạt dự án
        await withAction({ accountId: admin.accountId, actingRole: 'ADMIN' }, 'MEMBER_ADD', async (trx) => {
            await trx.insertInto('project_member').values({
                project_id: String(closedProjId),
                account_id: String(qc.accountId),
                role: 'QC',
            }).execute();
        });
        const actRes = await cmd(manager, 'PROJECT_ACTIVATE', { projectId: closedProjId });
        expect(actRes.response.status).toBe(200);
        // Đóng dự án qua lệnh PROJECT_CLOSE
        const closeRes = await cmd(manager, 'PROJECT_CLOSE', {
            projectId: closedProjId,
            reason: 'Đóng dự án kiểm thử',
        });
        expect(closeRes.response.status).toBe(200);
        // Thử ADD vào dự án CLOSED -> 422 RULE (FR-09)
        const tbt01 = await db.selectFrom('crew').select('id').where('code', '=', 'TBT-01').executeTakeFirstOrThrow();
        const addClosedRes = await expectError(cmd(manager, 'PROJECT_CREW_ADD', { projectId: closedProjId, crewId: Number(tbt01.id) }), 'RULE', 'FR-09');
        expect(addClosedRes.message).toContain('Dự án Đã kết thúc chỉ còn để xem và tra cứu; mở lại dự án trước');
        // Thử REMOVE khỏi dự án CLOSED -> 422 RULE (FR-09)
        const removeClosedRes = await expectError(cmd(manager, 'PROJECT_CREW_REMOVE', {
            projectCrewId: closedProjectCrewId,
            reason: 'Rút khỏi dự án đã đóng',
        }), 'RULE', 'FR-09');
        expect(removeClosedRes.message).toContain('Dự án Đã kết thúc chỉ còn để xem và tra cứu; mở lại dự án trước');
    });
});
