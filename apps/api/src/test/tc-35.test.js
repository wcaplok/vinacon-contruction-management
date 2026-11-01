import { ISSUE_CATEGORIES } from '@vinacon/shared';
import { sql } from 'kysely';
import { randomUUID } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import { db } from '../db/kysely';
import { withAction } from '../db/withAction';
import { cmd, expectError, login, q, useTestDatabase } from './helpers';
useTestDatabase();
let setup;
describe('TC-35: Tạm dừng, tiếp tục Công việc (FR-35)', () => {
    beforeAll(async () => {
        setup = await prepare(Date.now().toString().slice(-8));
    });
    it('bắt buộc lý do, chặn cập nhật khi dừng, vẫn ghi vướng mắc và cộng ngày dừng khi tiếp tục', async () => {
        const taskId = await createRunningTask('TC-35.1');
        await expectError(cmd(setup.coordinator, 'TASK_SUSPEND', { taskId, reason: '   ' }), 'VALIDATION');
        const reason = 'Mưa lớn ngập hố móng';
        expect((await cmd(setup.coordinator, 'TASK_SUSPEND', { taskId, reason })).response.status).toBe(200);
        const suspended = await q(setup.coordinator, 'TASK', { taskId });
        expect(suspended.body.status).toBe('SUSPENDED');
        expect(suspended.body.suspendReason).toBe(reason);
        expect(suspended.body.allowedActions.map((action) => action.action)).toContain('RESUME');
        const report = await cmd(setup.leader, 'TASK_REPORT_DONE', {
            taskId,
            note: 'Không được áp dụng khi Công việc đang dừng',
            clientUuid: randomUUID(),
            deviceTime: new Date().toISOString(),
        });
        expect(report.response.status).toBe(200);
        expect(report.body.applied).toBe('NOT_APPLIED');
        const progress = await cmd(setup.leader, 'PROGRESS_UPDATE', {
            taskId,
            step: 'P25',
            quantityToday: 1,
            logContent: 'Cập nhật ngoại tuyến trong lúc dừng',
            clientUuid: randomUUID(),
            deviceTime: new Date().toISOString(),
        });
        expect(progress.response.status).toBe(200);
        expect(progress.body.applied).toBe('NOT_APPLIED');
        const issue = await cmd(setup.leader, 'ISSUE_CREATE', {
            taskId,
            category: ISSUE_CATEGORIES[0],
            content: 'Ghi nhận vướng mắc trong thời gian tạm dừng',
            isBlocking: false,
            clientUuid: randomUUID(),
            deviceTime: new Date().toISOString(),
        });
        expect(issue.response.status).toBe(200);
        expect(await db.selectFrom('issue').select('id').where('task_id', '=', String(taskId)).execute()).toHaveLength(1);
        await withAction({ accountId: setup.coordinator.accountId, actingRole: 'COORDINATOR' }, 'SUSPEND', async (trx) => {
            await trx.insertInto('task_status_history').values({
                task_id: String(taskId),
                rule_no: 15,
                action: 'SUSPEND',
                from_status: 'IN_PROGRESS',
                to_status: 'SUSPENDED',
                changed_by: String(setup.coordinator.accountId),
                changed_at: sql `now() - interval '3 days'`,
                reason,
            }).execute();
        });
        expect((await cmd(setup.coordinator, 'TASK_RESUME', { taskId })).response.status).toBe(200);
        const task = await db.selectFrom('task')
            .select(['status', 'due_date as dueDate', 'effective_due_date as effectiveDueDate', 'suspended_days as suspendedDays'])
            .where('id', '=', String(taskId))
            .executeTakeFirstOrThrow();
        if (task.dueDate === null || task.effectiveDueDate === null) {
            throw new Error('Công việc kiểm chứng phải có hạn gốc và hạn hiệu lực.');
        }
        expect(task.status).toBe('IN_PROGRESS');
        expect(Number(task.suspendedDays)).toBe(3);
        expect(dateKey(task.effectiveDueDate)).toBe(addDays(dateKey(task.dueDate), 3));
        const notifications = await db.selectFrom('notification')
            .select(['event_code as eventCode', 'recipient_id as recipientId', 'content', 'needs_push as needsPush'])
            .where('object_id', '=', String(taskId))
            .where('event_code', 'in', ['TASK_SUSPENDED', 'TASK_RESUMED'])
            .execute();
        const suspendedNotice = notifications.find((row) => row.eventCode === 'TASK_SUSPENDED' && Number(row.recipientId) === setup.leaderAccountId);
        const resumedNotice = notifications.find((row) => row.eventCode === 'TASK_RESUMED' && Number(row.recipientId) === setup.leaderAccountId);
        expect(suspendedNotice).toMatchObject({ needsPush: true });
        expect(suspendedNotice?.content).toContain(reason);
        expect(resumedNotice).toMatchObject({ needsPush: true });
        expect(resumedNotice?.content).toContain(fmtDate(dateKey(task.effectiveDueDate)));
    });
    it('đưa yêu cầu kiểm WAITING ra khỏi hàng chờ khi dừng, rồi trả lại cùng thông báo cho QC khi tiếp tục', async () => {
        const taskId = await createRunningTask('TC-35.2');
        expect((await cmd(setup.leader, 'TASK_REPORT_DONE', reportInput(taskId))).response.status).toBe(200);
        const request = await db.selectFrom('inspection_request')
            .select('id')
            .where('task_id', '=', String(taskId))
            .where('status', '=', 'WAITING')
            .executeTakeFirstOrThrow();
        expect((await cmd(setup.coordinator, 'TASK_SUSPEND', { taskId, reason: 'Chờ QC và mặt bằng' })).response.status).toBe(200);
        const onHold = await db.selectFrom('inspection_request').select('status').where('id', '=', request.id).executeTakeFirstOrThrow();
        expect(onHold.status).toBe('ON_HOLD');
        expect(await db.selectFrom('inspection_request').select('id').where('task_id', '=', String(taskId)).where('status', '=', 'WAITING').execute()).toHaveLength(0);
        await expectNotification('TASK_SUSPENDED', taskId, setup.leaderAccountId);
        await expectNotification('TASK_SUSPENDED', taskId, setup.qc.accountId);
        expect((await cmd(setup.coordinator, 'TASK_RESUME', { taskId })).response.status).toBe(200);
        const waiting = await db.selectFrom('inspection_request').select('status').where('id', '=', request.id).executeTakeFirstOrThrow();
        expect(waiting.status).toBe('WAITING');
        await expectNotification('TASK_RESUMED', taskId, setup.leaderAccountId);
        await expectNotification('TASK_RESUMED', taskId, setup.qc.accountId);
    });
    it('áp dụng kết quả kiểm HELD khi tiếp tục để Công việc Đạt', async () => {
        const taskId = await createRunningTask('TC-35.3');
        expect((await cmd(setup.leader, 'TASK_REPORT_DONE', reportInput(taskId))).response.status).toBe(200);
        const request = await db.selectFrom('inspection_request')
            .innerJoin('inspection_point as point', 'point.id', 'inspection_request.inspection_point_id')
            .select(['inspection_request.id as requestId', 'inspection_request.inspection_point_id as pointId'])
            .where('inspection_request.task_id', '=', String(taskId))
            .where('inspection_request.status', '=', 'WAITING')
            .executeTakeFirstOrThrow();
        expect((await cmd(setup.coordinator, 'TASK_SUSPEND', { taskId, reason: 'Mặt bằng chưa sẵn sàng' })).response.status).toBe(200);
        const inspectionId = await recordHeldPass(taskId, Number(request.requestId), Number(request.pointId));
        const held = await db.selectFrom('inspection').select('apply_status as applyStatus').where('id', '=', String(inspectionId)).executeTakeFirstOrThrow();
        expect(held.applyStatus).toBe('HELD');
        const suspendedTask = await q(setup.coordinator, 'TASK', { taskId });
        expect(suspendedTask.body.points.flatMap((point) => point.inspections).find((inspection) => inspection.id === inspectionId)?.applyStatus).toBe('HELD');
        expect((await cmd(setup.coordinator, 'TASK_RESUME', { taskId })).response.status).toBe(200);
        const task = await db.selectFrom('task').select('status').where('id', '=', String(taskId)).executeTakeFirstOrThrow();
        expect(task.status).toBe('PASSED');
        const resumedTask = await q(setup.coordinator, 'TASK', { taskId });
        expect(resumedTask.body.points.flatMap((point) => point.inspections).find((inspection) => inspection.id === inspectionId)?.applyStatus).toBe('APPLIED');
        const applied = await db.selectFrom('task_status_history')
            .select(['action', 'inspection_id as inspectionId'])
            .where('task_id', '=', String(taskId))
            .where('inspection_id', '=', String(inspectionId))
            .executeTakeFirstOrThrow();
        expect(applied).toMatchObject({ action: 'INSPECT_PASS', inspectionId: String(inspectionId) });
        await expectNotification('TASK_PASSED', taskId, setup.leaderAccountId);
    });
});
async function prepare(suffix) {
    const projectId = 1;
    const manager = await login('0900000002');
    const coordinator = await login('0900000003');
    const qc = await login('0900000005');
    const leader = await login('0900000011', 'Vinacon2026', 'MOBILE');
    const area = await db.selectFrom('area')
        .select('id')
        .where('project_id', '=', String(projectId))
        .where('code', '=', 'K1')
        .executeTakeFirstOrThrow();
    const members = await q(manager, 'PROJECT_MEMBERS', { projectId });
    const coordinatorMember = members.body.find((member) => member.accountId === coordinator.accountId && member.role === 'COORDINATOR');
    expect(coordinatorMember).toBeDefined();
    expect((await cmd(manager, 'MEMBER_SET_AREAS', { memberId: coordinatorMember.memberId, areaIds: [Number(area.id)] })).response.status).toBe(200);
    const workType = await cmd(qc, 'WORK_TYPE_CREATE', {
        projectId,
        code: `TC35-${suffix}`,
        name: 'Loại công việc kiểm chứng Tạm dừng',
    });
    expect(workType.response.status).toBe(200);
    const draft = await cmd(qc, 'CATALOG_DRAFT_CREATE', { workTypeId: workType.body.id });
    expect(draft.response.status).toBe(200);
    expect((await cmd(qc, 'CATALOG_DRAFT_SAVE', {
        versionId: draft.body.id,
        changeNote: 'Chuẩn bị dữ liệu nghiệp vụ cho TC-35',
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
        .innerJoin('crew_member as crewMember', (join) => join
        .onRef('crewMember.crew_id', '=', 'crew.id')
        .on('crewMember.role', '=', 'LEADER')
        .on('crewMember.valid_to', 'is', null))
        .select(['crew.id as id', 'crewMember.account_id as leaderAccountId'])
        .where('projectCrew.project_id', '=', String(projectId))
        .where('projectCrew.left_on', 'is', null)
        .where('crew.status', '=', 'ACTIVE')
        .where('crewMember.account_id', '=', String(leader.accountId))
        .executeTakeFirstOrThrow();
    return {
        projectId,
        areaId: Number(area.id),
        crewId: Number(crew.id),
        leaderAccountId: Number(crew.leaderAccountId),
        manager,
        coordinator,
        qc,
        leader,
        workTypeId: workType.body.id,
    };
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
function reportInput(taskId) {
    return { taskId, note: 'Đã thi công xong để kiểm chứng TC-35', clientUuid: randomUUID(), deviceTime: new Date().toISOString() };
}
async function recordHeldPass(taskId, requestId, pointId) {
    const criteria = await db.selectFrom('inspection_criterion')
        .select('id')
        .where('point_id', '=', String(pointId))
        .orderBy('sort_order')
        .execute();
    return withAction({ accountId: setup.qc.accountId, actingRole: 'QC' }, 'INSPECTION_RECORD', async (trx) => {
        const inspection = await trx.insertInto('inspection').values({
            request_id: String(requestId),
            task_id: String(taskId),
            inspection_point_id: String(pointId),
            crew_id: String(setup.crewId),
            inspector_id: String(setup.qc.accountId),
            recorded_at: new Date(),
            conclusion: 'PASS',
            apply_status: 'HELD',
        }).returning('id').executeTakeFirstOrThrow();
        if (criteria.length > 0) {
            await trx.insertInto('criterion_result').values(criteria.map((criterion) => ({
                inspection_id: inspection.id,
                criterion_id: criterion.id,
                result: 'PASS',
            }))).execute();
        }
        return Number(inspection.id);
    });
}
async function expectNotification(eventCode, taskId, recipientId) {
    const notice = await db.selectFrom('notification')
        .select(['content', 'needs_push as needsPush'])
        .where('event_code', '=', eventCode)
        .where('object_id', '=', String(taskId))
        .where('recipient_id', '=', String(recipientId))
        .executeTakeFirst();
    expect(notice).toBeDefined();
    expect(notice?.needsPush).toBe(true);
}
function dateKey(value) {
    return value instanceof Date
        ? new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(value)
        : value.slice(0, 10);
}
function addDays(date, days) {
    const value = new Date(`${date}T00:00:00+07:00`);
    value.setDate(value.getDate() + days);
    return dateKey(value);
}
function fmtDate(date) {
    const [year, month, day] = date.split('-');
    return `${day}/${month}/${year}`;
}
