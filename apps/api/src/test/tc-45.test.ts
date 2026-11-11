import { ISSUE_CATEGORIES, type TaskDetailDto } from '@vinacon/shared';
import { sql } from 'kysely';
import { randomUUID } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import { db } from '../db/kysely';
import { withAction } from '../db/withAction';
import { cmd, expectError, login, q, useTestDatabase, type Session } from './helpers';

useTestDatabase();

interface Created {
  ok: true;
  id: number;
}

interface ProgressReport {
  weeklyPpc: Array<{
    weekStart: string;
    weekEnd: string;
    planned: number;
    doneOnTime: number;
    missed: number;
    ppcPercent: number | null;
    plannedTaskIds: number[];
    doneOnTimeTaskIds: number[];
    missedTaskIds: number[];
    filter: { planned: { ids: string }; doneOnTime: { ids: string }; missed: { ids: string } };
  }>;
  activeTasks: Array<{ taskId: number; progressUpdateCount: number; dailyLogCount: number; issueCount: number }>;
  progressUpdates: Array<{ taskId: number }>;
  dailyLogs: Array<{ taskId: number }>;
  issuesCreated: Array<{ taskId: number }>;
  inspectionsRecorded: Array<{ taskId: number }>;
  filters: { activeTasks: { ids: string } };
}

interface TaskPage {
  items: Array<{ id: number }>;
}

interface Setup {
  projectId: number;
  areaId: number;
  crewId: number;
  workTypeId: number;
  manager: Session;
  coordinator: Session;
  qc: Session;
  leader: Session;
}

let setup: Setup;
let completedTaskId = 0;

