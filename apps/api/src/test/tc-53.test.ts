import { randomUUID } from 'node:crypto';
import type { TaskDetailDto } from '@vinacon/shared';
import { beforeAll, describe, expect, it } from 'vitest';
import { db } from '../db/kysely';
import { cmd, login, q, useTestDatabase, type Session } from './helpers';

useTestDatabase();

interface Created {
  ok: true;
  id: number;
}

interface OfflineResult {
  ok: true;
  id: number;
  applied?: 'APPLIED' | 'HELD' | 'NOT_APPLIED';
  notAppliedReason?: string;
}

interface Setup {
  projectId: number;
  areaId: number;
  crewId: number;
  workTypeId: number;
  afterPointId: number;
  afterCriterionId: number;
  manager: Session;
  coordinator: Session;
  qc: Session;
  qcMobile: Session;
  leader: Session;
}

let setup: Setup;

describe('TC-53: Ghi nhận khi tạm mất kết nối và gửi lại (FR-53)', () => {
  beforeAll(async () => {
    setup = await prepare(Date.now().toString().slice(-8));
  });

  it('nhận Báo Thi công xong ghi trước khi thu hồi Tổ và trả Không áp dụng được', async () => {
    const taskId = await createRunningTask('TC-53 báo ngoại tuyến sau thu hồi');
      const input = reportInput(taskId, randomUUID());
    const revoked = await cmd(setup.coordinator, 'TASK_REVOKE', {
      taskId,
      reason: 'Thu hồi để kiểm chứng đồng bộ TC-53',
    });
    expect(revoked.response.status).toBe(200);

    const reported = await cmd<OfflineResult>(setup.leader, 'TASK_REPORT_DONE', input);

    expect(reported.response.status, JSON.stringify(reported.body)).toBe(200);
    expect(reported.body).toMatchObject({
      ok: true,
      applied: 'NOT_APPLIED',
      notAppliedReason: 'Công việc đã được thu hồi khỏi Tổ',
    });
    expect((await db.selectFrom('task').select('status').where('id', '=', String(taskId)).executeTakeFirstOrThrow()).status)
      .toBe('UNASSIGNED');
    expect(await db.selectFrom('task_status_history').select('id').where('client_uuid', '=', input.clientUuid).execute())
      .toHaveLength(0);
    expect(await db.selectFrom('notification').select('id')
      .where('event_code', '=', 'SYNC_NOT_APPLIED').where('object_id', '=', String(taskId)).execute()).not.toHaveLength(0);

  });

  it('lưu vướng mắc đã ghi trước khi Hủy Công việc nhưng không áp dụng', async () => {
    const taskId = await createRunningTask('TC-53 vướng mắc trước khi hủy');
    const clientUuid = randomUUID();
    const input = {
      taskId,
      category: 'MATERIAL',
      level: 'CREW',
      content: 'Thiếu vật liệu ghi ngoại tuyến trước khi Hủy Công việc',
      isBlocking: true,
      clientUuid,
      deviceTime: new Date(Date.now() - 2_000).toISOString(),
    };
    const cancelled = await cmd(setup.manager, 'TASK_CANCEL', {
      taskId,
      reason: 'Hủy để kiểm chứng đồng bộ TC-53',
    });
    expect(cancelled.response.status).toBe(200);

    const created = await cmd<OfflineResult>(setup.leader, 'ISSUE_CREATE', input);

    expect(created.response.status, JSON.stringify(created.body)).toBe(200);
    expect(created.body).toMatchObject({
      ok: true,
      applied: 'NOT_APPLIED',
      notAppliedReason: 'Công việc đã bị hủy',
    });
    expect(await db.selectFrom('issue').select('id').where('client_uuid', '=', clientUuid).execute())
      .toHaveLength(1);
    expect(await db.selectFrom('notification').select('id')
      .where('event_code', '=', 'SYNC_NOT_APPLIED').where('object_id', '=', String(taskId)).execute()).not.toHaveLength(0);
    const duplicate = await cmd<OfflineResult>(setup.leader, 'ISSUE_CREATE', input);
    expect(duplicate.body).toMatchObject({ ok: true, duplicate: true, id: created.body.id });
  });

  it('áp dụng khi Tiếp tục lần kiểm ghi trước lúc Tạm dừng nhưng nhận được trong lúc Tạm dừng', async () => {
    const taskId = await createRunningTask('TC-53 lần kiểm HELD đến muộn');
    const done = await cmd<OfflineResult>(setup.leader, 'TASK_REPORT_DONE', reportInput(taskId, randomUUID()));
    expect(done.response.status, JSON.stringify(done.body)).toBe(200);
    const request = await db.selectFrom('inspection_request')
      .select('id')
      .where('task_id', '=', String(taskId))
      .where('inspection_point_id', '=', String(setup.afterPointId))
      .where('request_type', '=', 'AFTER')
      .executeTakeFirstOrThrow();

    const deviceTime = new Date(Date.now() + 1_000).toISOString();
    await delay(1_100);
    const suspended = await cmd(setup.coordinator, 'TASK_SUSPEND', {
      taskId,
      reason: 'Tạm dừng để kiểm chứng lần kiểm ngoại tuyến TC-53',
    });
    expect(suspended.response.status).toBe(200);

    const clientUuid = randomUUID();
    const recorded = await cmd<OfflineResult>(setup.qcMobile, 'INSPECTION_RECORD', {
      requestId: Number(request.id),
      conclusion: 'PASS',
      criteria: [{ criterionId: setup.afterCriterionId, result: 'PASS' }],
      photos: [],
      clientUuid,
      deviceTime,
    });
    expect(recorded.response.status, JSON.stringify(recorded.body)).toBe(200);
    expect(recorded.body).toMatchObject({ ok: true, applied: 'HELD' });

    const timestamps = await db.selectFrom('inspection as inspection')
      .innerJoin('task_status_history as history', (join) => join
        .onRef('history.task_id', '=', 'inspection.task_id')
        .on('history.to_status', '=', 'SUSPENDED'))
      .select(['inspection.recorded_at as recordedAt', 'inspection.received_at as receivedAt', 'history.changed_at as suspendedAt'])
      .where('inspection.client_uuid', '=', clientUuid)
      .executeTakeFirstOrThrow();
    expect(timestamps.recordedAt.getTime()).toBeLessThan(timestamps.suspendedAt.getTime());
    expect(timestamps.receivedAt.getTime()).toBeGreaterThan(timestamps.suspendedAt.getTime());

    const resumed = await cmd(setup.coordinator, 'TASK_RESUME', { taskId });
    expect(resumed.response.status, JSON.stringify(resumed.body)).toBe(200);
    expect((await db.selectFrom('task').select('status').where('id', '=', String(taskId)).executeTakeFirstOrThrow()).status)
      .toBe('PASSED');
  });

  it('lưu vướng mắc ngoại tuyến của QC sau khi kết thúc vai trò, ở cấp Điều phối', async () => {
    const taskId = await createRunningTask('TC-53 vướng mắc QC mất vai trò');
    const deviceTime = new Date().toISOString();
    const member = await db.selectFrom('project_member').select('id')
      .where('project_id', '=', String(setup.projectId))
      .where('account_id', '=', String(setup.qc.accountId))
      .where('role', '=', 'QC')
      .where('valid_to', 'is', null)
      .executeTakeFirstOrThrow();
    const ended = await cmd(setup.manager, 'MEMBER_END', { memberId: Number(member.id) });
    expect(ended.response.status).toBe(200);

    const clientUuid = randomUUID();
    const created = await cmd<OfflineResult>(setup.qcMobile, 'ISSUE_CREATE', {
      taskId,
      category: 'MATERIAL',
      level: 'CREW',
      content: 'Thiếu vật liệu ghi ngoại tuyến trước khi kết thúc vai trò QC',
      isBlocking: true,
      clientUuid,
      deviceTime,
    });

    expect(created.response.status, JSON.stringify(created.body)).toBe(200);
    expect(created.body).toMatchObject({ ok: true, applied: 'APPLIED' });
    const issue = await db.selectFrom('issue')
      .select(['level', 'reporter_id as reporterId', 'handler_id as handlerId', 'client_uuid as clientUuid'])
      .where('client_uuid', '=', clientUuid)
      .executeTakeFirstOrThrow();
    expect(issue).toMatchObject({
      level: 'COORDINATION',
      reporterId: String(setup.qc.accountId),
      handlerId: String(setup.coordinator.accountId),
      clientUuid,
    });
  });
});

