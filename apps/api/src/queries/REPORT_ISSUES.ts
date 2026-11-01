import {
  ISSUE_CATEGORIES,
  ISSUE_CATEGORY_LABEL,
  ISSUE_LEVELS,
  ISSUE_LEVEL_LABEL,
  ISSUE_STATUSES,
  ISSUE_STATUS_LABEL,
  type IssueCategory,
  type IssueLevel,
  type IssueStatus,
  type TaskStatus,
} from '@vinacon/shared';
import { sql } from 'kysely';
import { ApiError } from '../db/errors';
import { db } from '../db/kysely';
import type { QueryHandler, QueryParsed } from './types';

type ReportParams = QueryParsed<'REPORT_ISSUES'>;
type IssueRow = {
  id: string | number;
  taskId: string | number;
  taskCode: string;
  taskName: string;
  taskStatus: string;
  areaId: string | number;
  areaCode: string;
  areaName: string;
  crewId: string | number | null;
  crewCode: string | null;
  crewName: string | null;
  category: IssueCategory;
  level: IssueLevel;
  status: IssueStatus;
  content: string;
  isBlocking: boolean;
  escalationCount: number | string;
  reporterName: string;
  handlerName: string;
  recordedAt: Date | string;
  handlerSince: Date | string;
  resolvedAt: Date | string | null;
  closedAt: Date | string | null;
};
type TaskRow = {
  taskId: string | number;
  taskCode: string;
  taskName: string;
  status: TaskStatus;
  areaCode: string;
  areaName: string;
  crewId: string | number | null;
  crewCode: string | null;
  crewName: string | null;
  isOverdue: boolean | null;
  effectiveDueDate: Date | string | null;
};
type DoneRow = {
  taskId: string | number;
  doneOn: string;
  effectiveDueDate: string;
};

export const REPORT_ISSUES: QueryHandler<'REPORT_ISSUES'> = async (ctx, params) => {
  const project = await db.selectFrom('project')
    .select('id')
    .where('id', '=', String(params.projectId))
    .executeTakeFirst();
  if (!project) throw new ApiError('NOT_FOUND', 'Không tìm thấy dự án');
  if (params.from > params.to) {
    throw new ApiError('VALIDATION', 'Ngày bắt đầu phải trước hoặc bằng ngày kết thúc');
  }

  const threshold = await db.selectFrom('project_threshold')
    .select('issue_resolve_hours as issueResolveHours')
    .where('project_id', '=', String(params.projectId))
    .executeTakeFirst();
  const thresholdHours = Number(threshold?.issueResolveHours ?? 48);
  const coordinatorAreaIds = ctx.actingRole === 'COORDINATOR'
    ? [...(ctx.projects.get(params.projectId)?.areaIds ?? [])]
    : null;
  if (coordinatorAreaIds !== null && (
    coordinatorAreaIds.length === 0
    || (params.areaId !== undefined && !coordinatorAreaIds.includes(params.areaId))
  )) return emptyReport();

  const rows = await selectIssueRows(params, coordinatorAreaIds) as IssueRow[];
  const categoryRows = buildCategoryRows(rows);
  const levelRows = buildLevelRows(rows);
  const statusRows = buildStatusRows(rows);
  const closedRows = rows.filter((row) => row.status === 'CLOSED' && row.closedAt !== null);
  const durations = closedRows.map((row) => Math.max(0, (timestamp(row.closedAt!) - timestamp(row.recordedAt)) / 3_600_000));
  const escalationRows = rows.filter((row) => Number(row.escalationCount) > 0);
  const overdueOpen = buildOverdueRows(rows, thresholdHours, new Date());
  const byLateTask = await buildLateTasks(rows, params);

  return {
    generatedAt: new Date().toISOString(),
    byCategory: countsByKey(categoryRows, 'category'),
    categoryRows,
    byLevel: countsByKey(levelRows, 'level'),
    levelRows,
    byStatus: countsByKey(statusRows, 'status'),
    statusRows,
    resolveHours: {
      avg: average(durations),
      max: maximum(durations),
      closedCount: closedRows.length,
      issueIds: ids(closedRows.map((row) => row.id)),
      taskIds: ids(closedRows.map((row) => row.taskId)),
    },
    escalationSummary: {
      totalEscalations: rows.reduce((sum, row) => sum + Number(row.escalationCount), 0),
      escalatedIssueCount: escalationRows.length,
      escalatedIssueIds: ids(escalationRows.map((row) => row.id)),
      escalatedTaskIds: ids(escalationRows.map((row) => row.taskId)),
    },
    overdueOpen,
    byLateTask,
  };
};

