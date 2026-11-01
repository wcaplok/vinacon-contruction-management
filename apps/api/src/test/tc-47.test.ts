import { beforeAll, describe, expect, it } from 'vitest';
import { db } from '../db/kysely';
import { withAction } from '../db/withAction';
import { cmd, expectError, login, q, useTestDatabase, type Session } from './helpers';

useTestDatabase();

interface Created {
  ok: true;
  id: number;
}

interface IssueReport {
  byCategory: Record<string, number>;
  categoryRows: Array<{ category: string; count: number; taskCount: number; issueIds: number[]; taskIds: number[] }>;
  byLevel: Record<string, number>;
  levelRows: Array<{ level: string; count: number; escalationCount: number; taskCount: number; issueIds: number[]; taskIds: number[] }>;
  byStatus: Record<string, number>;
  statusRows: Array<{ status: string; count: number; taskCount: number; issueIds: number[]; taskIds: number[] }>;
  resolveHours: { avg: number | null; max: number | null; closedCount: number; issueIds: number[]; taskIds: number[] };
  escalationSummary: { totalEscalations: number; escalatedIssueCount: number; escalatedIssueIds: number[]; escalatedTaskIds: number[] };
  overdueOpen: Array<{ issueId: number; taskId: number; waitHours: number; overdueHours: number; escalationCount: number }>;
  byLateTask: Array<{
    taskId: number;
    isOverdue: boolean;
    isDoneLate: boolean;
    issueCount: number;
    openIssueCount: number;
    blockingIssueCount: number;
    escalationCount: number;
    issueIds: number[];
    issues: Array<{ issueId: number; category: string }>;
  }>;
}

interface Setup {
  projectId: number;
  areaId: number;
  outsideAreaId: number;
  crewId: number;
  workTypeId: number;
  manager: Session;
  coordinator: Session;
  qc: Session;
  leader: Session;
  taskStartDate: string;
}

let setup: Setup;

