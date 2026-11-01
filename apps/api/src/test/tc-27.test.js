import { COMMANDS } from '@vinacon/shared';
import { beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'kysely';
import { db } from '../db/kysely';
import { withAction } from '../db/withAction';
import { cmd, expectError, login, q, useTestDatabase } from './helpers';
useTestDatabase();
let setup;
describe('TC-27: Ghi nhật ký (FR-27)', () => {
    beforeAll(async () => {
        setup = await prepare(String(Date.now()));
    });
    it('Tổ trưởng ghi nhật ký riêng; lưu người ghi, thời điểm và ngày Việt Nam mặc định', async () => {
        const taskId = await createRunningTask('TC-27.1');
        const saved = await cmd(setup.leader, 'DAILY_LOG_CREATE', {
            taskId,
            content: 'Mưa nghỉ 30 phút',
            workerCount: 6,
        });
        expect(saved.response.status).toBe(200);
        const [row, today] = await Promise.all([
            db.selectFrom('daily_log')
                .select(['id', 'task_id as taskId', 'log_date as logDate', 'content', 'worker_count as workerCount', 'recorded_by as recordedBy', 'recorded_at as recordedAt', 'received_at as receivedAt'])
                .where('id', '=', String(saved.body.id))
                .executeTakeFirstOrThrow(),
            sql `SELECT vn_today()::date AS date`.execute(db),
        ]);
        const todayRow = today.rows[0];
        if (!todayRow)
            throw new Error('Không lấy được ngày hiện tại theo giờ Việt Nam');
        expect(Number(row.taskId)).toBe(taskId);
        expect(row.logDate).toEqual(todayRow.date);
        expect(row.content).toBe('Mưa nghỉ 30 phút');
        expect(row.workerCount).toBe(6);
        expect(Number(row.recordedBy)).toBe(setup.leader.accountId);
        expect(row.recordedAt).toBeInstanceOf(Date);
        expect(row.receivedAt).toBeInstanceOf(Date);
        const detail = await q(setup.coordinator, 'TASK', { taskId });
        expect(detail.response.status).toBe(200);
        expect(detail.body.dailyLogs).toContainEqual(expect.objectContaining({
            id: saved.body.id,
            content: 'Mưa nghỉ 30 phút',
            workerCount: 6,
            correctsLogId: null,
        }));
        const leaderDetail = await q(setup.leader, 'TASK', { taskId });
        expect(leaderDetail.body.allowedActions.map((action) => action.action)).toContain('WRITE_LOG');
        const crewTasks = await q(setup.leader, 'MY_CREW_TASKS', { projectId: setup.projectId });
        expect(crewTasks.body.find((item) => item.id === taskId)?.actions?.map((action) => action.action)).toContain('WRITE_LOG');
    });
    it('Điều phối viên ghi được trên Web và Mobile; nhật ký theo ngày, khu vực có dòng mới nhất', async () => {
        const taskId = await createRunningTask('TC-27.2');
        const webLog = await cmd(setup.coordinator, 'DAILY_LOG_CREATE', {
            taskId,
            content: 'Điều phối viên ghi nhật ký Web',
        });
        const mobileLog = await cmd(setup.coordinatorMobile, 'DAILY_LOG_CREATE', {
            taskId,
            content: 'Điều phối viên ghi nhật ký Mobile',
        });
        expect(webLog.response.status).toBe(200);
        expect(mobileLog.response.status).toBe(200);
        const inserted = await db.selectFrom('daily_log')
            .select('log_date as logDate')
            .where('id', '=', String(mobileLog.body.id))
            .executeTakeFirstOrThrow();
        const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(inserted.logDate);
        const logs = await q(setup.coordinator, 'DAILY_LOGS', {
            projectId: setup.projectId,
            date,
            areaId: setup.areaId,
        });
        expect(logs.response.status).toBe(200);
        expect(logs.body.map((log) => log.id)).toEqual(expect.arrayContaining([webLog.body.id, mobileLog.body.id]));
        expect(logs.body[0]?.id).toBe(mobileLog.body.id);
        expect(logs.body[0]).toMatchObject({
            taskCode: expect.any(String),
            logDate: date,
            content: 'Điều phối viên ghi nhật ký Mobile',
            recordedByName: expect.any(String),
            correctsLogId: null,
        });
    });
    it('ghi đính chính bằng dòng mới, từ chối đính chính chéo Công việc và chặn sửa/xóa nhật ký', async () => {
        const taskId = await createRunningTask('TC-27.3');
        const otherTaskId = await createRunningTask('TC-27.3-KHAC');
        const original = await cmd(setup.leader, 'DAILY_LOG_CREATE', {
            taskId,
            content: 'Ghi nhầm số tầng',
        });
        expect(original.response.status).toBe(200);
        const correction = await cmd(setup.leader, 'DAILY_LOG_CREATE', {
            taskId,
            content: 'Đính chính: thi công tại tầng 2',
            correctsLogId: original.body.id,
        });
        expect(correction.response.status).toBe(200);
        const correctionRow = await db.selectFrom('daily_log')
            .select('corrects_log_id as correctsLogId')
            .where('id', '=', String(correction.body.id))
            .executeTakeFirstOrThrow();
        expect(Number(correctionRow.correctsLogId)).toBe(original.body.id);
        await expectError(cmd(setup.leader, 'DAILY_LOG_CREATE', {
            taskId: otherTaskId,
            content: 'Không được dẫn chiếu nhật ký Công việc khác',
            correctsLogId: original.body.id,
        }), 'RULE', 'FR-27');
        await expect(withAction({ accountId: setup.leader.accountId, actingRole: 'CREW_LEADER' }, 'DAILY_LOG', async (trx) => {
            await trx.updateTable('daily_log').set({ content: 'Sửa trực tiếp' }).where('id', '=', String(original.body.id)).execute();
        })).rejects.toThrow();
        await expect(withAction({ accountId: setup.leader.accountId, actingRole: 'CREW_LEADER' }, 'DAILY_LOG', async (trx) => {
            await trx.deleteFrom('daily_log').where('id', '=', String(original.body.id)).execute();
        })).rejects.toThrow();
        const logs = await q(setup.coordinator, 'TASK', { taskId });
        expect(logs.body.dailyLogs.map((log) => log.id)).toEqual(expect.arrayContaining([original.body.id, correction.body.id]));
        expect(logs.body.dailyLogs.find((log) => log.id === correction.body.id)?.correctsLogId).toBe(original.body.id);
    });
    it('không ghi nhật ký cho Công việc Đã hủy hoặc Hoàn tất; nhật ký đi kèm tiến độ chỉ hiện khi được áp dụng', async () => {
        const cancelledTaskId = await createRunningTask('TC-27.4-HUY');
        await withAction({ accountId: setup.manager.accountId, actingRole: 'PROJECT_MANAGER' }, 'CANCEL', async (trx) => {
            await trx.updateTable('task').set({ status: 'CANCELLED' }).where('id', '=', String(cancelledTaskId)).execute();
        }, { reason: 'Chuẩn bị trạng thái đóng để kiểm chứng TC-27' });
        await expectError(cmd(setup.leader, 'DAILY_LOG_CREATE', {
            taskId: cancelledTaskId,
            content: 'Không thể ghi sau khi hủy',
        }), 'RULE', 'FR-27');
        const completedTaskId = await createRunningTask('TC-27.4-HOAN-TAT');
        await withAction({ accountId: setup.leader.accountId, actingRole: 'CREW_LEADER' }, 'REPORT_DONE', async (trx) => {
            await trx.updateTable('task').set({ status: 'CONSTRUCTION_DONE' }).where('id', '=', String(completedTaskId)).execute();
        });
        const completedTask = await db.selectFrom('task').select('catalog_version_id as versionId').where('id', '=', String(completedTaskId)).executeTakeFirstOrThrow();
        const afterPoint = await db.selectFrom('inspection_point').select('id').where('version_id', '=', String(completedTask.versionId)).where('timing', '=', 'AFTER').executeTakeFirstOrThrow();
        const requestId = await createInspectionRequest(setup.leader, completedTaskId, Number(completedTask.versionId), Number(afterPoint.id), 'AFTER');
        await recordPassInspection(setup.qc, completedTaskId, Number(afterPoint.id), setup.crewId, requestId);
        await withAction({ accountId: setup.qc.accountId, actingRole: 'QC' }, 'INSPECT_PASS', async (trx) => {
            await trx.updateTable('task').set({ status: 'PASSED' }).where('id', '=', String(completedTaskId)).execute();
        });
        await withAction({ accountId: setup.leader.accountId, actingRole: 'CREW_LEADER' }, 'SUBMIT_REPORT', async (trx) => {
            await trx.insertInto('crew_report').values({
                task_id: String(completedTaskId),
                submission_no: 1,
                summary: 'Báo cáo có mục đích để kiểm chứng chặn nhật ký sau Hoàn tất',
                submitted_by: String(setup.leader.accountId),
            }).execute();
            await trx.updateTable('task').set({ status: 'CREW_REPORTED' }).where('id', '=', String(completedTaskId)).execute();
        });
        await withAction({ accountId: setup.manager.accountId, actingRole: 'PROJECT_MANAGER' }, 'CONFIRM_COMPLETE', async (trx) => {
            await trx.updateTable('task').set({ status: 'COMPLETED' }).where('id', '=', String(completedTaskId)).execute();
        });
        await expectError(cmd(setup.leader, 'DAILY_LOG_CREATE', {
            taskId: completedTaskId,
            content: 'Không thể ghi sau khi Hoàn tất',
        }), 'RULE', 'FR-27');
        const runningTaskId = await createRunningTask('TC-27.4-TIEN-DO');
        const progress = await cmd(setup.leader, 'PROGRESS_UPDATE', {
            taskId: runningTaskId,
            step: 'P50',
            logContent: 'Lắp dựng cốt thép dầm trục 1-3',
            workerCount: 8,
            clientUuid: '27000000-0000-4000-8000-000000000001',
            deviceTime: '2026-11-02T16:30:00+07:00',
        });
        expect(progress.response.status).toBe(200);
        const linked = await db.selectFrom('daily_log')
            .innerJoin('progress_update', 'progress_update.id', 'daily_log.progress_update_id')
            .select(['daily_log.id as id', 'daily_log.content as content', 'daily_log.worker_count as workerCount'])
            .where('daily_log.task_id', '=', String(runningTaskId))
            .executeTakeFirstOrThrow();
        const taskDetail = await q(setup.coordinator, 'TASK', { taskId: runningTaskId });
        expect(taskDetail.body.dailyLogs).toContainEqual(expect.objectContaining({
            id: Number(linked.id),
            content: 'Lắp dựng cốt thép dầm trục 1-3',
            workerCount: 8,
            correctsLogId: null,
        }));
        const dayLogs = await q(setup.coordinator, 'DAILY_LOGS', {
            projectId: setup.projectId,
            date: '2026-11-02',
            areaId: setup.areaId,
        });
        expect(dayLogs.body).toContainEqual(expect.objectContaining({ id: Number(linked.id), content: linked.content }));
        const taskCode = await db.selectFrom('task').select('code').where('id', '=', String(runningTaskId)).executeTakeFirstOrThrow();
        await withAction({ accountId: setup.manager.accountId, actingRole: 'PROJECT_MANAGER' }, 'SUSPEND', async (trx) => {
            await trx.updateTable('task').set({ status: 'SUSPENDED' }).where('id', '=', String(runningTaskId)).execute();
        }, { reason: 'Tạm dừng để kiểm chứng lọc nhật ký chưa áp dụng TC-27' });
        const notApplied = await cmd(setup.leader, 'PROGRESS_UPDATE', {
            taskId: runningTaskId,
            step: 'P75',
            logContent: 'Chờ đồng bộ nhưng Công việc đã tạm dừng',
            workerCount: 8,
            clientUuid: '27000000-0000-4000-8000-000000000003',
            deviceTime: '2026-11-02T17:30:00+07:00',
        });
        expect(notApplied.body).toMatchObject({ ok: true, applied: 'NOT_APPLIED' });
        const appliedForTask = await q(setup.coordinator, 'DAILY_LOGS', {
            projectId: setup.projectId,
            date: '2026-11-02',
            areaId: setup.areaId,
        });
        expect(appliedForTask.body.filter((log) => log.taskCode === taskCode.code).map((log) => log.content))
            .toEqual(['Lắp dựng cốt thép dầm trục 1-3']);
    });
    it('không khai báo chức năng ảnh trên lệnh ghi nhật ký hoặc cập nhật tiến độ cho Tổ trưởng', () => {
        const dailyLogInput = COMMANDS.DAILY_LOG_CREATE.input.safeParse({ taskId: 1, content: 'Nhật ký', photo: 'khong-duoc-luu' });
        const progressInput = COMMANDS.PROGRESS_UPDATE.input.safeParse({
            taskId: 1,
            step: 'P25',
            clientUuid: '27000000-0000-4000-8000-000000000002',
            deviceTime: '2026-11-02T16:30:00+07:00',
            logContent: 'Nhật ký',
            photo: 'khong-duoc-luu',
        });
        expect(dailyLogInput.success).toBe(true);
        expect(progressInput.success).toBe(true);
        if (dailyLogInput.success)
            expect(dailyLogInput.data).not.toHaveProperty('photo');
        if (progressInput.success)
            expect(progressInput.data).not.toHaveProperty('photo');
        expect(COMMANDS.PHOTO_UPLOAD.actors).not.toContainEqual(expect.objectContaining({ role: 'CREW_LEADER' }));
    });
});
async function prepare(suffix) {
    const projectId = 1;
    const manager = await login('0900000002');
    const coordinator = await login('0900000003');
    const coordinatorMobile = await login('0900000003', 'Vinacon2026', 'MOBILE');
    const qc = await login('0900000005');
    const leader = await login('0900000011', 'Vinacon2026', 'MOBILE');
    const area = await db.selectFrom('area').select('id').where('project_id', '=', String(projectId)).where('code', '=', 'K1').executeTakeFirstOrThrow();
    const workType = await cmd(qc, 'WORK_TYPE_CREATE', { projectId, code: `TC27-${suffix}`, name: 'Loại công việc kiểm chứng nhật ký' });
    expect(workType.response.status).toBe(200);
    const draft = await cmd(qc, 'CATALOG_DRAFT_CREATE', { workTypeId: workType.body.id });
    expect(draft.response.status).toBe(200);
    expect((await cmd(qc, 'CATALOG_DRAFT_SAVE', {
        versionId: draft.body.id,
        changeNote: 'Chuẩn bị dữ liệu có mục đích cho TC-27',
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
    return { projectId, areaId: Number(area.id), crewId: Number(crew.id), manager, coordinator, coordinatorMobile, qc, leader, workTypeId: workType.body.id };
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
    expect(detail.response.status).toBe(200);
    expect((await cmd(setup.leader, 'CHECKLIST_SAVE', {
        taskId,
        items: detail.body.checklist.filter((item) => item.isMandatory).map((item) => ({ checklistItemId: item.itemId, result: 'PASS' })),
    })).response.status).toBe(200);
    expect((await cmd(setup.leader, 'TASK_START', { taskId })).response.status).toBe(200);
    return taskId;
}
async function createInspectionRequest(actor, taskId, versionId, pointId, requestType) {
    return withAction({ accountId: actor.accountId, actingRole: 'CREW_LEADER' }, 'INSPECTION_REQUEST', async (trx) => {
        const row = await trx.insertInto('inspection_request').values({
            task_id: String(taskId),
            inspection_point_id: String(pointId),
            version_id: String(versionId),
            request_type: requestType,
            created_by: String(actor.accountId),
        }).returning('id').executeTakeFirstOrThrow();
        return Number(row.id);
    });
}
async function recordPassInspection(qc, taskId, pointId, crewId, requestId) {
    const criteria = await db.selectFrom('inspection_criterion')
        .select('id')
        .where('point_id', '=', String(pointId))
        .orderBy('sort_order')
        .execute();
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
        if (criteria.length) {
            await trx.insertInto('criterion_result').values(criteria.map((criterion) => ({
                inspection_id: inspection.id,
                criterion_id: criterion.id,
                result: 'PASS',
            }))).execute();
        }
    });
}