function selectIssueRows(params: ReportParams, coordinatorAreaIds: number[] | null) {
  let query = db.selectFrom('issue as issue')
    .innerJoin('task as task', 'task.id', 'issue.task_id')
    .innerJoin('area as area', 'area.id', 'task.area_id')
    .leftJoin('v_task_tracking as tracking', 'tracking.task_id', 'task.id')
    .leftJoin('crew as issueCrew', 'issueCrew.id', 'issue.crew_id')
    .leftJoin('crew as trackingCrew', 'trackingCrew.id', 'tracking.crew_id')
    .innerJoin('account as reporter', 'reporter.id', 'issue.reporter_id')
    .innerJoin('account as handler', 'handler.id', 'issue.handler_id')
    .select([
      'issue.id as id',
      'task.id as taskId',
      'task.code as taskCode',
      'task.name as taskName',
      'task.status as taskStatus',
      'task.area_id as areaId',
      'area.code as areaCode',
      'area.name as areaName',
      sql<string | number | null>`coalesce("issue"."crew_id", "tracking"."crew_id")`.as('crewId'),
      sql<string | null>`coalesce("issueCrew"."code", "trackingCrew"."code")`.as('crewCode'),
      sql<string | null>`coalesce("issueCrew"."name", "trackingCrew"."name")`.as('crewName'),
      'issue.category as category',
      'issue.level as level',
      'issue.status as status',
      'issue.content as content',
      'issue.is_blocking as isBlocking',
      'issue.escalation_count as escalationCount',
      'reporter.full_name as reporterName',
      'handler.full_name as handlerName',
      'issue.recorded_at as recordedAt',
      'issue.handler_since as handlerSince',
      'issue.resolved_at as resolvedAt',
      'issue.closed_at as closedAt',
    ])
    .where('task.project_id', '=', String(params.projectId))
    .where(sql<boolean>`(${sql.ref('issue.recorded_at')} AT TIME ZONE 'Asia/Ho_Chi_Minh')::date BETWEEN ${params.from}::date AND ${params.to}::date`);

  if (params.sectionId !== undefined) query = query.where('area.section_id', '=', String(params.sectionId));
  if (params.areaId !== undefined) query = query.where('task.area_id', '=', String(params.areaId));
  if (coordinatorAreaIds !== null) query = query.where('task.area_id', 'in', coordinatorAreaIds.map(String));
  if (params.crewId !== undefined) {
    query = query.where(sql<boolean>`coalesce("issue"."crew_id", "tracking"."crew_id") = ${String(params.crewId)}::bigint`);
  }
  if (params.workTypeId !== undefined) query = query.where('task.work_type_id', '=', String(params.workTypeId));
  if (params.category !== undefined) query = query.where('issue.category', '=', params.category);
  if (params.level !== undefined) query = query.where('issue.level', '=', params.level);
  if (params.status !== undefined) query = query.where('issue.status', '=', params.status);
  return query.orderBy('issue.recorded_at', 'desc').orderBy('issue.id', 'desc').execute();
}

function buildCategoryRows(rows: IssueRow[]) {
  return ISSUE_CATEGORIES.map((category) => {
    const matches = rows.filter((row) => row.category === category);
    return {
      category,
      label: ISSUE_CATEGORY_LABEL[category],
      count: matches.length,
      taskCount: uniqueCount(matches.map((row) => row.taskId)),
      issueIds: ids(matches.map((row) => row.id)),
      taskIds: ids(matches.map((row) => row.taskId)),
    };
  });
}

function buildLevelRows(rows: IssueRow[]) {
  return ISSUE_LEVELS.map((level) => {
    const matches = rows.filter((row) => row.level === level);
    return {
      level,
      label: ISSUE_LEVEL_LABEL[level],
      count: matches.length,
      escalationCount: matches.reduce((sum, row) => sum + Number(row.escalationCount), 0),
      taskCount: uniqueCount(matches.map((row) => row.taskId)),
      issueIds: ids(matches.map((row) => row.id)),
      taskIds: ids(matches.map((row) => row.taskId)),
    };
  });
}

function buildStatusRows(rows: IssueRow[]) {
  return ISSUE_STATUSES.map((status) => {
    const matches = rows.filter((row) => row.status === status);
    return {
      status,
      label: ISSUE_STATUS_LABEL[status],
      count: matches.length,
      taskCount: uniqueCount(matches.map((row) => row.taskId)),
      issueIds: ids(matches.map((row) => row.id)),
      taskIds: ids(matches.map((row) => row.taskId)),
    };
  });
}