describe('TC-47: Báo cáo vướng mắc (FR-47)', () => {
  beforeAll(async () => {
    setup = await prepare(String(Date.now()));
  });

  it('tổng hợp nhóm, thời gian xử lý, quá hạn và vướng mắc theo Công việc trễ hạn', async () => {
    const overdueTaskId = await createRunningTask('Công việc đang quá hạn');
    const lateDoneTaskId = await createRunningTask('Công việc Thi công xong trễ hạn');
    const closedMaterialTaskId = await createRunningTask('Công việc bổ sung vật tư');
    const closedDrawingTaskId = await createRunningTask('Công việc cập nhật bản vẽ');

    const material = await createIssue(closedMaterialTaskId, 'MATERIAL', 'CREW', 'Thiếu vật tư theo lịch cấp phát');
    expect((await cmd(setup.leader, 'ISSUE_ESCALATE', {
      issueId: material,
      level: 'COORDINATION',
      reason: 'Tổ đã kiểm tra nhưng vật tư vẫn chưa được cấp.',
    })).response.status).toBe(200);
    await closeIssue(material, 'Đã bổ sung vật tư theo lịch cấp phát.');

    const drawing = await createIssue(closedDrawingTaskId, 'DRAWING', 'COORDINATION', 'Cần cập nhật bản vẽ chi tiết tại khu vực thi công');
    await closeIssue(drawing, 'Đã ban hành bản vẽ chi tiết cập nhật.');

    const overdue = await createIssue(overdueTaskId, 'MATERIAL', 'PROJECT', 'Lô vật tư chưa được bàn giao cho Công việc');
    expect((await cmd(setup.manager, 'ISSUE_ACCEPT', { issueId: overdue })).response.status).toBe(200);
    await backdateIssue(overdue, { handlerSince: hoursAgo(72) });

    const resolved = await createIssue(lateDoneTaskId, 'EQUIPMENT', 'COORDINATION', 'Thiết bị cần hiệu chỉnh trước khi sử dụng');
    expect((await cmd(setup.coordinator, 'ISSUE_ACCEPT', { issueId: resolved })).response.status).toBe(200);
    expect((await cmd(setup.coordinator, 'ISSUE_RESOLVE', {
      issueId: resolved,
      resolution: 'Đã hiệu chỉnh thiết bị và kiểm tra vận hành.',
    })).response.status).toBe(200);
    await markDoneLate(lateDoneTaskId);

    const now = new Date();
    await setClosedDuration(material, 10, now);
    await setClosedDuration(drawing, 20, now);
    const { from, to } = dateRange();
    const report = await q<IssueReport>(setup.manager, 'REPORT_ISSUES', { projectId: setup.projectId, from, to });

    expect(report.response.status).toBe(200);
    expect(report.body.byCategory).toMatchObject({ MATERIAL: 2, DRAWING: 1, EQUIPMENT: 1, SITE: 0, LABOR: 0 });
    expect(report.body.byLevel).toMatchObject({ COORDINATION: 3, PROJECT: 1, CREW: 0 });
    expect(report.body.byStatus).toMatchObject({ CLOSED: 2, IN_PROGRESS: 1, RESOLVED: 1, NEW: 0 });
    expect(report.body.resolveHours).toMatchObject({ avg: 15, max: 20, closedCount: 2 });
    expect(report.body.resolveHours.issueIds).toEqual(expect.arrayContaining([material, drawing]));
    expect(report.body.escalationSummary).toMatchObject({ totalEscalations: 1, escalatedIssueCount: 1, escalatedIssueIds: [material] });
    expect(report.body.overdueOpen).toEqual(expect.arrayContaining([
      expect.objectContaining({ issueId: overdue, taskId: overdueTaskId, escalationCount: 0 }),
    ]));
    expect(report.body.overdueOpen.some((row) => row.issueId === resolved)).toBe(false);
    expect(report.body.byLateTask).toEqual(expect.arrayContaining([
      expect.objectContaining({ taskId: overdueTaskId, isOverdue: true, isDoneLate: false, issueIds: [overdue] }),
      expect.objectContaining({ taskId: lateDoneTaskId, isDoneLate: true, issueIds: [resolved] }),
    ]));
  });

  it('áp dụng bộ lọc và chỉ trả khu vực được giao cho Điều phối viên', async () => {
    const { from, to } = dateRange();
    const filtered = await q<IssueReport>(setup.manager, 'REPORT_ISSUES', {
      projectId: setup.projectId, from, to, category: 'MATERIAL', level: 'COORDINATION', status: 'CLOSED', crewId: setup.crewId,
    });
    expect(filtered.response.status).toBe(200);
    expect(filtered.body.byCategory.MATERIAL).toBe(1);
    expect(filtered.body.byLevel.COORDINATION).toBe(1);
    expect(filtered.body.byStatus.CLOSED).toBe(1);
    expect(filtered.body.resolveHours.avg).toBe(10);

    const outsideArea = await q<IssueReport>(setup.coordinator, 'REPORT_ISSUES', {
      projectId: setup.projectId, from, to, areaId: setup.outsideAreaId,
    });
    expect(outsideArea.response.status).toBe(200);
    expect(outsideArea.body.byCategory).toMatchObject({ MATERIAL: 0, DRAWING: 0, EQUIPMENT: 0 });
    expect(outsideArea.body.overdueOpen).toEqual([]);
    expect(outsideArea.body.byLateTask).toEqual([]);

    await expectError(q(setup.qc, 'REPORT_ISSUES', { projectId: setup.projectId, from, to }), 'FORBIDDEN');
    await expectError(q(setup.leader, 'REPORT_ISSUES', { projectId: setup.projectId, from, to }), 'FORBIDDEN');
    await expectError(q(setup.manager, 'REPORT_ISSUES', { projectId: setup.projectId, from: to, to: from }), 'VALIDATION');
  });
});

async function prepare(suffix: string): Promise<Setup> {
  const projectId = 1;
  const manager = await login('0900000002');
  const coordinator = await login('0900000003');
  const qc = await login('0900000005');
  const leader = await login('0900000011', 'Vinacon2026', 'MOBILE');
  const areas = await db.selectFrom('area').select(['id', 'code'])
    .where('project_id', '=', String(projectId)).where('code', 'in', ['K1', 'K3']).execute();
  const areaId = Number(areas.find((area) => area.code === 'K1')?.id);
  const outsideAreaId = Number(areas.find((area) => area.code === 'K3')?.id);
  expect([areaId, outsideAreaId].every(Number.isSafeInteger)).toBe(true);
  const crew = await db.selectFrom('project_crew as projectCrew')
    .innerJoin('crew', 'crew.id', 'projectCrew.crew_id')
    .innerJoin('crew_member as member', (join) => join.onRef('member.crew_id', '=', 'crew.id')
      .on('member.role', '=', 'LEADER').on('member.valid_to', 'is', null))
    .select('crew.id as id')
    .where('projectCrew.project_id', '=', String(projectId)).where('projectCrew.left_on', 'is', null)
    .where('crew.status', '=', 'ACTIVE').where('member.account_id', '=', String(leader.accountId))
    .executeTakeFirstOrThrow();
  const workType = await cmd<Created>(qc, 'WORK_TYPE_CREATE', {
    projectId, code: `TC47-${suffix.slice(-8)}`, name: 'Loại công việc kiểm chứng Báo cáo vướng mắc',
  });
  expect(workType.response.status).toBe(200);
  const draft = await cmd<Created>(qc, 'CATALOG_DRAFT_CREATE', { workTypeId: workType.body.id });
  expect(draft.response.status).toBe(200);
  expect((await cmd(qc, 'CATALOG_DRAFT_SAVE', {
    versionId: draft.body.id,
    changeNote: 'Chuẩn bị dữ liệu nghiệp vụ có mục đích cho TC-47',
    checklistItems: [{ group: 'MATERIAL', content: 'Vật liệu đúng quy cách', isMandatory: true }],
    inspectionPoints: [{ name: 'Kiểm tra sau thi công', timing: 'AFTER', criteria: [{ content: 'Đúng kích thước' }] }],
  })).response.status).toBe(200);
  expect((await cmd(qc, 'CATALOG_SUBMIT', { versionId: draft.body.id })).response.status).toBe(200);
  expect((await cmd(manager, 'CATALOG_ISSUE', { versionId: draft.body.id })).response.status).toBe(200);
  return { projectId, areaId, outsideAreaId, crewId: Number(crew.id), workTypeId: workType.body.id, manager, coordinator, qc, leader, taskStartDate: previousDate() };
}

