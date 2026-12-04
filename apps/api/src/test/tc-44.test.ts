import {
  CONCLUSIONS,
  CONCLUSION_LABEL,
  ISSUE_LEVELS,
  ISSUE_STATUS_LABEL,
  ISSUE_STATUSES,
  TASK_STATUSES,
  TASK_STATUS_LABEL,
  type IssueLevel,
  type TaskStatus,
} from '@vinacon/shared';
import { sql } from 'kysely';
import { describe, expect, it } from 'vitest';
import { db } from '../db/kysely';
import { login, q, useTestDatabase } from './helpers';

useTestDatabase();

interface OverviewFilter {
  projectId: number;
  sectionId?: number;
  areaId?: number;
  status?: TaskStatus;
  level?: IssueLevel;
  warning?: string;
  openOnly?: boolean;
  overdueOnly?: boolean;
  ids?: string;
  requestIds?: string;
}

interface OverviewResponse {
  tasksByStatus: Record<TaskStatus, number>;
  totalTaskCount: number;
  cancelledTaskCount: number;
  areaGrid?: {
    columns: Array<{ workTypeId: number; code: string; name: string; firstStart: string }>;
  };
  completionByArea: Array<{
    areaId: number;
    sectionId: number;
    areaCode: string;
    areaName: string;
    sectionCode: string;
    sectionName: string;
    completedCount: number;
    totalActiveCount: number;
    cancelledCount: number;
    completionRate: number | null;
    openIssueCount: number;
    activeTaskIds: number[];
    completedTaskIds: number[];
      openIssueIds: number[];
    filter: OverviewFilter;
  }>;
  overdueCount: number;
  overdueTaskIds: number[];
  openIssuesByLevel: Record<IssueLevel, number>;
    openIssueIdsByLevel: Record<IssueLevel, number[]>;
  overdueIssues: number;
    overdueIssueIds: number[];
  queueCount: number;
  longestWaitHours: number | null;
  queueTaskIds: number[];
    queueRequestIds: number[];
  firstPassRateThisWeek: {
    rate: number | null;
    passedCount: number;
    totalCount: number;
    taskIds: number[];
    weekStart: string;
    weekEnd: string;
  };
  filters: {
    tasksByStatus: Record<TaskStatus, OverviewFilter>;
    overdueTasks: OverviewFilter;
    openIssuesByLevel: Record<IssueLevel, OverviewFilter>;
    overdueIssues: OverviewFilter;
    inspectionQueue: OverviewFilter;
      inspectionQueueTasks: OverviewFilter;
    firstPassThisWeek: OverviewFilter;
  };
}