function buildOverdueRows(rows: IssueRow[], thresholdHours: number, now: Date) {
  return rows.flatMap((row) => {
    if (row.status === 'CLOSED') return [];
    const since = row.status === 'RESOLVED' ? row.resolvedAt : row.handlerSince;
    if (since === null) return [];
    const elapsedHours = (now.getTime() - timestamp(since)) / 3_600_000;
    if (elapsedHours <= thresholdHours) return [];
    return [{
      issueId: Number(row.id),
      taskId: Number(row.taskId),
      taskCode: row.taskCode,
      taskName: row.taskName,
      areaId: Number(row.areaId),
      areaCode: row.areaCode,
      areaName: row.areaName,
      crewId: row.crewId === null ? null : Number(row.crewId),
      crewCode: row.crewCode,
      crewName: row.crewName,
      category: row.category,
      level: row.level,
      status: row.status,
      content: row.content,
      isBlocking: row.isBlocking,
      escalationCount: Number(row.escalationCount),
      reporterName: row.reporterName,
      handlerName: row.handlerName,
      recordedAt: formatTimestamp(row.recordedAt),
      handlerSince: formatTimestamp(row.handlerSince),
      resolvedAt: row.resolvedAt === null ? null : formatTimestamp(row.resolvedAt),
      waitHours: roundOne(Math.max(0, elapsedHours)),
      overdueHours: roundOne(Math.max(0, elapsedHours - thresholdHours)),
    }];
  }).sort((left, right) => right.waitHours - left.waitHours || left.issueId - right.issueId);
}

async function buildLateTasks(rows: IssueRow[], params: ReportParams) {
  const taskIds = ids(rows.map((row) => row.taskId));
  if (taskIds.length === 0) return [];

  const taskRows = await db.selectFrom('task as task')
    .innerJoin('area as area', 'area.id', 'task.area_id')
    .leftJoin('v_task_tracking as tracking', 'tracking.task_id', 'task.id')
    .leftJoin('crew as crew', 'crew.id', 'tracking.crew_id')
    .select([
      'task.id as taskId',
      'task.code as taskCode',
      'task.name as taskName',
      'task.status as status',
      'area.code as areaCode',
      'area.name as areaName',
      'tracking.crew_id as crewId',
      'crew.code as crewCode',
      'crew.name as crewName',
      'tracking.is_overdue as isOverdue',
      'tracking.effective_due_date as effectiveDueDate',
    ])
    .where('task.project_id', '=', String(params.projectId))
    .where('task.id', 'in', taskIds.map(String))
    .execute() as TaskRow[];
  const doneRows = await selectLateDoneRows(taskIds, params);
  const doneByTask = new Map(doneRows.map((row) => [Number(row.taskId), row]));
  const issuesByTask = new Map<number, IssueRow[]>();
  for (const row of rows) {
    const taskId = Number(row.taskId);
    const issues = issuesByTask.get(taskId) ?? [];
    issues.push(row);
    issuesByTask.set(taskId, issues);
  }

  return taskRows.flatMap((task) => {
    const taskId = Number(task.taskId);
    const done = doneByTask.get(taskId);
    const doneOn = done?.doneOn ?? null;
    const effectiveDueDate = done?.effectiveDueDate ?? (task.effectiveDueDate === null ? null : formatDate(task.effectiveDueDate));
    const isDoneLate = done !== undefined && doneOn !== null && effectiveDueDate !== null && doneOn > effectiveDueDate;
    const isOverdue = task.isOverdue === true;
    if (!isOverdue && !isDoneLate) return [];
    const taskIssues = issuesByTask.get(taskId) ?? [];
    const categories = ISSUE_CATEGORIES.filter((category) => taskIssues.some((issue) => issue.category === category));
    return [{
      taskId,
      taskCode: task.taskCode,
      taskName: task.taskName,
      status: task.status,
      areaCode: task.areaCode,
      areaName: task.areaName,
      crewId: task.crewId === null ? null : Number(task.crewId),
      crewCode: task.crewCode,
      crewName: task.crewName,
      effectiveDueDate,
      doneOn,
      isOverdue,
      isDoneLate,
      issueCount: taskIssues.length,
      openIssueCount: taskIssues.filter((issue) => issue.status !== 'CLOSED').length,
      blockingIssueCount: taskIssues.filter((issue) => issue.isBlocking && issue.status !== 'CLOSED').length,
      escalationCount: taskIssues.reduce((sum, issue) => sum + Number(issue.escalationCount), 0),
      categories,
      issueIds: ids(taskIssues.map((issue) => issue.id)),
      issues: taskIssues.map((issue) => ({
        issueId: Number(issue.id),
        category: issue.category,
        level: issue.level,
        status: issue.status,
        content: issue.content,
        isBlocking: issue.isBlocking,
        escalationCount: Number(issue.escalationCount),
        recordedAt: formatTimestamp(issue.recordedAt),
      })),
    }];
  }).sort((left, right) => left.effectiveDueDate?.localeCompare(right.effectiveDueDate ?? '') || left.taskCode.localeCompare(right.taskCode, 'vi'));
}

