import { describe, expect, it } from 'vitest';
import { db } from '../db/kysely';
import { withAction } from '../db/withAction';
import { cmd, expectError, login, q, useTestDatabase } from './helpers';
useTestDatabase();
describe('TC-13: Quản lý Loại công việc (FR-13)', () => {
    it('quản lý, lọc, sao chép và xóa Loại công việc đúng quyền, phạm vi và dữ liệu', async () => {
        const suffix = String(Date.now());
        const admin = await login('0900000001');
        const manager = await login('0900000002');
        const coordinator = await login('0900000003');
        const qc = await login('0900000005');
        const qcMobile = await login('0900000005', 'Vinacon2026', 'MOBILE');
        const crewLeader = await login('0900000011', 'Vinacon2026', 'MOBILE');
        const projectResult = await cmd(admin, 'PROJECT_CREATE', {
            code: `TC13-${suffix}`,
            name: 'Dự án kiểm thử FR-13',
            managerAccountId: manager.accountId,
        });
        expect(projectResult.response.status).toBe(200);
        const projectId = projectResult.body.id;
        await expectError(cmd(manager, 'WORK_TYPE_CREATE', { projectId, code: `T13-${suffix}`, name: 'Ngoài quyền QC' }), 'FORBIDDEN');
        await expectError(cmd(coordinator, 'WORK_TYPE_CREATE', { projectId, code: `T13-${suffix}`, name: 'Ngoài quyền QC' }), 'FORBIDDEN');
        await expectError(cmd(admin, 'WORK_TYPE_CREATE', { projectId, code: `T13-${suffix}`, name: 'Quản trị viên' }), 'FORBIDDEN');
        await expectError(cmd(crewLeader, 'WORK_TYPE_CREATE', { projectId, code: `T13-${suffix}`, name: 'Tổ trưởng' }), 'FORBIDDEN');
        await expectError(cmd(qc, 'WORK_TYPE_CREATE', { projectId, code: `T13-${suffix}`, name: 'QC ngoài dự án' }), 'FORBIDDEN');
        await expectError(cmd(qcMobile, 'WORK_TYPE_CREATE', { projectId: 1, code: `T13-${suffix}`, name: 'Sai kênh' }), 'FORBIDDEN');
        const addedQc = await cmd(manager, 'MEMBER_ADD', {
            projectId,
            accountId: qc.accountId,
            role: 'QC',
            areaIds: [],
        });
        expect(addedQc.response.status).toBe(200);
        const activated = await cmd(manager, 'PROJECT_ACTIVATE', { projectId });
        expect(activated.response.status).toBe(200);
        const managerList = await q(manager, 'WORK_TYPES', { projectId });
        expect(managerList.response.status).toBe(200);
        const coordinatorList = await q(coordinator, 'WORK_TYPES', { projectId: 1 });
        const qcList = await q(qc, 'WORK_TYPES', { projectId: 1 });
        expect(coordinatorList.response.status).toBe(200);
        expect(qcList.response.status).toBe(200);
        await expectError(q(manager, 'CATALOG_SOURCES', { excludeProjectId: projectId }), 'FORBIDDEN');
        const trades = await q(qc, 'TRADES');
        const steelTrade = trades.body.find((trade) => trade.name === 'Cốt thép');
        expect(steelTrade).toBeDefined();
        const code = `T13-${suffix}`;
        const created = await cmd(qc, 'WORK_TYPE_CREATE', {
            projectId,
            code: code.toLowerCase(),
            name: 'Loại công việc TC-13',
            tradeId: steelTrade.id,
            description: 'Mô tả phục vụ kiểm chứng TC-13',
        });
        expect(created.response.status).toBe(200);
        const workTypeId = created.body.id;
        const allTypes = await q(qc, 'WORK_TYPES', { projectId, onlyUsable: false });
        expect(allTypes.body.some((item) => item.id === workTypeId)).toBe(true);
        const duplicate = await expectError(cmd(qc, 'WORK_TYPE_CREATE', { projectId, code, name: 'Mã trùng trong dự án' }), 'CONFLICT', 'uq_work_type_code');
        expect(duplicate.message).toContain('Mã đã có');
        const sameCodeElsewhere = await cmd(qc, 'WORK_TYPE_CREATE', {
            projectId: 1,
            code,
            name: 'Cùng mã ở dự án khác',
        });
        expect(sameCodeElsewhere.response.status).toBe(200);
        const updated = await cmd(qc, 'WORK_TYPE_UPDATE', {
            workTypeId,
            name: 'Loại công việc đã cập nhật',
            tradeId: steelTrade.id,
            description: 'Mô tả đã cập nhật',
        });
        expect(updated.response.status).toBe(200);
        const newType = (await q(qc, 'WORK_TYPES', { projectId })).body.find((item) => item.id === workTypeId);
        expect(newType).toMatchObject({
            code,
            name: 'Loại công việc đã cập nhật',
            description: 'Mô tả đã cập nhật',
            tradeId: steelTrade.id,
            taskCount: 0,
            effectiveVersionId: null,
            openVersion: null,
            canDelete: true,
            isActive: true,
        });
        const deactivated = await cmd(qc, 'WORK_TYPE_SET_ACTIVE', { workTypeId, active: false });
        expect(deactivated.response.status).toBe(200);
        const inactiveTypes = await q(qc, 'WORK_TYPES', { projectId, onlyUsable: true });
        expect(inactiveTypes.body.some((item) => item.id === workTypeId)).toBe(false);
        const reactivated = await cmd(qc, 'WORK_TYPE_SET_ACTIVE', { workTypeId, active: true });
        expect(reactivated.response.status).toBe(200);
        const seedProject = await db.selectFrom('project').select('id').where('code', '=', 'NXA').executeTakeFirstOrThrow();
        const sourceType = await db
            .selectFrom('work_type')
            .select(['id', 'code', 'name', 'trade_id', 'description'])
            .where('project_id', '=', seedProject.id)
            .where('code', '=', 'LCV-02')
            .executeTakeFirstOrThrow();
        const sourceVersion = await db
            .selectFrom('catalog_version')
            .select(['id', 'version_no'])
            .where('work_type_id', '=', sourceType.id)
            .where('status', '=', 'EFFECTIVE')
            .executeTakeFirstOrThrow();
        const sources = await q(qc, 'CATALOG_SOURCES', { excludeProjectId: projectId });
        expect(sources.response.status).toBe(200);
        expect(sources.body.some((source) => source.workTypeId === Number(sourceType.id) && source.projectCode === 'NXA')).toBe(true);
        expect(sources.body.every((source) => source.projectCode !== `TC13-${suffix}`)).toBe(true);
        const copied = await cmd(qc, 'WORK_TYPE_COPY', {
            projectId,
            sourceWorkTypeId: Number(sourceType.id),
        });
        expect(copied.response.status).toBe(200);
        const copiedId = copied.body.id;
        const copiedType = (await q(qc, 'WORK_TYPES', { projectId })).body.find((item) => item.id === copiedId);
        expect(copiedType).toMatchObject({
            code: sourceType.code,
            name: sourceType.name,
            tradeId: Number(sourceType.trade_id),
            isActive: true,
            taskCount: 0,
            effectiveVersionId: null,
            openVersion: { status: 'DRAFT' },
            canDelete: true,
        });
        const copiedVersion = await db
            .selectFrom('catalog_version')
            .select(['id', 'version_no', 'status', 'drafted_by'])
            .where('work_type_id', '=', String(copiedId))
            .executeTakeFirstOrThrow();
        expect(copiedVersion).toMatchObject({ version_no: 1, status: 'DRAFT', drafted_by: String(qc.accountId) });
        expect(Number(sourceVersion.version_no)).toBeGreaterThan(0);
        const sourceChecklist = await db
            .selectFrom('checklist_item')
            .select(['item_group', 'content', 'is_mandatory', 'sort_order'])
            .where('version_id', '=', sourceVersion.id)
            .orderBy('sort_order')
            .execute();
        const copiedChecklist = await db
            .selectFrom('checklist_item')
            .select(['item_group', 'content', 'is_mandatory', 'sort_order'])
            .where('version_id', '=', copiedVersion.id)
            .orderBy('sort_order')
            .execute();
        expect(copiedChecklist).toEqual(sourceChecklist);
        const sourcePoints = await db
            .selectFrom('inspection_point')
            .select(['id', 'name', 'timing', 'sort_order'])
            .where('version_id', '=', sourceVersion.id)
            .orderBy('sort_order')
            .execute();
        const copiedPoints = await db
            .selectFrom('inspection_point')
            .select(['id', 'name', 'timing', 'sort_order'])
            .where('version_id', '=', copiedVersion.id)
            .orderBy('sort_order')
            .execute();
        expect(copiedPoints.map(({ name, timing, sort_order }) => ({ name, timing, sort_order }))).toEqual(sourcePoints.map(({ name, timing, sort_order }) => ({ name, timing, sort_order })));
        const sourceCriteria = await db
            .selectFrom('inspection_criterion as criterion')
            .innerJoin('inspection_point as point', 'point.id', 'criterion.point_id')
            .select([
            'point.name as pointName',
            'criterion.content',
            'criterion.method_tolerance as methodTolerance',
            'criterion.sort_order as sortOrder',
        ])
            .where('point.version_id', '=', sourceVersion.id)
            .orderBy('point.sort_order')
            .orderBy('criterion.sort_order')
            .execute();
        const copiedCriteria = await db
            .selectFrom('inspection_criterion as criterion')
            .innerJoin('inspection_point as point', 'point.id', 'criterion.point_id')
            .select([
            'point.name as pointName',
            'criterion.content',
            'criterion.method_tolerance as methodTolerance',
            'criterion.sort_order as sortOrder',
        ])
            .where('point.version_id', '=', copiedVersion.id)
            .orderBy('point.sort_order')
            .orderBy('criterion.sort_order')
            .execute();
        expect(copiedCriteria).toEqual(sourceCriteria);
        const onlyUsableInTarget = await q(qc, 'WORK_TYPES', { projectId, onlyUsable: true });
        expect(onlyUsableInTarget.body.some((item) => item.id === copiedId)).toBe(false);
        await expectError(cmd(qc, 'WORK_TYPE_DELETE', { workTypeId: Number(sourceType.id) }), 'RULE', 'FR-13');
        const deleteCopy = await cmd(qc, 'WORK_TYPE_DELETE', { workTypeId: copiedId });
        expect(deleteCopy.response.status).toBe(200);
        expect(await db.selectFrom('catalog_version').select('id').where('work_type_id', '=', String(copiedId)).execute()).toHaveLength(0);
        expect(await db.selectFrom('work_type').select('id').where('id', '=', String(copiedId)).execute()).toHaveLength(0);
        const deleteType = await cmd(qc, 'WORK_TYPE_DELETE', { workTypeId });
        expect(deleteType.response.status).toBe(200);
        const deleteOther = await cmd(qc, 'WORK_TYPE_DELETE', { workTypeId: sameCodeElsewhere.body.id });
        expect(deleteOther.response.status).toBe(200);
        const area = await db
            .selectFrom('area')
            .select('id')
            .where('project_id', '=', seedProject.id)
            .where('code', '=', 'K1')
            .executeTakeFirstOrThrow();
        const effectiveType = await db
            .selectFrom('work_type')
            .select('id')
            .where('project_id', '=', seedProject.id)
            .where('code', '=', 'LCV-02')
            .executeTakeFirstOrThrow();
        const effectiveVersion = await db
            .selectFrom('catalog_version')
            .select('id')
            .where('work_type_id', '=', effectiveType.id)
            .where('status', '=', 'EFFECTIVE')
            .executeTakeFirstOrThrow();
        const existingTasks = await db.selectFrom('task').select('id').where('work_type_id', '=', effectiveType.id).execute();
        await withAction({ accountId: coordinator.accountId, actingRole: 'COORDINATOR' }, 'TASK_CREATE', async (trx) => {
            await trx
                .insertInto('task')
                .values({
                project_id: String(seedProject.id),
                area_id: String(area.id),
                work_type_id: String(effectiveType.id),
                catalog_version_id: String(effectiveVersion.id),
                code: `T13-${suffix}`,
                name: 'Công việc kiểm chứng số lượng FR-13',
                planned_start_date: '2026-10-30',
                due_date: '2026-11-01',
                created_by: String(coordinator.accountId),
            })
                .execute();
        });
        const seedTypes = await q(qc, 'WORK_TYPES', { projectId: Number(seedProject.id) });
        const effectiveItem = seedTypes.body.find((item) => item.id === Number(effectiveType.id));
        expect(effectiveItem?.taskCount).toBe(existingTasks.length + 1);
        expect(effectiveItem?.canDelete).toBe(false);
        const onlyUsableInSeed = await q(qc, 'WORK_TYPES', { projectId: Number(seedProject.id), onlyUsable: true });
        expect(onlyUsableInSeed.body.some((item) => item.id === Number(effectiveType.id))).toBe(true);
        const closedType = await cmd(qc, 'WORK_TYPE_CREATE', {
            projectId,
            code: `T13C${suffix}`,
            name: 'Loại công việc trong dự án sắp kết thúc',
        });
        expect(closedType.response.status).toBe(200);
        const closed = await cmd(manager, 'PROJECT_CLOSE', { projectId, reason: 'Đóng dự án theo kịch bản TC-13' });
        expect(closed.response.status).toBe(200);
        await expectError(cmd(qc, 'WORK_TYPE_UPDATE', { workTypeId: closedType.body.id, name: 'Không được sửa sau khi kết thúc' }), 'RULE', 'FR-09');
    });
});