describe('TC-44: Bảng tổng quan dự án (FR-44)', () => {
  it('lọc mọi chỉ số Công việc theo từng loại Cảnh báo', async () => {
    const manager = await login('0900000002');
    const member = await db.selectFrom('project_member')
      .select('project_id as projectId')
      .where('account_id', '=', String(manager.accountId))
      .where('role', '=', 'PROJECT_MANAGER')
      .where('valid_to', 'is', null)
      .orderBy('project_id')
      .executeTakeFirstOrThrow();
    const projectId = Number(member.projectId);
    const projectKey = String(projectId);
    const warningCases = [
      { warning: 'DUE_SOON', predicate: sql<boolean>`tracking.is_due_soon = true` },
      { warning: 'OVERDUE', predicate: sql<boolean>`tracking.is_overdue = true` },
      { warning: 'BEHIND', predicate: sql<boolean>`health.progress_label = 'BEHIND'` },
      { warning: 'BLOCKING_ISSUE', predicate: sql<boolean>`coalesce(tracking.open_blocking_issues, 0) > 0` },
      { warning: 'ATTENTION', predicate: sql<boolean>`tracking.acceptance_overdue = true or tracking.inspection_wait_overdue = true or tracking.consecutive_fail_reached = true` },
    ] as const;

    for (const { warning, predicate } of warningCases) {
      const response = await q<OverviewResponse>(manager, 'OVERVIEW', { projectId, warning });
      expect(response.response.status).toBe(200);

      const matchingTasks = await db.selectFrom('v_task_tracking as tracking')
        .innerJoin('task as task', 'task.id', 'tracking.task_id')
        .leftJoin(sql<{ task_id: string; progress_label: string }>`v_task_health`.as('health'), 'health.task_id', 'task.id')
        .select(['task.id as id', 'task.area_id as areaId', 'task.status as status'])
        .where('tracking.project_id', '=', projectKey)
        .where(predicate)
        .execute();
      const expectedByStatus = Object.fromEntries(TASK_STATUSES.map((status) => [
        status,
        matchingTasks.filter((task) => task.status === status).length,
      ])) as Record<TaskStatus, number>;

      expect(response.body.tasksByStatus).toEqual(expectedByStatus);
      expect(response.body.totalTaskCount).toBe(matchingTasks.length);
      for (const area of response.body.completionByArea) {
        expect(area.totalActiveCount + area.cancelledCount)
          .toBe(matchingTasks.filter((task) => Number(task.areaId) === area.areaId).length);
      }
      expect(response.body.filters.tasksByStatus[TASK_STATUSES[0]]).toMatchObject({ projectId, warning });
    }
  });

  it('tổng hợp đúng dữ liệu trực tiếp và trả bộ lọc mở đúng danh sách', async () => {
    const manager = await login('0900000002');
    const member = await db.selectFrom('project_member')
      .select('project_id as projectId')
      .where('account_id', '=', String(manager.accountId))
      .where('role', '=', 'PROJECT_MANAGER')
      .where('valid_to', 'is', null)
      .orderBy('project_id')
      .executeTakeFirstOrThrow();
    const projectId = Number(member.projectId);
    const projectKey = String(projectId);
    const cancelledStatus = TASK_STATUSES.find((status) => TASK_STATUS_LABEL[status] === 'Đã hủy')!;
    const completedStatus = TASK_STATUSES.find((status) => TASK_STATUS_LABEL[status] === 'Hoàn tất')!;
    const closedIssueStatus = ISSUE_STATUSES.find((status) => ISSUE_STATUS_LABEL[status] === 'Đã đóng')!;
    const resolvedIssueStatus = ISSUE_STATUSES.find((status) => ISSUE_STATUS_LABEL[status] === 'Đã xử lý')!;
    const activeIssueStatuses = ISSUE_STATUSES.filter((status) => status !== closedIssueStatus && status !== resolvedIssueStatus);
    const passConclusion = CONCLUSIONS.find((conclusion) => CONCLUSION_LABEL[conclusion] === 'Đạt')!;

    const response = await q<OverviewResponse>(manager, 'OVERVIEW', { projectId });
    expect(response.response.status).toBe(200);

    const expectedAreaGridColumns = await db.selectFrom('task as task')
      .innerJoin('work_type as workType', 'workType.id', 'task.work_type_id')
      .select([
        'workType.id as workTypeId',
        'workType.code as code',
        'workType.name as name',
        sql<string>`min(task.planned_start_date)::text`.as('firstStart'),
      ])
      .where('task.project_id', '=', projectKey)
      .where('task.status', '<>', cancelledStatus)
      .groupBy(['workType.id', 'workType.code', 'workType.name'])
      .orderBy('firstStart')
      .orderBy('workType.code')
      .execute();
    expect(response.body.areaGrid?.columns).toEqual(expectedAreaGridColumns.map((column) => ({
      workTypeId: Number(column.workTypeId),
      code: column.code,
      name: column.name,
      firstStart: column.firstStart,
    })));

    const directTaskCounts = await db.selectFrom('task')
      .select(['status', (eb) => eb.fn.countAll().as('count')])
      .where('project_id', '=', projectKey)
      .groupBy('status')
      .execute();
    const taskCounts = Object.fromEntries(TASK_STATUSES.map((status) => [
      status,
      Number(directTaskCounts.find((row) => row.status === status)?.count ?? 0),
    ])) as Record<TaskStatus, number>;
    const directIssuesByLevel = await db.selectFrom('issue as issue')
      .innerJoin('task as task', 'task.id', 'issue.task_id')
      .select(['issue.level as level', (eb) => eb.fn.countAll().as('count')])
      .where('task.project_id', '=', projectKey)
      .where('issue.status', '<>', closedIssueStatus)
      .groupBy('issue.level')
      .execute();
    const issuesByLevel = Object.fromEntries(ISSUE_LEVELS.map((level) => [
      level,
      Number(directIssuesByLevel.find((row) => row.level === level)?.count ?? 0),
    ])) as Record<IssueLevel, number>;
    const directAreas = await db.selectFrom('area as area')
      .innerJoin('project_section as section', 'section.id', 'area.section_id')
      .leftJoin('task as task', 'task.area_id', 'area.id')
      .select([
        'area.id as areaId',
        'area.section_id as sectionId',
        'area.code as areaCode',
        'area.name as areaName',
        'section.code as sectionCode',
        'section.name as sectionName',
        sql<string | number>`count(task.id) filter (where task.status = ${completedStatus})`.as('completedCount'),
        sql<string | number>`count(task.id) filter (where task.status <> ${cancelledStatus})`.as('totalActiveCount'),
        sql<string | number>`count(task.id) filter (where task.status = ${cancelledStatus})`.as('cancelledCount'),
        sql<string[]>`coalesce(array_agg(task.id order by task.id) filter (where task.id is not null and task.status <> ${cancelledStatus}), '{}')`.as('activeTaskIds'),
        sql<string[]>`coalesce(array_agg(task.id order by task.id) filter (where task.status = ${completedStatus}), '{}')`.as('completedTaskIds'),
      ])
      .where('area.project_id', '=', projectKey)
      .groupBy(['area.id', 'area.section_id', 'area.code', 'area.name', 'section.code', 'section.name'])
      .orderBy('area.section_id').orderBy('area.code')
      .execute();
    const issueCountsByArea = await db.selectFrom('issue as issue')
      .innerJoin('task as task', 'task.id', 'issue.task_id')
      .select(['task.area_id as areaId', (eb) => eb.fn.countAll().as('count')])
      .where('task.project_id', '=', projectKey)
      .where('issue.status', '<>', closedIssueStatus)
      .groupBy('task.area_id')
      .execute();
    const issueCountMap = new Map(issueCountsByArea.map((row) => [Number(row.areaId), Number(row.count)]));

    const overdueTasks = await db.selectFrom('v_task_tracking as tracking')
      .select(['tracking.task_id as taskId'])
      .where('tracking.project_id', '=', projectKey)
      .where('tracking.is_overdue', '=', true)
      .orderBy('tracking.task_id')
      .execute();
    const issueOverdue = sql<boolean>`(
      (${sql.ref('issue.status')} in (${sql.join(activeIssueStatuses.map((status) => sql.val(status)))})
        and ${sql.ref('issue.handler_since')} < now() - make_interval(hours => ${sql.ref('threshold.issue_resolve_hours')})
      ) or (
        ${sql.ref('issue.status')} = ${sql.val(resolvedIssueStatus)}
        and ${sql.ref('issue.resolved_at')} < now() - make_interval(hours => ${sql.ref('threshold.issue_resolve_hours')})
      )
    )`;
    const overdueIssueCount = await db.selectFrom('issue as issue')
      .innerJoin('task as task', 'task.id', 'issue.task_id')
      .innerJoin('project_threshold as threshold', 'threshold.project_id', 'task.project_id')
      .select((eb) => eb.fn.countAll().as('count'))
      .where('task.project_id', '=', projectKey)
      .where(issueOverdue)
      .executeTakeFirstOrThrow();
    const queue = await db.selectFrom('v_inspection_queue as queue')
      .innerJoin('task as task', 'task.id', 'queue.task_id')
      .select([
        (eb) => eb.fn.countAll().as('count'),
        sql<string | number | null>`max(queue.waiting_hours)`.as('longestWaitHours'),
        sql<string[]>`coalesce(array_agg(distinct task.id order by task.id), '{}')`.as('taskIds'),
      ])
      .where('queue.project_id', '=', projectKey)
      .executeTakeFirstOrThrow();
    const firstPassTimeWindow = sql<boolean>`
      (${sql.ref('first.recorded_at')} at time zone 'Asia/Ho_Chi_Minh')::date >= date_trunc('week', vn_today()::timestamp)::date
      and (${sql.ref('first.recorded_at')} at time zone 'Asia/Ho_Chi_Minh')::date < (date_trunc('week', vn_today()::timestamp) + interval '7 days')::date
    `;
    const firstPass = await db.selectFrom('v_first_inspection as first')
      .innerJoin('task as task', 'task.id', 'first.task_id')
      .select([
        (eb) => eb.fn.countAll().as('totalCount'),
        sql<string | number>`count(*) filter (where ${sql.ref('first.conclusion')} = ${sql.val(passConclusion)})`.as('passedCount'),
        sql<string[]>`coalesce(array_agg(distinct task.id order by task.id), '{}')`.as('taskIds'),
      ])
      .where('first.project_id', '=', projectKey)
      .where(firstPassTimeWindow)
      .executeTakeFirstOrThrow();
    const firstPassTotal = Number(firstPass.totalCount);
    const firstPassPassed = Number(firstPass.passedCount);
    const firstPassRate = firstPassTotal > 0 ? Number(((100 * firstPassPassed) / firstPassTotal).toFixed(1)) : null;

    expect(response.body.tasksByStatus).toEqual(taskCounts);
    expect(response.body.totalTaskCount).toBe(Object.values(taskCounts).reduce((sum, count) => sum + count, 0));
    expect(response.body.cancelledTaskCount).toBe(taskCounts[cancelledStatus]);
    expect(response.body.completionByArea).toHaveLength(directAreas.length);
    for (const [index, row] of directAreas.entries()) {
      const actual = response.body.completionByArea[index]!;
      const completedCount = Number(row.completedCount);
      const totalActiveCount = Number(row.totalActiveCount);
      const cancelledCount = Number(row.cancelledCount);
      expect(actual).toMatchObject({
        areaId: Number(row.areaId),
        sectionId: Number(row.sectionId),
        areaCode: row.areaCode,
        areaName: row.areaName,
        sectionCode: row.sectionCode,
        sectionName: row.sectionName,
        completedCount,
        totalActiveCount,
        cancelledCount,
        completionRate: totalActiveCount > 0 ? Number(((100 * completedCount) / totalActiveCount).toFixed(1)) : null,
        openIssueCount: issueCountMap.get(Number(row.areaId)) ?? 0,
        activeTaskIds: row.activeTaskIds.map(Number),
        completedTaskIds: row.completedTaskIds.map(Number),
          openIssueIds: expect.any(Array),
      });
        expect(actual.openIssueIds).toHaveLength(issueCountMap.get(Number(row.areaId)) ?? 0);
    }
    expect(response.body.overdueCount).toBe(overdueTasks.length);
    expect(response.body.overdueTaskIds).toEqual(overdueTasks.map((row) => Number(row.taskId)));
    expect(response.body.openIssuesByLevel).toEqual(issuesByLevel);
    expect(response.body.overdueIssues).toBe(Number(overdueIssueCount.count));
    expect(response.body.queueCount).toBe(Number(queue.count));
    expect(response.body.longestWaitHours).toBe(queue.longestWaitHours === null ? null : Number(queue.longestWaitHours));
    expect(response.body.queueTaskIds).toEqual(queue.taskIds.map(Number));
    expect(response.body.firstPassRateThisWeek).toMatchObject({
      rate: firstPassRate,
      passedCount: firstPassPassed,
      totalCount: firstPassTotal,
      taskIds: firstPass.taskIds.map(Number),
    });
    expect(response.body.filters.tasksByStatus[completedStatus]).toMatchObject({ projectId, status: completedStatus });
    expect(response.body.filters.overdueTasks).toMatchObject({ projectId, ids: response.body.overdueTaskIds.join(',') });
      expect(response.body.filters.openIssuesByLevel[ISSUE_LEVELS[0]]).toMatchObject({
        projectId,
        level: ISSUE_LEVELS[0],
        ids: response.body.openIssueIdsByLevel[ISSUE_LEVELS[0]].join(','),
      });
      expect(response.body.filters.overdueIssues).toMatchObject({ projectId, ids: response.body.overdueIssueIds.join(',') });
      expect(response.body.filters.inspectionQueue).toMatchObject({
        projectId,
        requestIds: response.body.queueRequestIds.join(','),
      });
    expect(response.body.filters.firstPassThisWeek).toMatchObject({ projectId, ids: response.body.firstPassRateThisWeek.taskIds.join(',') });

    const firstArea = response.body.completionByArea[0];
    if (firstArea) {
        const areaOverview = await q<OverviewResponse>(manager, 'OVERVIEW', { projectId, areaId: firstArea.areaId });
        expect(areaOverview.response.status).toBe(200);
        expect(areaOverview.body.completionByArea.map((area) => area.areaId)).toEqual([firstArea.areaId]);
        expect(areaOverview.body.totalTaskCount).toBe(firstArea.totalActiveCount + firstArea.cancelledCount);

      const areaIssues = await q<{ items: Array<{ id: number; status: string }>; total: number }>(manager, 'ISSUES', {
        projectId,
          ids: firstArea.openIssueIds.join(','),
        page: 1,
        pageSize: 100,
      });
      expect(areaIssues.response.status).toBe(200);
      expect(areaIssues.body.total).toBe(firstArea.openIssueCount);
      expect(areaIssues.body.items.every((issue) => issue.status !== closedIssueStatus)).toBe(true);
    }

    const firstPassTasks = await q<{ items: Array<{ id: number }>; total: number }>(manager, 'TASK_TRACKING', {
      projectId,
      page: 1,
      pageSize: 100,
      ids: response.body.firstPassRateThisWeek.taskIds.join(','),
    });
    expect(firstPassTasks.response.status).toBe(200);
    expect(firstPassTasks.body.items.map((task) => task.id)).toEqual(response.body.firstPassRateThisWeek.taskIds);

      const queueTasks = await q<{ items: Array<{ id: number }>; total: number }>(manager, 'TASK_TRACKING', {
        projectId,
        page: 1,
        pageSize: 100,
        ids: response.body.filters.inspectionQueueTasks.ids,
      });
      expect(queueTasks.response.status).toBe(200);
      expect(queueTasks.body.items.map((task) => task.id)).toEqual(response.body.queueTaskIds);

      const coordinatorMember = await db.selectFrom('project_member as member')
        .innerJoin('account as account', 'account.id', 'member.account_id')
        .select('account.phone as phone')
        .where('member.project_id', '=', projectKey)
        .where('member.role', '=', 'COORDINATOR')
        .where('member.valid_to', 'is', null)
        .orderBy('member.id')
        .executeTakeFirst();
      if (coordinatorMember) {
        const coordinator = await login(coordinatorMember.phone);
        const coordinatorMe = await q<{ projects: Array<{ id: number; areaIds: number[] }> }>(coordinator, 'ME');
        const coordinatorProject = coordinatorMe.body.projects.find((item) => item.id === projectId);
        expect(coordinatorProject).toBeDefined();
        const scopedOverview = await q<OverviewResponse>(coordinator, 'OVERVIEW', { projectId });
        const allAreasOverview = await q<OverviewResponse>(coordinator, 'OVERVIEW', { projectId, myAreasOnly: false });
        expect(scopedOverview.response.status).toBe(200);
        expect(allAreasOverview.response.status).toBe(200);
        expect(scopedOverview.body.completionByArea.every((area) => coordinatorProject?.areaIds.includes(area.areaId))).toBe(true);
        expect(allAreasOverview.body.totalTaskCount).toBe(response.body.totalTaskCount);
      }
  });
});