function selectLateDoneRows(taskIds: number[], params: ReportParams) {
  return db.selectFrom('task_status_history as history')
    .innerJoin('task as task', 'task.id', 'history.task_id')
    .select([
      'history.task_id as taskId',
      sql<string>`(coalesce("history"."device_time", "history"."changed_at") AT TIME ZONE 'Asia/Ho_Chi_Minh')::date::text`.as('doneOn'),
      sql<string>`(
        task_value_at("task"."id", 'due_date', coalesce("history"."device_time", "history"."changed_at"))::date
        + task_value_at("task"."id", 'suspended_days', coalesce("history"."device_time", "history"."changed_at"))::int
      )::text`.as('effectiveDueDate'),
    ])
    .distinctOn('history.task_id')
    .where('task.id', 'in', taskIds.map(String))
    .where('history.action', '=', 'REPORT_DONE')
    .where(sql<boolean>`(coalesce("history"."device_time", "history"."changed_at") AT TIME ZONE 'Asia/Ho_Chi_Minh')::date BETWEEN ${params.from}::date AND ${params.to}::date`)
    .where(sql<boolean>`NOT EXISTS (
      SELECT 1 FROM task_status_history AS withdrawn
       WHERE withdrawn.task_id = history.task_id AND withdrawn.id > history.id AND withdrawn.action = 'WITHDRAW_DONE'
         AND NOT EXISTS (
           SELECT 1 FROM task_status_history AS restored
            WHERE restored.task_id = history.task_id AND restored.id > history.id AND restored.id < withdrawn.id
              AND restored.from_status = 'CONSTRUCTION_DONE'
         )
    )`)
    .orderBy('history.task_id')
    .orderBy('history.id')
    .execute() as Promise<DoneRow[]>;
}

function countsByKey<K extends 'category' | 'level' | 'status', T extends Record<K, string> & { count: number }>(rows: T[], key: K) {
  return Object.fromEntries(rows.map((row) => [row[key], row.count]));
}

function emptyReport() {
  const categoryRows = buildCategoryRows([]);
  const levelRows = buildLevelRows([]);
  const statusRows = buildStatusRows([]);
  return {
    generatedAt: new Date().toISOString(),
    byCategory: countsByKey(categoryRows, 'category'), categoryRows,
    byLevel: countsByKey(levelRows, 'level'), levelRows,
    byStatus: countsByKey(statusRows, 'status'), statusRows,
    resolveHours: { avg: null, max: null, closedCount: 0, issueIds: [], taskIds: [] },
    escalationSummary: { totalEscalations: 0, escalatedIssueCount: 0, escalatedIssueIds: [], escalatedTaskIds: [] },
    overdueOpen: [],
    byLateTask: [],
  };
}

function ids(values: Array<string | number>): number[] {
  return [...new Set(values.map(Number))].sort((left, right) => left - right);
}

function uniqueCount(values: Array<string | number>): number {
  return new Set(values.map(Number)).size;
}

function timestamp(value: Date | string): number {
  return value instanceof Date ? value.getTime() : new Date(value).getTime();
}

function formatTimestamp(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : value;
}

function formatDate(value: Date | string): string {
  return value instanceof Date
    ? new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(value)
    : value.slice(0, 10);
}

function roundOne(value: number): number {
  return Math.round(value * 10) / 10;
}

function average(values: number[]): number | null {
  return values.length === 0 ? null : roundOne(values.reduce((sum, value) => sum + value, 0) / values.length);
}

function maximum(values: number[]): number | null {
  return values.length === 0 ? null : roundOne(Math.max(...values));
}
