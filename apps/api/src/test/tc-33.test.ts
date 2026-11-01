import { beforeAll, describe, expect, it } from 'vitest';
import { db } from '../db/kysely';
import { withAction } from '../db/withAction';
import { markDue } from '../jobs/reminders';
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
  qc: Session;
  workTypeId: number;
}

interface TrackingPage {
  items: Array<{
    id: number;
    status: string;
    dueDate: string;
    effectiveDueDate: string;
    suspendedDays: number;
    warnings: {
      dueSoon: boolean;
      overdue: boolean;
      blockingIssue: { content: string; daysOpen: number } | null;
      attention: string[];
    };
  }>;
  total: number;
}

let setup: Setup;

describe('TC-33: Theo dõi tiến độ, cảnh báo sắp và quá hạn (FR-33)', () => {
  beforeAll(async () => {
    setup = await prepare(String(Date.now()));
  });

  it('tính cảnh báo theo hạn hiệu lực và chỉ quá hạn trước khi Tổ báo Thi công xong', async () => {
    const today = vietnamToday();
    const overdueTaskId = await createAssignedTask('TC-33 quá hạn', addDays(today, -1));
    const dueSoonTaskId = await createAssignedTask('TC-33 sắp đến hạn', addDays(today, 1));

    const overduePage = await tracking({ warning: 'OVERDUE', q: 'TC-33 quá hạn' });
    expect(overduePage.items).toEqual([
      expect.objectContaining({ id: overdueTaskId, warnings: expect.objectContaining({ overdue: true, dueSoon: false }) }),
    ]);
    const dueSoonPage = await tracking({ warning: 'DUE_SOON', q: 'TC-33 sắp đến hạn' });
    expect(dueSoonPage.items).toEqual([
      expect.objectContaining({ id: dueSoonTaskId, warnings: expect.objectContaining({ dueSoon: true, overdue: false }) }),
    ]);

    const completedByCrewTaskId = await createRunningTask('TC-33 đã báo Thi công xong', addDays(today, -4));
    const report = await cmd(setup.leader, 'TASK_REPORT_DONE', {
      taskId: completedByCrewTaskId,
      note: 'Đã thi công xong theo kịch bản TC-33',
      clientUuid: '33000000-0000-4000-8000-000000000001',
      deviceTime: new Date().toISOString(),
    });
    expect(report.response.status).toBe(200);
    const completedTask = await q<TrackingPage['items'][number]>(setup.manager, 'TASK', { taskId: completedByCrewTaskId });
    expect(completedTask.body).toMatchObject({
      status: 'CONSTRUCTION_DONE',
      warnings: { overdue: false, dueSoon: false },
    });

    const pausedTaskId = await createRunningTask('TC-33 đã tạm dừng 3 ngày', addDays(today, -1));
    // Fixture này đại diện Công việc đã tiếp tục sau 3 ngày dừng; trigger RESUME được kiểm ở TC-35.
    await withAction({ accountId: null, actingRole: 'SYSTEM' }, 'TC33_FIXTURE_SUSPENDED_DAYS', async (trx) => {
      await trx.updateTable('task')
        .set({ suspended_days: 3 })
        .where('id', '=', String(pausedTaskId))
        .execute();
    });
    const resumedTask = await q<TrackingPage['items'][number]>(setup.manager, 'TASK', { taskId: pausedTaskId });
    expect(resumedTask.body).toMatchObject({
      dueDate: addDays(today, -1),
      effectiveDueDate: addDays(today, 2),
      suspendedDays: 3,
      warnings: { overdue: false, dueSoon: true },
    });
  });

  it('hiển thị Cần chú ý khi yêu cầu QC kiểm quá ngưỡng và lọc đúng Công việc', async () => {
    const taskId = await createRunningTask('TC-33 chờ QC kiểm', addDays(vietnamToday(), -1));
    const report = await cmd<Created>(setup.leader, 'TASK_REPORT_DONE', {
      taskId,
      note: 'Đã thi công xong, chờ QC kiểm theo TC-33',
      clientUuid: '33000000-0000-4000-8000-000000000002',
      deviceTime: new Date().toISOString(),
    });
    expect(report.response.status).toBe(200);

    const request = await db.selectFrom('inspection_request')
      .select('id')
      .where('task_id', '=', String(taskId))
      .where('status', '=', 'WAITING')
      .executeTakeFirstOrThrow();
    await withAction({ accountId: null, actingRole: 'SYSTEM' }, 'TC33_FIXTURE_TIME', async (trx) => {
      await trx.updateTable('inspection_request')
        .set({ queued_at: new Date(Date.now() - 2 * 60 * 60_000) })
        .where('id', '=', String(request.id))
        .execute();
    });

    const attention = await tracking({ warning: 'ATTENTION', q: 'TC-33 chờ QC kiểm' });
    expect(attention.items).toEqual([
      expect.objectContaining({
        id: taskId,
        status: 'CONSTRUCTION_DONE',
        warnings: expect.objectContaining({ attention: ['INSPECTION_WAIT_OVERDUE'], overdue: false }),
      }),
    ]);
  });

  it('gửi thông báo sắp đến hạn và quá hạn cho Điều phối viên, Tổ trưởng, tối đa một lần mỗi ngày', async () => {
    const today = vietnamToday();
    const overdueTaskId = await createAssignedTask('TC-33 báo quá hạn', addDays(today, -1));
    const dueSoonTaskId = await createAssignedTask('TC-33 báo sắp đến hạn', addDays(today, 1));
    const now = new Date();

    await markDue(now);
    const first = await dueNotifications([overdueTaskId, dueSoonTaskId]);
    expect(first.filter((item) => item.taskId === overdueTaskId && item.eventCode === 'TASK_OVERDUE'))
      .toEqual(expect.arrayContaining([
        expect.objectContaining({ recipientId: setup.coordinator.accountId, needsPush: true }),
        expect.objectContaining({ recipientId: setup.leader.accountId, needsPush: true }),
      ]));
    expect(first.filter((item) => item.taskId === dueSoonTaskId && item.eventCode === 'TASK_DUE_SOON'))
      .toEqual(expect.arrayContaining([
        expect.objectContaining({ recipientId: setup.coordinator.accountId, needsPush: true }),
        expect.objectContaining({ recipientId: setup.leader.accountId, needsPush: true }),
      ]));

    await markDue(new Date(now.getTime() + 60_000));
    const second = await dueNotifications([overdueTaskId, dueSoonTaskId]);
    expect(second).toHaveLength(first.length);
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
  const thresholdUpdate = await cmd(manager, 'THRESHOLD_UPDATE', {
    projectId,
    acceptanceWaitHours: 1,
    dueSoonDays: 2,
    issueResolveHours: 1,
    reviewWaitHours: 24,
    inspectionWaitHours: 1,
    consecutiveFailLimit: 3,
  });
  expect(thresholdUpdate.response.status).toBe(200);

  const workType = await cmd<Created>(qc, 'WORK_TYPE_CREATE', {
    projectId,
    code: `TC33-${suffix}`,
    name: 'Loại công việc phục vụ theo dõi tiến độ TC-33',
  });
  expect(workType.response.status).toBe(200);
  const draft = await cmd<Created>(qc, 'CATALOG_DRAFT_CREATE', { workTypeId: workType.body.id });
  expect(draft.response.status).toBe(200);
  expect((await cmd(qc, 'CATALOG_DRAFT_SAVE', {
    versionId: draft.body.id,
    changeNote: 'Chuẩn bị dữ liệu có mục đích cho TC-33',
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

  return {
    projectId,
    areaId: Number(area.id),
    crewId: Number(crew.id),
    manager,
    coordinator,
    leader,
    qc,
    workTypeId: workType.body.id,
  };
}

async function createAssignedTask(name: string, dueDate: string): Promise<number> {
  const taskId = await createTask(name, dueDate);
  const assigned = await cmd(setup.coordinator, 'TASK_ASSIGN', { taskIds: [taskId], crewId: setup.crewId });
  expect(assigned.response.status).toBe(200);
  return taskId;
}

async function createRunningTask(name: string, dueDate: string): Promise<number> {
  const taskId = await createAssignedTask(name, dueDate);
  expect((await cmd(setup.leader, 'TASK_ACCEPT', { taskId })).response.status).toBe(200);
  const detail = await q<{ checklist: Array<{ itemId: number; isMandatory: boolean }> }>(setup.leader, 'TASK', { taskId });
  expect((await cmd(setup.leader, 'CHECKLIST_SAVE', {
    taskId,
    items: detail.body.checklist.filter((item) => item.isMandatory)
      .map((item) => ({ checklistItemId: item.itemId, result: 'PASS' })),
  })).response.status).toBe(200);
  expect((await cmd(setup.leader, 'TASK_START', { taskId })).response.status).toBe(200);
  return taskId;
}

async function createTask(name: string, dueDate: string): Promise<number> {
  const created = await cmd<Created>(setup.coordinator, 'TASK_CREATE', {
    projectId: setup.projectId,
    areaId: setup.areaId,
    workTypeId: setup.workTypeId,
    name,
    plannedStartDate: addDays(dueDate, -5),
    dueDate,
    predecessorIds: [],
  });
  expect(created.response.status).toBe(200);
  return created.body.id;
}

async function tracking(filters: { warning?: 'OVERDUE' | 'DUE_SOON' | 'BLOCKING_ISSUE' | 'ATTENTION'; q: string }) {
  const result = await q<TrackingPage>(setup.manager, 'TASK_TRACKING', {
    projectId: setup.projectId,
    page: 1,
    pageSize: 100,
    ...filters,
  });
  expect(result.response.status).toBe(200);
  return result.body;
}

async function dueNotifications(taskIds: number[]) {
  const rows = await db.selectFrom('notification')
    .select([
      'object_id as taskId',
      'event_code as eventCode',
      'recipient_id as recipientId',
      'needs_push as needsPush',
    ])
    .where('object_type', '=', 'task')
    .where('object_id', 'in', taskIds.map(String))
    .where('event_code', 'in', ['TASK_DUE_SOON', 'TASK_OVERDUE'])
    .execute();
  return rows.map((row) => ({
    taskId: Number(row.taskId),
    eventCode: row.eventCode,
    recipientId: Number(row.recipientId),
    needsPush: row.needsPush,
  }));
}

function vietnamToday(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date());
}

function addDays(value: string, offset: number): string {
  const [year, month, day] = value.split('-').map(Number);
  return new Date(Date.UTC(year!, month! - 1, day! + offset)).toISOString().slice(0, 10);
}
