import { beforeAll, describe, expect, it } from 'vitest';
import { db } from '../db/kysely';
import { withAction } from '../db/withAction';
import { cmd, expectError, login, q, useTestDatabase } from './helpers';
useTestDatabase();
let setup;
describe('TC-29: Ghi nhận vướng mắc (FR-29)', () => {
    beforeAll(async () => {
        setup = await prepare(String(Date.now()));
    });
    it('ghi vướng mắc ở trạng thái Mới mà không đổi trạng thái hoặc Tổ của Công việc', async () => {
        const taskId = await createRunningTask('TC-29.1');
        const before = await db.selectFrom('task')
            .select('status')
            .where('id', '=', String(taskId))
            .executeTakeFirstOrThrow();
        const assignmentBefore = await db.selectFrom('crew_assignment')
            .select('crew_id as crewId')
            .where('task_id', '=', String(taskId))
            .where('revoked_at', 'is', null)
            .executeTakeFirstOrThrow();
        const result = await cmd(setup.leader, 'ISSUE_CREATE', {
            taskId,
            category: 'MATERIAL',
            content: 'Thiếu thép theo chủng loại đã yêu cầu',
            isBlocking: true,
        });
        expect(result.response.status).toBe(200);
        const issue = await db.selectFrom('issue')
            .select(['status', 'level', 'handler_id as handlerId'])
            .where('id', '=', String(result.body.id))
            .executeTakeFirstOrThrow();
        const after = await db.selectFrom('task')
            .select('status')
            .where('id', '=', String(taskId))
            .executeTakeFirstOrThrow();
        const assignmentAfter = await db.selectFrom('crew_assignment')
            .select('crew_id as crewId')
            .where('task_id', '=', String(taskId))
            .where('revoked_at', 'is', null)
            .executeTakeFirstOrThrow();
        expect(issue).toMatchObject({ status: 'NEW', level: 'COORDINATION', handlerId: String(setup.coordinator.accountId) });
        expect(after.status).toBe(before.status);
        expect(assignmentAfter.crewId).toBe(assignmentBefore.crewId);
        const list = await q(setup.coordinator, 'ISSUES', {
            projectId: setup.projectId,
            taskId,
            page: 1,
            pageSize: 20,
        });
        expect(list.response.status).toBe(200);
        expect(list.body.total).toBe(1);
        expect(list.body.items.map((item) => item.id)).toContain(result.body.id);
    });
    it('không tạo trùng khi đồng bộ lại cùng mã thiết bị', async () => {
        const taskId = await createRunningTask('TC-29.2');
        const clientUuid = '29000000-0000-4000-8000-000000000001';
        const input = {
            taskId,
            category: 'EQUIPMENT',
            level: 'CREW',
            content: 'Máy đầm đang bảo trì theo lịch',
            isBlocking: false,
            clientUuid,
            deviceTime: new Date().toISOString(),
        };
        const first = await cmd(setup.leader, 'ISSUE_CREATE', input);
        const retry = await cmd(setup.leader, 'ISSUE_CREATE', input);
        expect(first.response.status).toBe(200);
        expect(retry.body).toMatchObject({ ok: true, duplicate: true, id: first.body.id });
        const stored = await db.selectFrom('issue').select('id').where('client_uuid', '=', clientUuid).execute();
        expect(stored).toHaveLength(1);
        const crewIssue = await db.selectFrom('issue').select(['level', 'handler_id as handlerId']).where('id', '=', String(first.body.id)).executeTakeFirstOrThrow();
        expect(crewIssue).toMatchObject({ level: 'CREW', handlerId: String(setup.leader.accountId) });
    });
    it('giao vướng mắc cấp Dự án cho Quản lý dự án', async () => {
        const taskId = await createRunningTask('TC-29.3');
        const result = await cmd(setup.leader, 'ISSUE_CREATE', {
            taskId,
            category: 'DRAWING',
            level: 'PROJECT',
            content: 'Bản vẽ phát hành chưa thể hiện chi tiết liên kết',
            isBlocking: true,
        });
        expect(result.response.status).toBe(200);
        const issue = await db.selectFrom('issue').select(['level', 'handler_id as handlerId']).where('id', '=', String(result.body.id)).executeTakeFirstOrThrow();
        expect(issue).toMatchObject({ level: 'PROJECT', handlerId: String(setup.manager.accountId) });
    });
    it('chỉ Điều phối viên đánh dấu được vướng mắc gắn lần kiểm Không đạt', async () => {
        const taskId = await createRunningTask('TC-29.4');
        const report = await cmd(setup.leader, 'TASK_REPORT_DONE', {
            taskId,
            note: 'Báo Thi công xong để kiểm chứng liên kết lần kiểm TC-29',
            clientUuid: '29000000-0000-4000-8000-000000000004',
            deviceTime: new Date().toISOString(),
        });
        expect(report.response.status).toBe(200);
        const request = await db.selectFrom('inspection_request')
            .select(['id', 'inspection_point_id as pointId'])
            .where('task_id', '=', String(taskId))
            .executeTakeFirstOrThrow();
        const inspectionId = await recordFailInspection(taskId, Number(request.pointId), Number(request.id));
        const created = await cmd(setup.leader, 'ISSUE_CREATE', {
            taskId,
            category: 'DRAWING',
            level: 'COORDINATION',
            content: 'Bản vẽ chưa thể hiện rõ chi tiết gây lỗi tại lần kiểm',
            isBlocking: true,
            inspectionId,
        });
        expect(created.response.status).toBe(200);
        await expectError(cmd(setup.leader, 'ISSUE_MARK_EXTERNAL', { issueId: created.body.id, external: true }), 'FORBIDDEN');
        const marked = await cmd(setup.coordinator, 'ISSUE_MARK_EXTERNAL', { issueId: created.body.id, external: true });
        expect(marked.response.status).toBe(200);
        const externalIssue = await db.selectFrom('issue')
            .select(['external_cause as externalCause', 'external_cause_by as markedBy'])
            .where('id', '=', String(created.body.id)).executeTakeFirstOrThrow();
        expect(externalIssue).toMatchObject({ externalCause: true, markedBy: String(setup.coordinator.accountId) });
    });
});
async function prepare(suffix) {
    const projectId = 1;
    const manager = await login('0900000002');
    const coordinator = await login('0900000003');
    const qc = await login('0900000005');
    const leader = await login('0900000011', 'Vinacon2026', 'MOBILE');
    const area = await db.selectFrom('area').select('id')
        .where('project_id', '=', String(projectId)).where('code', '=', 'K1').executeTakeFirstOrThrow();
    const workType = await cmd(qc, 'WORK_TYPE_CREATE', {
        projectId,
        code: `TC29-${suffix}`,
        name: 'Loại công việc kiểm chứng Ghi vướng mắc',
    });
    expect(workType.response.status).toBe(200);
    const draft = await cmd(qc, 'CATALOG_DRAFT_CREATE', { workTypeId: workType.body.id });
    expect(draft.response.status).toBe(200);
    expect((await cmd(qc, 'CATALOG_DRAFT_SAVE', {
        versionId: draft.body.id,
        changeNote: 'Chuẩn bị dữ liệu có mục đích cho TC-29',
        checklistItems: [{ group: 'MATERIAL', content: 'Vật liệu đúng quy cách', isMandatory: true }],
        inspectionPoints: [{ name: 'Kiểm tra sau thi công', timing: 'AFTER', criteria: [{ content: 'Đúng kích thước' }] }],
    })).response.status).toBe(200);
    expect((await cmd(qc, 'CATALOG_SUBMIT', { versionId: draft.body.id })).response.status).toBe(200);
    expect((await cmd(manager, 'CATALOG_ISSUE', { versionId: draft.body.id })).response.status).toBe(200);
    const crew = await db.selectFrom('project_crew as projectCrew')
        .innerJoin('crew', 'crew.id', 'projectCrew.crew_id')
        .innerJoin('crew_member as member', (join) => join.onRef('member.crew_id', '=', 'crew.id')
        .on('member.role', '=', 'LEADER').on('member.valid_to', 'is', null))
        .select('crew.id as id')
        .where('projectCrew.project_id', '=', String(projectId))
        .where('projectCrew.left_on', 'is', null)
        .where('crew.status', '=', 'ACTIVE')
        .where('member.account_id', '=', String(leader.accountId))
        .executeTakeFirstOrThrow();
    return { projectId, areaId: Number(area.id), crewId: Number(crew.id), manager, coordinator, qc, leader, workTypeId: workType.body.id };
}
async function createRunningTask(name) {
    const created = await cmd(setup.coordinator, 'TASK_CREATE', {
        projectId: setup.projectId,
        areaId: setup.areaId,
        workTypeId: setup.workTypeId,
        name,
        plannedStartDate: '2026-11-02',
        dueDate: '2026-11-06',
        predecessorIds: [],
    });
    expect(created.response.status).toBe(200);
    const taskId = created.body.id;
    expect((await cmd(setup.coordinator, 'TASK_ASSIGN', { taskIds: [taskId], crewId: setup.crewId })).response.status).toBe(200);
    expect((await cmd(setup.leader, 'TASK_ACCEPT', { taskId })).response.status).toBe(200);
    const detail = await q(setup.leader, 'TASK', { taskId });
    expect((await cmd(setup.leader, 'CHECKLIST_SAVE', {
        taskId,
        items: detail.body.checklist.filter((item) => item.isMandatory).map((item) => ({ checklistItemId: item.itemId, result: 'PASS' })),
    })).response.status).toBe(200);
    expect((await cmd(setup.leader, 'TASK_START', { taskId })).response.status).toBe(200);
    return taskId;
}
async function recordFailInspection(taskId, pointId, requestId) {
    const criteria = await db.selectFrom('inspection_criterion').select('id')
        .where('point_id', '=', String(pointId)).orderBy('sort_order').execute();
    return withAction({ accountId: setup.qc.accountId, actingRole: 'QC' }, 'INSPECTION_RECORD', async (trx) => {
        const inspection = await trx.insertInto('inspection').values({
            request_id: String(requestId),
            task_id: String(taskId),
            inspection_point_id: String(pointId),
            crew_id: String(setup.crewId),
            inspector_id: String(setup.qc.accountId),
            recorded_at: new Date(),
            conclusion: 'FAIL',
        }).returning('id').executeTakeFirstOrThrow();
        await trx.insertInto('criterion_result').values(criteria.map((criterion, index) => ({
            inspection_id: inspection.id,
            criterion_id: criterion.id,
            result: index === 0 ? 'FAIL' : 'PASS',
            ...(index === 0 ? { defect_description: 'Sai lệch chi tiết tại vị trí kiểm' } : {}),
        }))).execute();
        await trx.insertInto('inspection_photo').values({
            inspection_id: inspection.id,
            file_key: `inspections/tc29/${inspection.id}.jpg`,
            file_sha256: 'b'.repeat(64),
            mime_type: 'image/jpeg',
            size_bytes: 16,
            taken_at: new Date(),
            taken_by: String(setup.qc.accountId),
        }).execute();
        return Number(inspection.id);
    });
}