function reportInput(taskId: number, clientUuid: string, deviceTime = new Date().toISOString()) {
  return { taskId, note: 'Báo Thi công xong ngoại tuyến TC-53', clientUuid, deviceTime };
}

async function prepare(suffix: string): Promise<Setup> {
  const projectId = 1;
  const [manager, coordinator, qc, qcMobile, leader] = await Promise.all([
    login('0900000002'),
    login('0900000003'),
    login('0900000005'),
    login('0900000005', 'Vinacon2026', 'MOBILE'),
    login('0900000011', 'Vinacon2026', 'MOBILE'),
  ]);
  const area = await db.selectFrom('area').select('id')
    .where('project_id', '=', String(projectId)).where('code', '=', 'K1').executeTakeFirstOrThrow();
  const crew = await db.selectFrom('project_crew as projectCrew')
    .innerJoin('crew', 'crew.id', 'projectCrew.crew_id')
    .innerJoin('crew_member as member', (join) => join.onRef('member.crew_id', '=', 'crew.id')
      .on('member.role', '=', 'LEADER').on('member.valid_to', 'is', null))
    .select('crew.id as id')
    .where('projectCrew.project_id', '=', String(projectId)).where('projectCrew.left_on', 'is', null)
    .where('crew.status', '=', 'ACTIVE').where('member.account_id', '=', String(leader.accountId))
    .executeTakeFirstOrThrow();
  const workType = await cmd<Created>(qc, 'WORK_TYPE_CREATE', {
    projectId,
    code: `TC53-${suffix}`,
    name: 'Loại Công việc phục vụ kiểm chứng FR-53',
  });
  expect(workType.response.status).toBe(200);
  const draft = await cmd<Created>(qc, 'CATALOG_DRAFT_CREATE', { workTypeId: workType.body.id });
  expect(draft.response.status).toBe(200);
  expect((await cmd(qc, 'CATALOG_DRAFT_SAVE', {
    versionId: draft.body.id,
    changeNote: 'Chuẩn bị dữ liệu có mục đích cho TC-53',
    checklistItems: [
      { group: 'SITE', content: 'Mặt bằng đã bàn giao TC-53', isMandatory: true },
      { group: 'MATERIAL', content: 'Vật liệu đúng quy cách TC-53', isMandatory: true },
      { group: 'LABOR', content: 'Tổ đã bố trí nhân lực TC-53', isMandatory: true },
      { group: 'DOCUMENT', content: 'Có hồ sơ thi công tại chỗ TC-53', isMandatory: true },
    ],
    inspectionPoints: [{
      name: 'Kiểm tra sau thi công TC-53',
      timing: 'AFTER',
      criteria: [{ content: 'Đúng kích thước TC-53', methodTolerance: 'Đo tại hiện trường' }],
    }],
  })).response.status).toBe(200);
  expect((await cmd(qc, 'CATALOG_SUBMIT', { versionId: draft.body.id })).response.status).toBe(200);
  expect((await cmd(manager, 'CATALOG_ISSUE', { versionId: draft.body.id })).response.status).toBe(200);
  const point = await db.selectFrom('inspection_point').select('id')
    .where('version_id', '=', String(draft.body.id)).where('timing', '=', 'AFTER').executeTakeFirstOrThrow();
  const criterion = await db.selectFrom('inspection_criterion').select('id')
    .where('point_id', '=', String(point.id)).executeTakeFirstOrThrow();

  return {
    projectId,
    areaId: Number(area.id),
    crewId: Number(crew.id),
    workTypeId: workType.body.id,
    afterPointId: Number(point.id),
    afterCriterionId: Number(criterion.id),
    manager,
    coordinator,
    qc,
    qcMobile,
    leader,
  };
}

