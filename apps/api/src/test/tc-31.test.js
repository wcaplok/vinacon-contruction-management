import { beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'kysely';
import { db } from '../db/kysely';
import { cmd, getError, login, q, useTestDatabase } from './helpers';
useTestDatabase();
let setup;
describe('TC-31: Cập nhật cách xử lý, đóng vướng mắc (FR-31)', () => {
    beforeAll(async () => {
        setup = await prepare(String(Date.now()));
    });
    it('ghi cách giải quyết, yêu cầu xem lại có lý do, chặn Hoàn tất và xác nhận đóng', async () => {
        const taskId = await createRunningTask('TC-31.1');
        const created = await cmd(setup.leader, 'ISSUE_CREATE', {
            taskId,
            category: 'MATERIAL',
            level: 'COORDINATION',
            content: 'Thiếu vật liệu theo lịch cấp phát',
            isBlocking: true,
        });
        expect(created.response.status).toBe(200);
        const handlerView = await q(setup.coordinator, 'ISSUE', { issueId: created.body.id });
        expect(handlerView.body.allowedActions).toContain('RESOLVE');
        expect(handlerView.body.allowedActions).not.toContain('CLOSE');
        const resolved = await cmd(setup.coordinator, 'ISSUE_RESOLVE', {
            issueId: created.body.id,
            resolution: 'Bổ sung vật liệu theo lịch cấp mới.',
        });
        expect(resolved.response.status).toBe(200);
        const resolvedRow = await db.selectFrom('issue')
            .select(['status', 'resolution', 'resolved_at as resolvedAt', 'closed_at as closedAt'])
            .where('id', '=', String(created.body.id))
            .executeTakeFirstOrThrow();
        expect(resolvedRow).toMatchObject({ status: 'RESOLVED', resolution: 'Bổ sung vật liệu theo lịch cấp mới.', closedAt: null });
        expect(resolvedRow.resolvedAt).toBeInstanceOf(Date);
        expect(await db.selectFrom('notification').select('id')
            .where('recipient_id', '=', String(setup.leader.accountId))
            .where('event_code', '=', 'ISSUE_RESOLVED')
            .where('object_id', '=', String(created.body.id))
            .execute()).toHaveLength(1);
        const reporterView = await q(setup.leader, 'ISSUE', { issueId: created.body.id });
        expect(reporterView.body.allowedActions).toEqual(expect.arrayContaining(['CLOSE', 'REJECT']));
        expect(reporterView.body.resolvedAt).not.toBeNull();
        const issueList = await q(setup.leader, 'ISSUES', {
            projectId: setup.projectId,
            page: 1,
            pageSize: 20,
            mine: 'REPORTED',
        });
        expect(issueList.body.items.find((item) => item.id === created.body.id)?.allowedActions).toEqual(expect.arrayContaining(['CLOSE', 'REJECT']));
        const handlerCannotClose = await cmd(setup.coordinator, 'ISSUE_CONFIRM_CLOSE', { issueId: created.body.id });
        expect(handlerCannotClose.response.status).toBe(403);
        const missingReason = await cmd(setup.leader, 'ISSUE_REJECT_RESOLUTION', { issueId: created.body.id, reason: '   ' });
        expect(missingReason.response.status).toBe(400);
        const reportDone = await cmd(setup.leader, 'TASK_REPORT_DONE', {
            taskId,
            clientUuid: '31000000-0000-4000-8000-000000000001',
            deviceTime: new Date().toISOString(),
        });
        expect(reportDone.response.status).toBe(200);
        const completionBlockers = await sql `
      SELECT kind, ref_id::text AS "refId"
      FROM complete_blockers(${String(taskId)}::bigint, ${String(setup.coordinator.accountId)}::bigint)
    `.execute(db);
        expect(completionBlockers.rows).toEqual(expect.arrayContaining([
            expect.objectContaining({ kind: 'OPEN_ISSUE', refId: String(created.body.id) }),
        ]));
        const projectClose = await cmd(setup.manager, 'PROJECT_CLOSE', {
            projectId: setup.projectId,
            reason: 'Thử kết thúc khi còn vướng mắc chưa đóng.',
        });
        expect(projectClose.response.status).toBe(422);
        expect(await getError(projectClose)).toMatchObject({
            code: 'BLOCKED',
            rule: 'FR-09',
            blockers: expect.arrayContaining([expect.objectContaining({ kind: 'OPEN_ISSUE', refId: created.body.id })]),
        });
        const rejected = await cmd(setup.leader, 'ISSUE_REJECT_RESOLUTION', {
            issueId: created.body.id,
            reason: 'Vật liệu bổ sung chưa đúng quy cách yêu cầu.',
        });
        expect(rejected.response.status).toBe(200);
        expect((await db.selectFrom('issue').select('status').where('id', '=', String(created.body.id)).executeTakeFirstOrThrow()).status).toBe('IN_PROGRESS');
        expect(await db.selectFrom('notification').select('id')
            .where('recipient_id', '=', String(setup.coordinator.accountId))
            .where('event_code', '=', 'ISSUE_REJECTED')
            .where('object_id', '=', String(created.body.id))
            .execute()).toHaveLength(1);
        expect((await cmd(setup.coordinator, 'ISSUE_RESOLVE', {
            issueId: created.body.id,
            resolution: 'Đổi lô vật liệu và kiểm tra lại quy cách.',
        })).response.status).toBe(200);
        expect((await cmd(setup.leader, 'ISSUE_CONFIRM_CLOSE', { issueId: created.body.id })).response.status).toBe(200);
        const closedRow = await db.selectFrom('issue')
            .select(['status', 'resolved_at as resolvedAt', 'closed_at as closedAt'])
            .where('id', '=', String(created.body.id))
            .executeTakeFirstOrThrow();
        expect(closedRow.status).toBe('CLOSED');
        expect(closedRow.resolvedAt).toBeInstanceOf(Date);
        expect(closedRow.closedAt).toBeInstanceOf(Date);
        expect(await db.selectFrom('notification').select('id')
            .where('recipient_id', '=', String(setup.leader.accountId))
            .where('event_code', '=', 'BLOCKING_ISSUE_CLOSED')
            .where('object_id', '=', String(taskId))
            .execute()).toHaveLength(1);
    });
    it('tự đóng khi người xử lý đồng thời là người ghi nhận', async () => {
        const taskId = await createRunningTask('TC-31.2');
        const created = await cmd(setup.coordinator, 'ISSUE_CREATE', {
            taskId,
            category: 'SITE',
            level: 'COORDINATION',
            content: 'Lối vận chuyển vật liệu cần được bố trí lại',
            isBlocking: true,
        });
        expect(created.response.status).toBe(200);
        const result = await cmd(setup.coordinator, 'ISSUE_RESOLVE', {
            issueId: created.body.id,
            resolution: 'Đã thống nhất và bố trí lại lối vận chuyển.',
        });
        expect(result.response.status).toBe(200);
        const issue = await db.selectFrom('issue')
            .select(['status', 'resolved_at as resolvedAt', 'closed_at as closedAt'])
            .where('id', '=', String(created.body.id))
            .executeTakeFirstOrThrow();
        expect(issue.status).toBe('CLOSED');
        expect(issue.resolvedAt).toBeInstanceOf(Date);
        expect(issue.closedAt).toBeInstanceOf(Date);
        expect(await db.selectFrom('notification').select('id')
            .where('recipient_id', '=', String(setup.leader.accountId))
            .where('event_code', '=', 'BLOCKING_ISSUE_CLOSED')
            .where('object_id', '=', String(taskId))
            .execute()).toHaveLength(1);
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
        code: `TC31-${suffix}`,
        name: 'Loại công việc kiểm chứng xử lý vướng mắc',
    });
    expect(workType.response.status).toBe(200);
    const draft = await cmd(qc, 'CATALOG_DRAFT_CREATE', { workTypeId: workType.body.id });
    expect(draft.response.status).toBe(200);
    expect((await cmd(qc, 'CATALOG_DRAFT_SAVE', {
        versionId: draft.body.id,
        changeNote: 'Chuẩn bị dữ liệu có mục đích cho TC-31',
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
    return { projectId, areaId: Number(area.id), crewId: Number(crew.id), manager, coordinator, leader, qc, workTypeId: workType.body.id };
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