describe('TC-45: Báo cáo tiến độ (FR-45)', () => {
  beforeAll(async () => {
    setup = await prepare();
  });

  it('tính PPC tuần, giữ hạn đầu tuần, loại Công việc Đã hủy và mở đúng danh sách drill-down', async () => {
    const dates = currentWeek();
    const taskIds: number[] = [];

    for (let index = 0; index < 10; index += 1) {
      taskIds.push(await createRunningTask(`TC-45 Công việc ${index + 1}`, dates));
    }

    for (const taskId of taskIds.slice(0, 6)) {
      expect((await reportDone(taskId, dates.dueDate)).response.status).toBe(200);
    }
    completedTaskId = taskIds[0]!;

    const suspendedTaskId = taskIds[6]!;
    await insertSuspensionPeriod(suspendedTaskId, dates.suspendDate, dates.resumeDate);
    expect((await reportDone(suspendedTaskId, dates.lateDate)).response.status).toBe(200);
    expect((await cmd(setup.coordinator, 'TASK_CHANGE_PLAN', {
      taskId: taskIds[7],
      dueDate: dates.nextWeekDueDate,
      reason: 'Điều chỉnh lịch để kiểm chứng PPC theo hạn đầu tuần',
    })).response.status).toBe(200);
    expect((await reportDone(taskIds[8]!, dates.lateDate)).response.status).toBe(200);

    const cancelledTask = await createUnassignedTask('TC-45 Công việc đã hủy', dates);
    expect((await cmd(setup.manager, 'TASK_CANCEL', { taskId: cancelledTask, reason: 'Loại khỏi kịch bản kiểm chứng' })).response.status).toBe(200);

    const report = await q<ProgressReport>(setup.manager, 'REPORT_PROGRESS', {
      projectId: setup.projectId,
      period: 'WEEK',
      from: dates.weekStart,
      to: dates.weekEnd,
      areaId: setup.areaId,
      crewId: setup.crewId,
      workTypeId: setup.workTypeId,
    });

    expect(report.response.status).toBe(200);
    const week = report.body.weeklyPpc.find((row) => row.weekStart === dates.weekStart);
    expect(week).toMatchObject({ planned: 10, doneOnTime: 7, missed: 3, ppcPercent: 70 });
    expect(week?.plannedTaskIds).toHaveLength(10);
    expect(week?.doneOnTimeTaskIds).toHaveLength(7);
    expect(week?.planned).toBe(week?.plannedTaskIds.length);
    expect(week?.doneOnTime).toBe(week?.doneOnTimeTaskIds.length);
    expect(week?.missed).toBe(week?.missedTaskIds.length);
    expect(week?.missedTaskIds).toHaveLength(3);
    expect(week?.plannedTaskIds).not.toContain(cancelledTask);
    expect(week?.plannedTaskIds).toEqual(expect.arrayContaining(taskIds));
    expect(week?.filter.planned.ids.split(',').map(Number).sort((a, b) => a - b)).toEqual([...taskIds].sort((a, b) => a - b));

    const drillDown = await q<TaskPage>(setup.manager, 'TASK_TRACKING', {
      projectId: setup.projectId,
      page: 1,
      pageSize: 100,
      ids: week!.filter.planned.ids,
    });
    expect(drillDown.response.status).toBe(200);
    expect(drillDown.body.items.map((task) => task.id).sort((a, b) => a - b)).toEqual([...taskIds].sort((a, b) => a - b));
  });

  it('tổng hợp hoạt động ngày từ tiến độ, nhật ký và vướng mắc đã ghi trong ngày', async () => {
    const dates = currentWeek();
    const taskId = await createRunningTask('TC-45 Hoạt động ngày', dates);
    const day = dates.lateDate;
    const deviceTime = atVietnamTime(day, '09:00:00');
    await recordTestInspection(completedTaskId, day);

    const progress = await cmd(setup.leader, 'PROGRESS_UPDATE', {
      taskId,
      step: 'P25',
      quantityToday: 1,
      logContent: 'Thi công phần việc trong ngày kiểm chứng báo cáo',
      workerCount: 3,
      clientUuid: randomUUID(),
      deviceTime,
    });
    expect(progress.response.status).toBe(200);
    const issue = await cmd<Created>(setup.leader, 'ISSUE_CREATE', {
      taskId,
      category: ISSUE_CATEGORIES[0],
      content: 'Vướng mắc phát sinh để kiểm chứng báo cáo ngày',
      isBlocking: false,
      clientUuid: randomUUID(),
      deviceTime,
    });
    expect(issue.response.status).toBe(200);

    const report = await q<ProgressReport>(setup.manager, 'REPORT_PROGRESS', {
      projectId: setup.projectId,
      period: 'DAY',
      from: day,
      to: day,
      areaId: setup.areaId,
      crewId: setup.crewId,
      workTypeId: setup.workTypeId,
    });

    expect(report.response.status).toBe(200);
    expect(report.body.activeTasks.map((row) => row.taskId)).toContain(taskId);
    expect(report.body.progressUpdates.map((row) => row.taskId)).toContain(taskId);
    expect(report.body.dailyLogs.map((row) => row.taskId)).toContain(taskId);
    expect(report.body.issuesCreated.map((row) => row.taskId)).toContain(taskId);
    expect(report.body.inspectionsRecorded.map((row) => row.taskId)).toContain(completedTaskId);
    expect(report.body.filters.activeTasks.ids.split(',').map(Number)).toContain(taskId);
  });

  it('từ chối kỳ sai, giới hạn Điều phối viên theo khu vực được giao và chặn QC', async () => {
    const dates = currentWeek();
    await expectError(q(setup.manager, 'REPORT_PROGRESS', {
      projectId: setup.projectId,
      period: 'WEEK',
      from: dates.weekEnd,
      to: dates.weekStart,
    }), 'VALIDATION');

    const otherArea = await db.selectFrom('area')
      .select('id')
      .where('project_id', '=', String(setup.projectId))
      .where('id', '!=', String(setup.areaId))
      .executeTakeFirstOrThrow();
    const scoped = await q<ProgressReport>(setup.coordinator, 'REPORT_PROGRESS', {
      projectId: setup.projectId,
      period: 'WEEK',
      from: dates.weekStart,
      to: dates.weekEnd,
      areaId: Number(otherArea.id),
      workTypeId: setup.workTypeId,
    });
    expect(scoped.response.status).toBe(200);
    expect(scoped.body.weeklyPpc.every((row) => row.planned === 0 && row.plannedTaskIds.length === 0)).toBe(true);

    await expectError(q(setup.qc, 'REPORT_PROGRESS', {
      projectId: setup.projectId,
      period: 'WEEK',
      from: dates.weekStart,
      to: dates.weekEnd,
    }), 'FORBIDDEN');
  });
});