async function createRunningTask(name: string): Promise<number> {
  const created = await cmd<Created>(setup.coordinator, 'TASK_CREATE', {
    projectId: setup.projectId,
    areaId: setup.areaId,
    workTypeId: setup.workTypeId,
    name: `${name} ${Date.now()}`,
    plannedStartDate: '2026-11-02',
    dueDate: '2026-11-06',
    predecessorIds: [],
  });
  expect(created.response.status, JSON.stringify(created.body)).toBe(200);
  const taskId = created.body.id;
  expect((await cmd(setup.coordinator, 'TASK_ASSIGN', { taskIds: [taskId], crewId: setup.crewId })).response.status).toBe(200);
  expect((await cmd(setup.leader, 'TASK_ACCEPT', { taskId })).response.status).toBe(200);
  const detail = await q<TaskDetailDto>(setup.leader, 'TASK', { taskId });
  expect(detail.response.status).toBe(200);
  expect((await cmd(setup.leader, 'CHECKLIST_SAVE', {
    taskId,
    items: detail.body.checklist.filter((item) => item.isMandatory)
      .map((item) => ({ checklistItemId: item.itemId, result: 'PASS' })),
  })).response.status).toBe(200);
  expect((await cmd(setup.leader, 'TASK_START', { taskId })).response.status).toBe(200);
  return taskId;
}

function delay(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}
