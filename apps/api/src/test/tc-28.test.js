import { COMMANDS } from '@vinacon/shared';
import { beforeAll, describe, expect, it } from 'vitest';
import { db } from '../db/kysely';
import { withAction } from '../db/withAction';
import { cmd, expectError, login, q, useTestDatabase } from './helpers';
useTestDatabase();
let setup;
describe('TC-28: Báo Thi công xong (FR-28)', () => {
    beforeAll(async () => {
        setup = await prepare(String(Date.now()));
    });
    it('chuyển trạng thái, tạo yêu cầu kiểm sau thi công, báo QC và chống gửi trùng', async () => {
        const taskId = await createRunningTask('TC-28.1');
        const clientUuid = '28000000-0000-4000-8000-000000000001';
        const input = {
            taskId,
            note: 'Đã hoàn thành phạm vi được giao',
            clientUuid,
            deviceTime: new Date().toISOString(),
        };
        const reported = await cmd(setup.leader, 'TASK_REPORT_DONE', input);
        expect(reported.response.status).toBe(200);
        const history = await db.selectFrom('task_status_history')
            .select(['action', 'from_status as fromStatus', 'to_status as toStatus', 'reason', 'client_uuid as clientUuid'])
            .where('client_uuid', '=', clientUuid)
            .executeTakeFirstOrThrow();
        expect(history).toMatchObject({
            action: 'REPORT_DONE',
            fromStatus: 'IN_PROGRESS',
            toStatus: 'CONSTRUCTION_DONE',
            reason: input.note,
            clientUuid,
        });
        const requests = await db.selectFrom('inspection_request')
            .innerJoin('inspection_point', 'inspection_point.id', 'inspection_request.inspection_point_id')
            .select(['inspection_request.id as id', 'inspection_request.status as status', 'inspection_request.request_type as type'])
            .where('inspection_request.task_id', '=', String(taskId))
            .where('inspection_point.timing', '=', 'AFTER')
            .execute();
        expect(requests).toHaveLength(1);
        expect(requests[0]).toMatchObject({ type: 'AFTER', status: 'WAITING' });
        const task = await q(setup.leader, 'TASK', { taskId });
        expect(task.body.status).toBe('CONSTRUCTION_DONE');
        expect(task.body.cardNote).toBe('Chờ QC kiểm');
        expect(task.body.allowedActions.map((action) => action.action)).toContain('WITHDRAW_DONE');
        expect(task.body.points.some((point) => point.waitingRequest?.type === 'AFTER')).toBe(true);
        const crewTasks = await q(setup.leader, 'MY_CREW_TASKS', { projectId: setup.projectId });
        expect(crewTasks.body.find((item) => item.id === taskId)?.actions?.map((action) => action.action)).toContain('WITHDRAW_DONE');
        const notificationRows = await db.selectFrom('notification')
            .select(['recipient_id as recipientId', 'needs_push as needsPush'])
            .where('event_code', '=', 'INSPECTION_REQUESTED')
            .where('object_id', '=', String(requests[0].id))
            .execute();
        expect(notificationRows.some((row) => Number(row.recipientId) === setup.qc.accountId && row.needsPush)).toBe(true);
        expect(notificationRows.some((row) => Number(row.recipientId) === setup.coordinator.accountId)).toBe(true);
        const duplicate = await cmd(setup.leader, 'TASK_REPORT_DONE', input);
        expect(duplicate.body).toMatchObject({ ok: true, duplicate: true });
        const requestCount = await db.selectFrom('inspection_request').select('id')
            .where('task_id', '=', String(taskId)).execute();
        expect(requestCount).toHaveLength(1);
    });
    it('rút lại sau khi Tạm dừng rồi Tiếp tục, đưa yêu cầu kiểm khỏi hàng chờ và báo QC', async () => {
        const taskId = await createRunningTask('TC-28.2');
        expect((await cmd(setup.leader, 'TASK_REPORT_DONE', reportInput(taskId, '28000000-0000-4000-8000-000000000002'))).response.status).toBe(200);
        await withAction({ accountId: setup.manager.accountId, actingRole: 'PROJECT_MANAGER' }, 'SUSPEND', async (trx) => {
            await trx.updateTable('task').set({ status: 'SUSPENDED' }).where('id', '=', String(taskId)).execute();
        }, { reason: 'Tạm dừng có mục đích để kiểm chứng TC-28 (2)' });
        await withAction({ accountId: setup.coordinator.accountId, actingRole: 'COORDINATOR' }, 'RESUME', async (trx) => {
            await trx.updateTable('task').set({ status: 'CONSTRUCTION_DONE' }).where('id', '=', String(taskId)).execute();
        });
        const withdrawn = await cmd(setup.leader, 'TASK_WITHDRAW_DONE', { taskId });
        expect(withdrawn.response.status).toBe(200);
        const task = await db.selectFrom('task').select('status').where('id', '=', String(taskId)).executeTakeFirstOrThrow();
        expect(task.status).toBe('IN_PROGRESS');
        const request = await db.selectFrom('inspection_request')
            .select(['status', 'withdraw_reason as withdrawReason', 'closed_at as closedAt'])
            .where('task_id', '=', String(taskId))
            .executeTakeFirstOrThrow();
        expect(request).toMatchObject({
            status: 'WITHDRAWN',
            withdrawReason: 'Tổ trưởng rút lại Thi công xong',
        });
        expect(request.closedAt).toBeInstanceOf(Date);
        const notifications = await db.selectFrom('notification')
            .select(['recipient_id as recipientId', 'needs_push as needsPush'])
            .where('event_code', '=', 'CONSTRUCTION_DONE_WITHDRAWN')
            .where('object_id', '=', String(taskId))
            .execute();
        expect(notifications.some((row) => Number(row.recipientId) === setup.qc.accountId && row.needsPush)).toBe(true);
        expect(notifications.some((row) => Number(row.recipientId) === setup.coordinator.accountId)).toBe(true);
    });
    it('ẩn và từ chối Rút lại sau khi QC đã ghi lần kiểm', async () => {
        const taskId = await createRunningTask('TC-28.3');
        expect((await cmd(setup.leader, 'TASK_REPORT_DONE', reportInput(taskId, '28000000-0000-4000-8000-000000000003'))).response.status).toBe(200);
        const request = await db.selectFrom('inspection_request')
            .select(['id', 'inspection_point_id as pointId'])
            .where('task_id', '=', String(taskId))
            .executeTakeFirstOrThrow();
        await recordPassInspection(setup.qc, taskId, Number(request.pointId), setup.crewId, Number(request.id));
        const detail = await q(setup.leader, 'TASK', { taskId });
        expect(detail.body.allowedActions.map((action) => action.action)).not.toContain('WITHDRAW_DONE');
        const crewTasks = await q(setup.leader, 'MY_CREW_TASKS', { projectId: setup.projectId });
        expect(crewTasks.body.find((item) => item.id === taskId)?.actions?.map((action) => action.action)).not.toContain('WITHDRAW_DONE');
        await expectError(cmd(setup.leader, 'TASK_WITHDRAW_DONE', { taskId }), 'RULE', 'FR-28');
    });
    it('không cho Tổ trưởng rút lại Công việc về Thi công xong do Quản lý dự án mở lại', async () => {
        const taskId = await createRunningTask('TC-28.4');
        expect((await cmd(setup.leader, 'TASK_REPORT_DONE', reportInput(taskId, '28000000-0000-4000-8000-000000000004'))).response.status).toBe(200);
        const request = await db.selectFrom('inspection_request')
            .select(['id', 'inspection_point_id as pointId'])
            .where('task_id', '=', String(taskId))
            .executeTakeFirstOrThrow();
        await recordPassInspection(setup.qc, taskId, Number(request.pointId), setup.crewId, Number(request.id));
        await withAction({ accountId: setup.qc.accountId, actingRole: 'QC' }, 'INSPECT_PASS', async (trx) => {
            await trx.updateTable('task').set({ status: 'PASSED' }).where('id', '=', String(taskId)).execute();
        });
        await withAction({ accountId: setup.leader.accountId, actingRole: 'CREW_LEADER' }, 'SUBMIT_REPORT', async (trx) => {
            await trx.insertInto('crew_report').values({
                task_id: String(taskId),
                submission_no: 1,
                summary: 'Báo cáo có mục đích để kiểm chứng nhánh REOPEN của TC-28',
                submitted_by: String(setup.leader.accountId),
            }).execute();
            await trx.updateTable('task').set({ status: 'CREW_REPORTED' }).where('id', '=', String(taskId)).execute();
        });
        await withAction({ accountId: setup.manager.accountId, actingRole: 'PROJECT_MANAGER' }, 'CONFIRM_COMPLETE', async (trx) => {
            await trx.updateTable('task').set({ status: 'COMPLETED' }).where('id', '=', String(taskId)).execute();
        });
        await withAction({ accountId: setup.manager.accountId, actingRole: 'PROJECT_MANAGER' }, 'REOPEN', async (trx) => {
            await trx.updateTable('task').set({ status: 'CONSTRUCTION_DONE' }).where('id', '=', String(taskId)).execute();
        }, { reason: 'Mở lại có mục đích để kiểm chứng quyền rút báo của TC-28' });
        const detail = await q(setup.leader, 'TASK', { taskId });
        expect(detail.body.allowedActions.map((action) => action.action)).not.toContain('WITHDRAW_DONE');
        await expectError(cmd(setup.leader, 'TASK_WITHDRAW_DONE', { taskId }), 'RULE', 'FR-28');
    });
    it('lưu bản báo ngoại tuyến nhưng không áp dụng khi Công việc đã Tạm dừng; RL-09 chặn bỏ qua bước kiểm', async () => {
        const taskId = await createRunningTask('TC-28.5');
        await withAction({ accountId: setup.manager.accountId, actingRole: 'PROJECT_MANAGER' }, 'SUSPEND', async (trx) => {
            await trx.updateTable('task').set({ status: 'SUSPENDED' }).where('id', '=', String(taskId)).execute();
        }, { reason: 'Tạm dừng có mục đích để kiểm chứng đồng bộ TC-28' });
        const notApplied = await cmd(setup.leader, 'TASK_REPORT_DONE', reportInput(taskId, '28000000-0000-4000-8000-000000000005'));
        expect(notApplied.body).toMatchObject({ ok: true, applied: 'NOT_APPLIED' });
        const current = await db.selectFrom('task').select('status').where('id', '=', String(taskId)).executeTakeFirstOrThrow();
        expect(current.status).toBe('SUSPENDED');
        const history = await db.selectFrom('task_status_history').select('id')
            .where('task_id', '=', String(taskId)).where('action', '=', 'REPORT_DONE').execute();
        expect(history).toHaveLength(0);
        const syncNotice = await db.selectFrom('notification').select('id')
            .where('event_code', '=', 'SYNC_NOT_APPLIED').where('object_id', '=', String(taskId)).executeTakeFirst();
        expect(syncNotice).toBeDefined();
        const anotherTaskId = await createRunningTask('TC-28.5-RL09');
        await expect(withAction({ accountId: setup.qc.accountId, actingRole: 'QC' }, 'INSPECT_PASS', async (trx) => {
            await trx.updateTable('task').set({ status: 'PASSED' }).where('id', '=', String(anotherTaskId)).execute();
        })).rejects.toThrow();
        await expect(withAction({ accountId: setup.manager.accountId, actingRole: 'PROJECT_MANAGER' }, 'CONFIRM_COMPLETE', async (trx) => {
            await trx.updateTable('task').set({ status: 'COMPLETED' }).where('id', '=', String(anotherTaskId)).execute();
        })).rejects.toThrow();
    });
    it('giới hạn ghi chú trong hợp đồng và chỉ cho phép Tổ trưởng Mobile', async () => {
        expect(COMMANDS.TASK_REPORT_DONE.input.safeParse({
            taskId: 1,
            note: 'x'.repeat(256),
            clientUuid: '28000000-0000-4000-8000-000000000006',
            deviceTime: new Date().toISOString(),
        }).success).toBe(false);
        const webLeader = { ...setup.leader, channel: 'WEB' };
        const taskId = await createRunningTask('TC-28.6');
        await expectError(cmd(webLeader, 'TASK_REPORT_DONE', reportInput(taskId, '28000000-0000-4000-8000-000000000007')), 'WRONG_CHANNEL');
    });
});
function reportInput(taskId, clientUuid) {
    return { taskId, note: 'Ghi chú kiểm chứng TC-28', clientUuid, deviceTime: new Date().toISOString() };
}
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
        code: `TC28-${suffix}`,
        name: 'Loại công việc kiểm chứng Báo Thi công xong',
    });
    expect(workType.response.status).toBe(200);
    const draft = await cmd(qc, 'CATALOG_DRAFT_CREATE', { workTypeId: workType.body.id });
    expect(draft.response.status).toBe(200);
    expect((await cmd(qc, 'CATALOG_DRAFT_SAVE', {
        versionId: draft.body.id,
        changeNote: 'Chuẩn bị dữ liệu có mục đích cho TC-28',
        checklistItems: [
            { group: 'SITE', content: 'Mặt bằng đã bàn giao', isMandatory: true },
            { group: 'MATERIAL', content: 'Vật liệu đúng quy cách', isMandatory: true },
            { group: 'LABOR', content: 'Tổ đã bố trí nhân lực', isMandatory: true },
            { group: 'DOCUMENT', content: 'Có bản vẽ thi công tại chỗ', isMandatory: true },
        ],
        inspectionPoints: [{ name: 'Kiểm tra sau thi công', timing: 'AFTER', criteria: [{ content: 'Đúng kích thước', methodTolerance: '±5 mm' }] }],
    })).response.status).toBe(200);
    expect((await cmd(qc, 'CATALOG_SUBMIT', { versionId: draft.body.id })).response.status).toBe(200);
    expect((await cmd(manager, 'CATALOG_ISSUE', { versionId: draft.body.id })).response.status).toBe(200);
    const crew = await db.selectFrom('project_crew as projectCrew')
        .innerJoin('crew', 'crew.id', 'projectCrew.crew_id')
        .innerJoin('crew_member as crewMember', (join) => join.onRef('crewMember.crew_id', '=', 'crew.id')
        .on('crewMember.role', '=', 'LEADER').on('crewMember.valid_to', 'is', null))
        .select('crew.id as id')
        .where('projectCrew.project_id', '=', String(projectId)).where('projectCrew.left_on', 'is', null)
        .where('crew.status', '=', 'ACTIVE').where('crewMember.account_id', '=', String(leader.accountId))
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
        plannedQuantity: 4.2,
        unit: 'tấn',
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
async function recordPassInspection(qc, taskId, pointId, crewId, requestId) {
    const criteria = await db.selectFrom('inspection_criterion').select('id')
        .where('point_id', '=', String(pointId)).orderBy('sort_order').execute();
    await withAction({ accountId: qc.accountId, actingRole: 'QC' }, 'INSPECTION_RECORD', async (trx) => {
        const inspection = await trx.insertInto('inspection').values({
            request_id: String(requestId),
            task_id: String(taskId),
            inspection_point_id: String(pointId),
            crew_id: String(crewId),
            inspector_id: String(qc.accountId),
            recorded_at: new Date(),
            conclusion: 'PASS',
        }).returning('id').executeTakeFirstOrThrow();
        if (criteria.length > 0) {
            await trx.insertInto('criterion_result').values(criteria.map((criterion) => ({
                inspection_id: inspection.id,
                criterion_id: criterion.id,
                result: 'PASS',
            }))).execute();
        }
    });
}