async function createRunningTask(name: string): Promise<number> {
  const created = await cmd<Created>(setup.coordinator, 'TASK_CREATE', {
    projectId: setup.projectId, areaId: setup.areaId, workTypeId: setup.workTypeId,
    name: `TC-47 ${name} ${Date.now()}`, plannedStartDate: setup.taskStartDate, dueDate: setup.taskStartDate, predecessorIds: [],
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

async function createIssue(taskId: number, category: string, level: string, content: string): Promise<number> {
  const created = await cmd<Created>(setup.leader, 'ISSUE_CREATE', { taskId, category, level, content, isBlocking: false });
  expect(created.response.status).toBe(200);
  return created.body.id;
}

async function closeIssue(issueId: number, resolution: string): Promise<void> {
  expect((await cmd(setup.coordinator, 'ISSUE_ACCEPT', { issueId })).response.status).toBe(200);
  expect((await cmd(setup.coordinator, 'ISSUE_RESOLVE', { issueId, resolution })).response.status).toBe(200);
  expect((await cmd(setup.leader, 'ISSUE_CONFIRM_CLOSE', { issueId })).response.status).toBe(200);
}

async function backdateIssue(issueId: number, values: { handlerSince?: Date; resolvedAt?: Date }): Promise<void> {
  await withAction({ accountId: null, actingRole: 'SYSTEM' }, 'TC47_FIXTURE_TIME', async (trx) => {
    await trx.updateTable('issue').set({
      ...(values.handlerSince ? { handler_since: values.handlerSince } : {}),
      ...(values.resolvedAt ? { resolved_at: values.resolvedAt } : {}),
    }).where('id', '=', String(issueId)).execute();
  });
}

async function setClosedDuration(issueId: number, hours: number, now: Date): Promise<void> {
  await withAction({ accountId: null, actingRole: 'SYSTEM' }, 'TC47_FIXTURE_TIME', async (trx) => {
    await trx.updateTable('issue').set({
      recorded_at: new Date(now.getTime() - (hours + 1) * 3_600_000),
      closed_at: new Date(now.getTime() - 3_600_000),
    }).where('id', '=', String(issueId)).execute();
  });
}

async function markDoneLate(taskId: number): Promise<void> {
  await withAction({ accountId: setup.leader.accountId, actingRole: 'CREW_LEADER' }, 'REPORT_DONE', async (trx) => {
    await trx.updateTable('task').set({ status: 'CONSTRUCTION_DONE' }).where('id', '=', String(taskId)).execute();
  }, { reason: 'Ghi nhận Thi công xong trễ hạn để kiểm chứng TC-47' });
}

function hoursAgo(hours: number): Date {
  return new Date(Date.now() - hours * 3_600_000);
}

function dateRange(): { from: string; to: string } {
  const to = vietnamDate(new Date());
  const fromDate = new Date(`${to}T00:00:00.000Z`);
  fromDate.setUTCDate(fromDate.getUTCDate() - 2);
  return { from: fromDate.toISOString().slice(0, 10), to };
}

function previousDate(): string {
  const date = new Date(`${vietnamDate(new Date())}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() - 1);
  return date.toISOString().slice(0, 10);
}

function vietnamDate(value: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit' }).format(value);
}
