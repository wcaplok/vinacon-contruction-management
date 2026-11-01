import { beforeAll, describe, expect, it } from 'vitest';
import { db } from '../db/kysely';
import { cmd, login, q, useTestDatabase, type Session } from './helpers';

useTestDatabase();

interface Created {
  ok: true;
  id: number;
}

interface Setup {
  projectId: number;
  areaId: number;
  crewId: number;
  manager: Session;
  coordinator: Session;
  leader: Session;
  workTypeId: number;
}

let setup: Setup;

describe('TC-30: Nhận xử lý và chuyển cấp vướng mắc (FR-30)', () => {
  beforeAll(async () => {
    setup = await prepare(String(Date.now()));
  });

  it('nhận vướng mắc, chuyển người xử lý theo cấp mới và giữ nguyên trạng thái Công việc', async () => {
    const taskId = await createRunningTask('TC-30.1');
    const taskBefore = await db.selectFrom('task').select('status').where('id', '=', String(taskId)).executeTakeFirstOrThrow();
    const created = await cmd<Created>(setup.leader, 'ISSUE_CREATE', {
      taskId,
      category: 'MATERIAL',
      level: 'COORDINATION',
      content: 'Thiếu vật liệu theo lịch cấp phát',
      isBlocking: true,
    });
    expect(created.response.status).toBe(200);

    const pendingDetail = await q<{ allowedActions: string[]; history: Array<{ action: string }> }>(setup.coordinator, 'ISSUE', { issueId: created.body.id });
    expect(pendingDetail.response.status).toBe(200);
    expect(pendingDetail.body.allowedActions).toEqual(expect.arrayContaining(['ACCEPT', 'ESCALATE']));
    expect(pendingDetail.body.history.map((item) => item.action)).toContain('ISSUE_CREATE');

    const accepted = await cmd(setup.coordinator, 'ISSUE_ACCEPT', { issueId: created.body.id });
    expect(accepted.response.status).toBe(200);
    const acceptedIssue = await db.selectFrom('issue')
      .select(['status', 'level', 'accepted_at as acceptedAt'])
      .where('id', '=', String(created.body.id))
      .executeTakeFirstOrThrow();
    expect(acceptedIssue.status).toBe('IN_PROGRESS');
    expect(acceptedIssue.acceptedAt).toBeInstanceOf(Date);

    const reporterNotice = await db.selectFrom('notification')
      .select('id')
      .where('recipient_id', '=', String(setup.leader.accountId))
      .where('event_code', '=', 'ISSUE_ACCEPTED')
      .where('object_id', '=', String(created.body.id))
      .execute();
    expect(reporterNotice).toHaveLength(1);

    const escalated = await cmd(setup.coordinator, 'ISSUE_ESCALATE', {
      issueId: created.body.id,
      level: 'PROJECT',
      reason: 'Vật liệu chưa có lịch cấp, cần Quản lý dự án điều phối.',
    });
    expect(escalated.response.status).toBe(200);
    const updatedIssue = await db.selectFrom('issue')
      .select(['status', 'level', 'handler_id as handlerId', 'escalation_count as escalationCount'])
      .where('id', '=', String(created.body.id))
      .executeTakeFirstOrThrow();
    expect(updatedIssue).toMatchObject({
      status: 'IN_PROGRESS',
      level: 'PROJECT',
      handlerId: String(setup.manager.accountId),
      escalationCount: 1,
    });
    const taskAfter = await db.selectFrom('task').select('status').where('id', '=', String(taskId)).executeTakeFirstOrThrow();
    expect(taskAfter.status).toBe(taskBefore.status);

    const detail = await q<{ allowedActions: string[]; history: Array<{ action: string; reason: string | null; fromLevel: string | null; toLevel: string | null }> }>(setup.coordinator, 'ISSUE', { issueId: created.body.id });
    expect(detail.response.status).toBe(200);
    expect(detail.body.history.map((item) => item.action)).toEqual(expect.arrayContaining(['ISSUE_CREATE', 'ISSUE_ACCEPT', 'ISSUE_ESCALATE']));
    expect(detail.body.history[0]).toMatchObject({
      action: 'ISSUE_ESCALATE',
      reason: 'Vật liệu chưa có lịch cấp, cần Quản lý dự án điều phối.',
      fromLevel: 'COORDINATION',
      toLevel: 'PROJECT',
    });
    expect(detail.body.allowedActions).not.toContain('ESCALATE');

    const newHandlerNotice = await db.selectFrom('notification')
      .select('id')
      .where('recipient_id', '=', String(setup.manager.accountId))
      .where('event_code', '=', 'ISSUE_ESCALATED')
      .where('object_id', '=', String(created.body.id))
      .execute();
    expect(newHandlerNotice).toHaveLength(1);
  });
});

async function prepare(suffix: string): Promise<Setup> {
  const projectId = 1;
  const manager = await login('0900000002');
  const coordinator = await login('0900000003');
  const qc = await login('0900000005');
  const leader = await login('0900000011', 'Vinacon2026', 'MOBILE');
  const area = await db.selectFrom('area').select('id')
    .where('project_id', '=', String(projectId)).where('code', '=', 'K1').executeTakeFirstOrThrow();
  const workType = await cmd<Created>(qc, 'WORK_TYPE_CREATE', {
    projectId,
    code: `TC30-${suffix}`,
    name: 'Loại công việc kiểm chứng xử lý vướng mắc',
  });
  expect(workType.response.status).toBe(200);
  const draft = await cmd<Created>(qc, 'CATALOG_DRAFT_CREATE', { workTypeId: workType.body.id });
  expect(draft.response.status).toBe(200);
  expect((await cmd(qc, 'CATALOG_DRAFT_SAVE', {
    versionId: draft.body.id,
    changeNote: 'Chuẩn bị dữ liệu có mục đích cho TC-30',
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
  return { projectId, areaId: Number(area.id), crewId: Number(crew.id), manager, coordinator, leader, workTypeId: workType.body.id };
}

async function createRunningTask(name: string): Promise<number> {
  const created = await cmd<Created>(setup.coordinator, 'TASK_CREATE', {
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
  const detail = await q<{ checklist: Array<{ itemId: number; isMandatory: boolean }> }>(setup.leader, 'TASK', { taskId });
  expect((await cmd(setup.leader, 'CHECKLIST_SAVE', {
    taskId,
    items: detail.body.checklist.filter((item) => item.isMandatory).map((item) => ({ checklistItemId: item.itemId, result: 'PASS' })),
  })).response.status).toBe(200);
  expect((await cmd(setup.leader, 'TASK_START', { taskId })).response.status).toBe(200);
  return taskId;
}
