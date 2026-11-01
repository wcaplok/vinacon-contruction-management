import { describe, expect, it } from 'vitest';
import { db } from '../db/kysely';
import { withAction } from '../db/withAction';
import { cmd, expectError, login, q, useTestDatabase } from './helpers';
useTestDatabase();
async function createTestTask(projectId, areaId, actorId, code = `TC10-${Date.now()}`) {
    const workType = await db
        .selectFrom('work_type')
        .select('id')
        .where('project_id', '=', String(projectId))
        .where('code', '=', 'LCV-04')
        .executeTakeFirstOrThrow();
    const version = await db
        .selectFrom('catalog_version')
        .select('id')
        .where('work_type_id', '=', workType.id)
        .where('status', '=', 'EFFECTIVE')
        .executeTakeFirstOrThrow();
    return withAction({ accountId: actorId, actingRole: 'COORDINATOR' }, 'TASK_CREATE', async (trx) => {
        const task = await trx.insertInto('task').values({
            project_id: String(projectId),
            area_id: String(areaId),
            work_type_id: String(workType.id),
            catalog_version_id: String(version.id),
            code,
            name: 'Công việc kiểm thử TC-10',
            planned_start_date: '2026-10-25',
            due_date: '2026-10-30',
            created_by: String(actorId),
        }).returning('id').executeTakeFirstOrThrow();
        return Number(task.id);
    });
}
describe('TC-10: Quản lý hạng mục, khu vực', () => {
    it('truy vấn cây hạng mục và khu vực (PROJECT_STRUCTURE)', async () => {
        const manager = await login('0900000002');
        const coordinator = await login('0900000003');
        const qc = await login('0900000005');
        const crewLeader = await login('0900000011', 'Vinacon2026', 'MOBILE');
        // Tạo 1 công việc tại K1 để kiểm tra đếm taskCount
        const k1AreaRow = await db.selectFrom('area').select('id').where('code', '=', 'K1').executeTakeFirstOrThrow();
        await createTestTask(1, Number(k1AreaRow.id), coordinator.accountId, 'K1-001');
        // 1. Quản lý dự án, Điều phối viên, QC đều xem được cấu trúc dự án NXA (id = 1)
        const resPm = await q(manager, 'PROJECT_STRUCTURE', { projectId: 1 });
        expect(resPm.response.status).toBe(200);
        const resCo = await q(coordinator, 'PROJECT_STRUCTURE', { projectId: 1 });
        expect(resCo.response.status).toBe(200);
        const resQc = await q(qc, 'PROJECT_STRUCTURE', { projectId: 1 });
        expect(resQc.response.status).toBe(200);
        // Tổ trưởng không thuộc STAFF truy vấn PROJECT_STRUCTURE -> 403 FORBIDDEN
        await expectError(q(crewLeader, 'PROJECT_STRUCTURE', { projectId: 1 }), 'FORBIDDEN');
        // 2. Kiểm tra dữ liệu cấu trúc
        const structure = resPm.body;
        expect(structure.sections.length).toBe(3);
        const nx = structure.sections.find((s) => s.code === 'NX');
        const vp = structure.sections.find((s) => s.code === 'VP');
        const ht = structure.sections.find((s) => s.code === 'HT');
        expect(nx).toBeDefined();
        expect(vp).toBeDefined();
        expect(ht).toBeDefined();
        // Hạng mục đã có khu vực -> canDelete = false
        expect(nx.canDelete).toBe(false);
        expect(vp.canDelete).toBe(false);
        expect(ht.canDelete).toBe(false);
        expect(nx.isActive).toBe(true);
        // Khu vực K1, K2 đã có Công việc và Điều phối viên -> canDelete = false
        const k1 = nx.areas.find((a) => a.code === 'K1');
        const k2 = nx.areas.find((a) => a.code === 'K2');
        const k3 = nx.areas.find((a) => a.code === 'K3');
        expect(k1).toBeDefined();
        expect(k1.taskCount).toBeGreaterThan(0);
        expect(k1.canDelete).toBe(false);
        expect(k1.coordinatorNames).toContain('Phạm Minh Đức');
        expect(k2).toBeDefined();
        expect(k2.canDelete).toBe(false);
        expect(k2.coordinatorNames).toContain('Phạm Minh Đức');
        // K3 chưa có Công việc nhưng đã có Điều phối viên (Hoàng Thu Trang) phụ trách -> canDelete = false
        expect(k3).toBeDefined();
        expect(k3.taskCount).toBe(0);
        expect(k3.canDelete).toBe(false);
        expect(k3.coordinatorNames).toContain('Hoàng Thu Trang');
    });
    it('thêm, sửa, kiểm tra mã trùng và phân quyền thao tác hạng mục / khu vực', async () => {
        const manager = await login('0900000002');
        const coordinator = await login('0900000003');
        // 1. Phân quyền: Điều phối viên không được thêm hạng mục -> 403
        await expectError(cmd(coordinator, 'SECTION_CREATE', { projectId: 1, code: 'TH', name: 'Hạng mục thử' }), 'FORBIDDEN');
        // 2. Quản lý dự án thêm hạng mục mới TH
        const createdSec = await cmd(manager, 'SECTION_CREATE', {
            projectId: 1,
            code: 'TH',
            name: 'Hạng mục thêm thử',
        });
        expect(createdSec.response.status).toBe(200);
        expect(createdSec.body.ok).toBe(true);
        const sectionId = createdSec.body.id;
        // Kiểm tra audit_log có ghi SECTION_CREATE
        const auditSec = await db
            .selectFrom('audit_log')
            .selectAll()
            .where('object_type', '=', 'project_section')
            .where('object_id', '=', String(sectionId))
            .where('action', '=', 'SECTION_CREATE')
            .execute();
        expect(auditSec.length).toBeGreaterThan(0);
        // Hạng mục mới chưa có khu vực nào -> canDelete = true
        const structAfterSec = (await q(manager, 'PROJECT_STRUCTURE', { projectId: 1 })).body;
        const thSec = structAfterSec.sections.find((s) => s.id === sectionId);
        expect(thSec).toBeDefined();
        expect(thSec.canDelete).toBe(true);
        expect(thSec.areas.length).toBe(0);
        // 3. Quản lý dự án sửa tên hạng mục (SECTION_UPDATE)
        const updatedSec = await cmd(manager, 'SECTION_UPDATE', {
            sectionId,
            name: 'Hạng mục thử sửa tên',
        });
        expect(updatedSec.response.status).toBe(200);
        const auditSecUpd = await db
            .selectFrom('audit_log')
            .selectAll()
            .where('object_type', '=', 'project_section')
            .where('object_id', '=', String(sectionId))
            .where('action', '=', 'SECTION_UPDATE')
            .execute();
        expect(auditSecUpd.length).toBeGreaterThan(0);
        // 4. Mã hạng mục trùng trong cùng dự án bị từ chối 409 CONFLICT uq_section_code
        await expectError(cmd(manager, 'SECTION_CREATE', { projectId: 1, code: 'NX', name: 'Trùng mã NX' }), 'CONFLICT', 'uq_section_code');
        await expectError(cmd(manager, 'SECTION_CREATE', { projectId: 1, code: 'TH', name: 'Trùng mã TH' }), 'CONFLICT', 'uq_section_code');
        // 5. Quản lý dự án thêm khu vực TH1 vào hạng mục TH
        const createdArea = await cmd(manager, 'AREA_CREATE', {
            sectionId,
            code: 'TH1',
            name: 'Khu thử 1',
            locationDesc: 'Trục A-B',
        });
        expect(createdArea.response.status).toBe(200);
        expect(createdArea.body.ok).toBe(true);
        const areaId = createdArea.body.id;
        // Kiểm tra audit_log có ghi AREA_CREATE
        const auditArea = await db
            .selectFrom('audit_log')
            .selectAll()
            .where('object_type', '=', 'area')
            .where('object_id', '=', String(areaId))
            .where('action', '=', 'AREA_CREATE')
            .execute();
        expect(auditArea.length).toBeGreaterThan(0);
        // Bây giờ hạng mục TH có khu vực nên canDelete = false; còn TH1 chưa có task và người phụ trách -> canDelete = true
        const structAfterArea = (await q(manager, 'PROJECT_STRUCTURE', { projectId: 1 })).body;
        const thSec2 = structAfterArea.sections.find((s) => s.id === sectionId);
        expect(thSec2.canDelete).toBe(false);
        const th1Area = thSec2.areas.find((a) => a.id === areaId);
        expect(th1Area).toBeDefined();
        expect(th1Area.canDelete).toBe(true);
        expect(th1Area.locationDesc).toBe('Trục A-B');
        // 6. Quản lý dự án sửa khu vực (AREA_UPDATE)
        const updatedArea = await cmd(manager, 'AREA_UPDATE', {
            areaId,
            name: 'Khu thử 1 đã sửa',
            locationDesc: 'Trục C-D',
        });
        expect(updatedArea.response.status).toBe(200);
        const auditAreaUpd = await db
            .selectFrom('audit_log')
            .selectAll()
            .where('object_type', '=', 'area')
            .where('object_id', '=', String(areaId))
            .where('action', '=', 'AREA_UPDATE')
            .execute();
        expect(auditAreaUpd.length).toBeGreaterThan(0);
        // Xóa trắng mô tả vị trí khu vực (locationDesc: null)
        const clearedArea = await cmd(manager, 'AREA_UPDATE', {
            areaId,
            locationDesc: null,
        });
        expect(clearedArea.response.status).toBe(200);
        const areaAfterClear = await db
            .selectFrom('area')
            .select(['name', 'location_desc'])
            .where('id', '=', String(areaId))
            .executeTakeFirstOrThrow();
        expect(areaAfterClear.location_desc).toBeNull();
        // 7. Mã khu vực trùng trong cùng hạng mục bị từ chối 409 CONFLICT uq_area_code
        await expectError(cmd(manager, 'AREA_CREATE', { sectionId, code: 'TH1', name: 'Trùng mã TH1' }), 'CONFLICT', 'uq_area_code');
        await expectError(cmd(manager, 'AREA_CREATE', { sectionId: 1, code: 'K1', name: 'Trùng mã K1 trong NX' }), 'CONFLICT', 'uq_area_code');
        // Mã khu vực trùng nhưng ở KHÁC hạng mục thì ĐƯỢC PHÉP
        const areaOtherSec = await cmd(manager, 'AREA_CREATE', {
            sectionId,
            code: 'K1',
            name: 'K1 trong hạng mục TH',
        });
        expect(areaOtherSec.response.status).toBe(200);
        const areaOtherSecId = areaOtherSec.body.id;
        // 8. Xóa khu vực và hạng mục:
        // Khu vực có Công việc (K1 ở NX) -> từ chối 422
        await expectError(cmd(manager, 'AREA_DELETE', { areaId: 1 }), 'RULE', 'fk_aa_area');
        // Hạng mục TH đang có khu vực -> xóa bị từ chối 422 fk_area_section
        await expectError(cmd(manager, 'SECTION_DELETE', { sectionId }), 'RULE', 'fk_area_section');
        // Xóa các khu vực trong TH (areaOtherSecId, areaId) -> thành công 200
        const delArea1 = await cmd(manager, 'AREA_DELETE', { areaId: areaOtherSecId });
        expect(delArea1.response.status).toBe(200);
        const delArea2 = await cmd(manager, 'AREA_DELETE', { areaId });
        expect(delArea2.response.status).toBe(200);
        // Sau khi TH không còn khu vực nào -> xóa hạng mục TH -> thành công 200
        const delSec = await cmd(manager, 'SECTION_DELETE', { sectionId });
        expect(delSec.response.status).toBe(200);
        // Kiểm tra audit_log ghi nhận xóa
        const auditDel = await db
            .selectFrom('audit_log')
            .selectAll()
            .where('object_type', '=', 'project_section')
            .where('object_id', '=', String(sectionId))
            .where('action', '=', 'SECTION_DELETE')
            .execute();
        expect(auditDel.length).toBeGreaterThan(0);
    });
    it('ngừng dùng / dùng lại hạng mục, khu vực và chặn lập Công việc ở mục ngừng dùng (FR-10)', async () => {
        const manager = await login('0900000002');
        const project = await db.selectFrom('project').select('id').where('code', '=', 'NXA').executeTakeFirstOrThrow();
        const workType = await db
            .selectFrom('work_type')
            .select('id')
            .where('project_id', '=', project.id)
            .where('code', '=', 'LCV-04')
            .executeTakeFirstOrThrow();
        const version = await db
            .selectFrom('catalog_version')
            .select('id')
            .where('work_type_id', '=', workType.id)
            .where('status', '=', 'EFFECTIVE')
            .executeTakeFirstOrThrow();
        // Tìm khu vực K3 (section NX)
        const k3Area = await db.selectFrom('area').select(['id', 'section_id']).where('project_id', '=', project.id).where('code', '=', 'K3').executeTakeFirstOrThrow();
        const k3Id = Number(k3Area.id);
        const nxSectionId = Number(k3Area.section_id);
        // 1. Ngừng dùng khu vực K3
        const setInactiveArea = await cmd(manager, 'AREA_SET_ACTIVE', { areaId: k3Id, active: false });
        expect(setInactiveArea.response.status).toBe(200);
        const k3Row = await db.selectFrom('area').select('is_active').where('id', '=', String(k3Id)).executeTakeFirstOrThrow();
        expect(k3Row.is_active).toBe(false);
        // Thử lập Công việc mới tại K3 đang ngừng dùng -> bị trigger M08 chặn với rule FR-10
        await expect(withAction({ accountId: manager.accountId, actingRole: 'COORDINATOR' }, 'TASK_CREATE', async (trx) => {
            await trx.insertInto('task').values({
                project_id: project.id,
                area_id: String(k3Id),
                work_type_id: workType.id,
                catalog_version_id: version.id,
                code: `TC10-${Date.now()}`,
                name: 'Công việc thử lập ở khu vực ngừng dùng',
                planned_start_date: '2026-10-25',
                due_date: '2026-10-30',
                created_by: String(manager.accountId),
            }).execute();
        })).rejects.toMatchObject({ rule: 'FR-10', message: 'Hạng mục hoặc khu vực đã ngừng dùng' });
        // Dùng lại khu vực K3
        const setActiveArea = await cmd(manager, 'AREA_SET_ACTIVE', { areaId: k3Id, active: true });
        expect(setActiveArea.response.status).toBe(200);
        expect((await db.selectFrom('area').select('is_active').where('id', '=', String(k3Id)).executeTakeFirstOrThrow()).is_active).toBe(true);
        // Tạo một Công việc tại K1 trước khi ngừng dùng hạng mục NX
        const k1Area = await db.selectFrom('area').select('id').where('project_id', '=', project.id).where('code', '=', 'K1').executeTakeFirstOrThrow();
        await createTestTask(Number(project.id), Number(k1Area.id), manager.accountId, `K1-${Date.now()}`);
        // 2. Ngừng dùng hạng mục NX
        const setInactiveSec = await cmd(manager, 'SECTION_SET_ACTIVE', { sectionId: nxSectionId, active: false });
        expect(setInactiveSec.response.status).toBe(200);
        expect((await db.selectFrom('project_section').select('is_active').where('id', '=', String(nxSectionId)).executeTakeFirstOrThrow()).is_active).toBe(false);
        // Thử lập Công việc mới tại K3 (khu vực active nhưng hạng mục NX inactive) -> bị trigger M08 chặn
        await expect(withAction({ accountId: manager.accountId, actingRole: 'COORDINATOR' }, 'TASK_CREATE', async (trx) => {
            await trx.insertInto('task').values({
                project_id: project.id,
                area_id: String(k3Id),
                work_type_id: workType.id,
                catalog_version_id: version.id,
                code: `TC10-${Date.now()}`,
                name: 'Công việc thử lập ở hạng mục ngừng dùng',
                planned_start_date: '2026-10-25',
                due_date: '2026-10-30',
                created_by: String(manager.accountId),
            }).execute();
        })).rejects.toMatchObject({ rule: 'FR-10', message: 'Hạng mục hoặc khu vực đã ngừng dùng' });
        // Các Công việc đã có trước đó tại NX vẫn giữ nguyên trạng thái
        const existingTasks = await db.selectFrom('task').select(['code', 'status']).where('project_id', '=', project.id).execute();
        expect(existingTasks.length).toBeGreaterThan(0);
        // Dùng lại hạng mục NX
        const setActiveSec = await cmd(manager, 'SECTION_SET_ACTIVE', { sectionId: nxSectionId, active: true });
        expect(setActiveSec.response.status).toBe(200);
        expect((await db.selectFrom('project_section').select('is_active').where('id', '=', String(nxSectionId)).executeTakeFirstOrThrow()).is_active).toBe(true);
    });
    it('chặn thêm, sửa, ngừng dùng, xóa hạng mục và khu vực khi dự án Đã kết thúc (CLOSED — FR-09)', async () => {
        const admin = await login('0900000001');
        const manager = await login('0900000002');
        // Tạo dự án mới để chuyển sang CLOSED
        const created = await cmd(admin, 'PROJECT_CREATE', {
            code: 'DA-10-CL',
            name: 'Dự án đóng để thử FR-10',
            managerAccountId: manager.accountId,
        });
        const closedProjId = created.body.id;
        // Thêm một hạng mục và một khu vực trước khi đóng dự án
        const sec = await cmd(manager, 'SECTION_CREATE', {
            projectId: closedProjId,
            code: 'SEC-CL',
            name: 'Hạng mục dự án đóng',
        });
        const secId = sec.body.id;
        const ar = await cmd(manager, 'AREA_CREATE', {
            sectionId: secId,
            code: 'AR-CL',
            name: 'Khu vực dự án đóng',
        });
        const arId = ar.body.id;
        // Thêm QC rồi kích hoạt và kết thúc dự án
        await withAction({ accountId: admin.accountId, actingRole: 'ADMIN' }, 'MEMBER_ADD', (trx) => trx.insertInto('project_member').values({ project_id: String(closedProjId), account_id: '5', role: 'QC' }).execute().then(() => undefined));
        await cmd(manager, 'PROJECT_ACTIVATE', { projectId: closedProjId });
        await cmd(manager, 'PROJECT_CLOSE', { projectId: closedProjId, reason: 'Đóng dự án kiểm thử' });
        // Khi dự án CLOSED:
        // 1. SECTION_CREATE -> bị chặn
        await expectError(cmd(manager, 'SECTION_CREATE', { projectId: closedProjId, code: 'NEW-SEC', name: 'Thêm khi đóng' }), 'RULE', 'FR-09');
        // 2. SECTION_UPDATE -> bị chặn
        await expectError(cmd(manager, 'SECTION_UPDATE', { sectionId: secId, name: 'Sửa khi đóng' }), 'RULE', 'FR-09');
        // 3. SECTION_SET_ACTIVE -> bị chặn
        await expectError(cmd(manager, 'SECTION_SET_ACTIVE', { sectionId: secId, active: false }), 'RULE', 'FR-09');
        // 4. SECTION_DELETE -> bị chặn
        await expectError(cmd(manager, 'SECTION_DELETE', { sectionId: secId }), 'RULE', 'FR-09');
        // 5. AREA_CREATE -> bị chặn
        await expectError(cmd(manager, 'AREA_CREATE', { sectionId: secId, code: 'NEW-AR', name: 'Thêm khu khi đóng' }), 'RULE', 'FR-09');
        // 6. AREA_UPDATE -> bị chặn
        await expectError(cmd(manager, 'AREA_UPDATE', { areaId: arId, name: 'Sửa khu khi đóng' }), 'RULE', 'FR-09');
        // 7. AREA_SET_ACTIVE -> bị chặn
        await expectError(cmd(manager, 'AREA_SET_ACTIVE', { areaId: arId, active: false }), 'RULE', 'FR-09');
        // 8. AREA_DELETE -> bị chặn
        await expectError(cmd(manager, 'AREA_DELETE', { areaId: arId }), 'RULE', 'FR-09');
    });
});