async function prepare(): Promise<Setup> {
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
  const members = await q<Array<{ memberId: number; accountId: number; role: string }>>(manager, 'PROJECT_MEMBERS', { projectId });
  const coordinatorMember = members.body.find((member) => member.accountId === coordinator.accountId && member.role === 'COORDINATOR');
  expect(coordinatorMember).toBeDefined();
  expect((await cmd(manager, 'MEMBER_SET_AREAS', { memberId: coordinatorMember!.memberId, areaIds: [Number(area.id)] })).response.status).toBe(200);

  const workType = await cmd<Created>(qc, 'WORK_TYPE_CREATE', {
    projectId,
    code: `TC45-${Date.now().toString().slice(-7)}`,
    name: 'Loại công việc kiểm chứng Báo cáo tiến độ',
  });
  expect(workType.response.status).toBe(200);
  const draft = await cmd<Created>(qc, 'CATALOG_DRAFT_CREATE', { workTypeId: workType.body.id });
  expect(draft.response.status).toBe(200);
  expect((await cmd(qc, 'CATALOG_DRAFT_SAVE', {
    versionId: draft.body.id,
    changeNote: 'Chuẩn bị dữ liệu nghiệp vụ cho TC-45',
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
    .select('crew.id as id')
    .where('projectCrew.project_id', '=', String(projectId))
    .where('projectCrew.left_on', 'is', null)
    .where('crew.status', '=', 'ACTIVE')
    .where('crewMember.account_id', '=', String(leader.accountId))
    .executeTakeFirstOrThrow();

  return { projectId, areaId: Number(area.id), crewId: Number(crew.id), workTypeId: workType.body.id, manager, coordinator, qc, leader };
}

async function createRunningTask(name: string, dates: WeekDates): Promise<number> {
  const created = await cmd<Created>(setup.coordinator, 'TASK_CREATE', {
    projectId: setup.projectId,
    areaId: setup.areaId,
    workTypeId: setup.workTypeId,
    name,
    plannedStartDate: dates.weekStart,
    dueDate: dates.dueDate,
    plannedQuantity: 10,
    unit: 'm²',
    predecessorIds: [],
  });
  expect(created.response.status).toBe(200);
  const taskId = created.body.id;
  expect((await cmd(setup.coordinator, 'TASK_ASSIGN', { taskIds: [taskId], crewId: setup.crewId })).response.status).toBe(200);
  expect((await cmd(setup.leader, 'TASK_ACCEPT', { taskId })).response.status).toBe(200);
  const detail = await q<TaskDetailDto>(setup.leader, 'TASK', { taskId });
  expect((await cmd(setup.leader, 'CHECKLIST_SAVE', {
    taskId,
    items: detail.body.checklist.filter((item) => item.isMandatory).map((item) => ({ checklistItemId: item.itemId, result: 'PASS' })),
  })).response.status).toBe(200);
  expect((await cmd(setup.leader, 'TASK_START', { taskId })).response.status).toBe(200);
  return taskId;
}

async function createUnassignedTask(name: string, dates: WeekDates): Promise<number> {
  const created = await cmd<Created>(setup.coordinator, 'TASK_CREATE', {
    projectId: setup.projectId,
    areaId: setup.areaId,
    workTypeId: setup.workTypeId,
    name,
    plannedStartDate: dates.weekStart,
    dueDate: dates.dueDate,
    predecessorIds: [],
  });
  expect(created.response.status).toBe(200);
  return created.body.id;
}

async function reportDone(taskId: number, day: string) {
  return cmd(setup.leader, 'TASK_REPORT_DONE', {
    taskId,
    note: 'Đã thi công xong để kiểm chứng TC-45',
    clientUuid: randomUUID(),
    deviceTime: atVietnamTime(day, '10:00:00'),
  });
}

async function insertSuspensionPeriod(taskId: number, suspendDate: string, resumeDate: string): Promise<void> {
  await withAction({ accountId: setup.coordinator.accountId, actingRole: 'COORDINATOR' }, 'SUSPEND', async (trx) => {
    await trx.insertInto('task_status_history').values({
      task_id: String(taskId),
      rule_no: 15,
      action: 'SUSPEND',
      from_status: 'IN_PROGRESS',
      to_status: 'SUSPENDED',
      changed_by: String(setup.coordinator.accountId),
      changed_at: sql`${atVietnamTime(suspendDate, '00:00:00')}::timestamptz`,
      reason: 'Khoảng Tạm dừng trong dữ liệu kiểm chứng',
    }).execute();
    await trx.insertInto('task_status_history').values({
      task_id: String(taskId),
      rule_no: 15,
      action: 'RESUME',
      from_status: 'SUSPENDED',
      to_status: 'IN_PROGRESS',
      changed_by: String(setup.coordinator.accountId),
      changed_at: sql`${atVietnamTime(resumeDate, '00:00:00')}::timestamptz`,
    }).execute();
  });
}

async function recordTestInspection(taskId: number, day: string): Promise<void> {
  const request = await db.selectFrom('inspection_request as request')
    .innerJoin('inspection_point as point', 'point.id', 'request.inspection_point_id')
    .select(['request.id as requestId', 'point.id as pointId'])
    .where('request.task_id', '=', String(taskId))
    .where('request.status', '=', 'WAITING')
    .executeTakeFirstOrThrow();
  const criteria = await db.selectFrom('inspection_criterion')
    .select('id')
    .where('point_id', '=', String(request.pointId))
    .orderBy('sort_order')
    .execute();
  await withAction({ accountId: setup.qc.accountId, actingRole: 'QC' }, 'INSPECTION_RECORD', async (trx) => {
    const inspection = await trx.insertInto('inspection').values({
      request_id: String(request.requestId),
      task_id: String(taskId),
      inspection_point_id: String(request.pointId),
      crew_id: String(setup.crewId),
      inspector_id: String(setup.qc.accountId),
      recorded_at: sql`${atVietnamTime(day, '14:00:00')}::timestamptz`,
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
  });
}

interface WeekDates {
  weekStart: string;
  weekEnd: string;
  dueDate: string;
  lateDate: string;
  suspendDate: string;
  resumeDate: string;
  nextWeekDueDate: string;
}

function currentWeek(): WeekDates {
  const today = new Date(new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date()));
  const mondayOffset = (today.getUTCDay() + 6) % 7;
  const monday = new Date(today);
  monday.setUTCDate(today.getUTCDate() - mondayOffset);
  const addDays = (days: number) => {
    const date = new Date(monday);
    date.setUTCDate(monday.getUTCDate() + days);
    return date.toISOString().slice(0, 10);
  };
  return {
    weekStart: addDays(0),
    weekEnd: addDays(6),
    dueDate: addDays(2),
    lateDate: addDays(5),
    suspendDate: addDays(1),
    resumeDate: addDays(5),
    nextWeekDueDate: addDays(8),
  };
}

function atVietnamTime(day: string, time: string): string {
  return new Date(`${day}T${time}+07:00`).toISOString();
}
