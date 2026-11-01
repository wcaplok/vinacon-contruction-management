import {
  PROGRESS_STEP_LABEL,
  TASK_STATUSES,
  TASK_STATUS_LABEL,
  type ProgressStep,
  type TaskStatus,
} from '@vinacon/shared';
import { sql } from 'kysely';
import { ApiError } from '../db/errors';
import { db } from '../db/kysely';
import type { QueryHandler, QueryParsed } from './types';

type ReportParams = QueryParsed<'REPORT_PROGRESS'>;
type TaskFilter = {
  projectId: number;
  sectionId?: number;
  areaId?: number;
  crewId?: number;
  workTypeId?: number;
  ids: string;
};
type PpcTaskRow = {
  taskId: string | number;
  effectiveDueDate: string | Date;
  doneOn: string | Date | null;
};
type DoneRow = {
  taskId: string | number;
  doneAt: string | Date;
  doneOn: string | Date;
  effectiveDueAtDone: string | Date;
};
type TaskStatusRow = {
  taskId: string | number;
  status: string;
  effectiveDueDate: string | Date;
};

export const REPORT_PROGRESS: QueryHandler<'REPORT_PROGRESS'> = async (ctx, params) => {
  const project = await db.selectFrom('project')
    .select('id')
    .where('id', '=', String(params.projectId))
    .executeTakeFirst();
  if (!project) throw new ApiError('NOT_FOUND', 'Không tìm thấy dự án');
  if (params.from > params.to) {
    throw new ApiError('VALIDATION', 'Ngày bắt đầu phải trước hoặc bằng ngày kết thúc');
  }

  const coordinatorAreaIds = ctx.actingRole === 'COORDINATOR'
    ? [...(ctx.projects.get(params.projectId)?.areaIds ?? [])]
    : null;
  if (coordinatorAreaIds !== null && params.areaId !== undefined && !coordinatorAreaIds.includes(params.areaId)) {
    return params.period === 'DAY' ? emptyDay(params) : emptyPeriod(params);
  }

  if (params.period === 'DAY') return reportDay(params, coordinatorAreaIds);
  return reportPeriod(params, coordinatorAreaIds);
};

async function reportDay(params: ReportParams, coordinatorAreaIds: number[] | null) {
  const filter = taskFilter(params, coordinatorAreaIds);
  const day = params.from;
  const statusChangeRows = await db.selectFrom('task_status_history as history')
    .innerJoin('task as task', 'task.id', 'history.task_id')
    .innerJoin('area as area', 'area.id', 'task.area_id')
    .select(['task.id as taskId', 'history.action as action', 'history.to_status as status'])
    .where(filter)
    .where(sql<boolean>`(coalesce(${sql.ref('history.device_time')}, ${sql.ref('history.changed_at')}) AT TIME ZONE 'Asia/Ho_Chi_Minh')::date = ${day}::date`)
    .execute();

  const progressRows = await db.selectFrom('progress_update as progress')
    .innerJoin('task as task', 'task.id', 'progress.task_id')
    .innerJoin('area as area', 'area.id', 'task.area_id')
    .innerJoin('account as recorder', 'recorder.id', 'progress.recorded_by')
    .select([
      'progress.id as id', 'task.id as taskId', 'task.code as taskCode', 'task.name as taskName',
      'progress.step as step', 'progress.quantity_today as quantityToday', 'progress.recorded_at as recordedAt',
      'recorder.full_name as recordedByName',
    ])
    .where(filter)
    .where('progress.is_applied', '=', true)
    .where(sql<boolean>`(${sql.ref('progress.recorded_at')} AT TIME ZONE 'Asia/Ho_Chi_Minh')::date = ${day}::date`)
    .orderBy('progress.recorded_at', 'desc')
    .orderBy('progress.id', 'desc')
    .execute();

  const logRows = await db.selectFrom('daily_log as log')
    .innerJoin('task as task', 'task.id', 'log.task_id')
    .innerJoin('area as area', 'area.id', 'task.area_id')
    .innerJoin('account as recorder', 'recorder.id', 'log.recorded_by')
    .leftJoin('progress_update as progress', 'progress.id', 'log.progress_update_id')
    .select([
      'log.id as id', 'task.id as taskId', 'task.code as taskCode', 'task.name as taskName',
      'log.content as content', 'log.worker_count as workerCount', 'log.recorded_at as recordedAt',
      'recorder.full_name as recordedByName',
    ])
    .where(filter)
    .where('log.log_date', '=', sql<Date>`${day}::date`)
    .where(sql<boolean>`("log"."progress_update_id" IS NULL OR "progress"."is_applied" = true)`)
    .orderBy('log.recorded_at', 'desc')
    .orderBy('log.id', 'desc')
    .execute();

  const issueRows = await db.selectFrom('issue as issue')
    .innerJoin('task as task', 'task.id', 'issue.task_id')
    .innerJoin('area as area', 'area.id', 'task.area_id')
    .select([
      'issue.id as id', 'task.id as taskId', 'task.code as taskCode', 'task.name as taskName',
      'issue.category as category', 'issue.content as content', 'issue.recorded_at as recordedAt',
    ])
    .where(filter)
    .where(sql<boolean>`(${sql.ref('issue.recorded_at')} AT TIME ZONE 'Asia/Ho_Chi_Minh')::date = ${day}::date`)
    .orderBy('issue.recorded_at', 'desc')
    .orderBy('issue.id', 'desc')
    .execute();

  const inspectionRows = await db.selectFrom('inspection as inspection')
    .innerJoin('task as task', 'task.id', 'inspection.task_id')
    .innerJoin('area as area', 'area.id', 'task.area_id')
    .innerJoin('inspection_point as point', 'point.id', 'inspection.inspection_point_id')
    .select([
      'inspection.id as id', 'task.id as taskId', 'task.code as taskCode', 'task.name as taskName',
      'point.name as pointName', 'inspection.conclusion as conclusion', 'inspection.recorded_at as recordedAt',
    ])
    .where(filter)
    .where('inspection.apply_status', '!=', 'NOT_APPLIED')
    .where(sql<boolean>`(${sql.ref('inspection.recorded_at')} AT TIME ZONE 'Asia/Ho_Chi_Minh')::date = ${day}::date`)
    .orderBy('inspection.recorded_at', 'desc')
    .orderBy('inspection.id', 'desc')
    .execute();

  const activeTaskIds = new Set<number>();
  const statusChangesByTask = countByTask(statusChangeRows, activeTaskIds);
  const progressCountByTask = countByTask(progressRows, activeTaskIds);
  const logsCountByTask = countByTask(logRows, activeTaskIds);
  const issueCountByTask = countByTask(issueRows, activeTaskIds);
  const inspectionsCountByTask = countByTask(inspectionRows, activeTaskIds);
  const taskIds = [...activeTaskIds];
  const taskRows = taskIds.length === 0 ? [] : await db.selectFrom('task as task')
    .innerJoin('area as area', 'area.id', 'task.area_id')
    .innerJoin('work_type as workType', 'workType.id', 'task.work_type_id')
    .leftJoin('v_task_tracking as tracking', 'tracking.task_id', 'task.id')
    .leftJoin('crew as crew', 'crew.id', 'tracking.crew_id')
    .select([
      'task.id as taskId', 'task.code as code', 'task.name as name', 'task.status as status',
      'area.code as areaCode', 'area.name as areaName', 'workType.name as workTypeName',
      'crew.code as crewCode', 'crew.name as crewName', 'task.progress_step as progressStep',
      'task.cumulative_quantity as cumulativeQuantity', 'task.planned_quantity as plannedQuantity', 'task.unit as unit',
    ])
    .where(filter)
    .where('task.id', 'in', taskIds.map(String))
    .orderBy('task.code')
    .execute();

  const latestProgress = latestByTask(progressRows);
  const latestLog = latestByTask(logRows);
  const latestIssue = latestByTask(issueRows);
  const activeTasks = taskRows.map((row) => {
    const taskId = Number(row.taskId);
    const progress = latestProgress.get(taskId);
    const log = latestLog.get(taskId);
    const issue = latestIssue.get(taskId);
    const step = progress?.step as ProgressStep | undefined;
    const quantity = progress?.quantityToday === null || progress?.quantityToday === undefined ? null : Number(progress.quantityToday);
    const plannedQuantity = row.plannedQuantity === null ? null : Number(row.plannedQuantity);
    const unit = row.unit;
    return {
      taskId,
      code: row.code,
      name: row.name,
      status: row.status as TaskStatus,
      areaCode: row.areaCode,
      areaName: row.areaName,
      crewCode: row.crewCode ?? null,
      crewName: row.crewName ?? null,
      workTypeName: row.workTypeName,
      progressStep: step ?? null,
      progressSummary: step
        ? `${PROGRESS_STEP_LABEL[step]}${quantity === null ? '' : ` · ${formatNumber(quantity)}${unit ? ` ${unit}` : ''}`}`
        : 'Chưa có',
      cumulativeQuantity: Number(row.cumulativeQuantity),
      plannedQuantity,
      unit,
      dailyLogSummary: log?.content ?? 'Chưa có',
      issueSummary: issue?.content ?? 'Chưa có',
      statusChangeCount: statusChangesByTask.get(taskId) ?? 0,
      progressUpdateCount: progressCountByTask.get(taskId) ?? 0,
      dailyLogCount: logsCountByTask.get(taskId) ?? 0,
      issueCount: issueCountByTask.get(taskId) ?? 0,
      inspectionCount: inspectionsCountByTask.get(taskId) ?? 0,
    };
  });

  const activeIds = activeTasks.map((row) => row.taskId);
  return {
    period: 'DAY',
    date: day,
    generatedAt: new Date().toISOString(),
    summary: {
      activeTaskCount: activeTasks.length,
      progressUpdateCount: progressRows.length,
      dailyLogCount: logRows.length,
      issueCount: issueRows.length,
      inspectionCount: inspectionRows.length,
    },
    activeTasks,
    activeTaskIds: activeIds,
    progressUpdates: progressRows.map((row) => ({
      id: Number(row.id), taskId: Number(row.taskId), taskCode: row.taskCode, taskName: row.taskName,
      step: row.step as ProgressStep, stepLabel: PROGRESS_STEP_LABEL[row.step as ProgressStep],
      quantityToday: row.quantityToday === null ? null : Number(row.quantityToday),
      recordedAt: formatDateTime(row.recordedAt), recordedByName: row.recordedByName,
    })),
    dailyLogs: logRows.map((row) => ({
      id: Number(row.id), taskId: Number(row.taskId), taskCode: row.taskCode, taskName: row.taskName,
      content: row.content, workerCount: row.workerCount === null ? null : Number(row.workerCount),
      recordedAt: formatDateTime(row.recordedAt), recordedByName: row.recordedByName,
    })),
    issuesCreated: issueRows.map((row) => ({
      id: Number(row.id), taskId: Number(row.taskId), taskCode: row.taskCode, taskName: row.taskName,
      category: row.category, content: row.content, recordedAt: formatDateTime(row.recordedAt),
    })),
    inspectionsRecorded: inspectionRows.map((row) => ({
      id: Number(row.id), taskId: Number(row.taskId), taskCode: row.taskCode, taskName: row.taskName,
      pointName: row.pointName, conclusion: row.conclusion, recordedAt: formatDateTime(row.recordedAt),
    })),
    filters: { activeTasks: makeTaskFilter(params, activeIds) },
  };
}

async function reportPeriod(params: ReportParams, coordinatorAreaIds: number[] | null) {
  const areaIds = await getPpcAreaIds(params, coordinatorAreaIds);
  const filter = taskFilter(params, coordinatorAreaIds);
  const weekStarts = getWeekStarts(params.from, params.to);
  const weeklyPpc = await Promise.all(weekStarts.map((weekStart) => loadWeeklyPpc(params, coordinatorAreaIds, areaIds, weekStart)));
  const ppcSummary = weeklyPpc.reduce((summary, week) => ({
    planned: summary.planned + week.planned,
    doneOnTime: summary.doneOnTime + week.doneOnTime,
  }), { planned: 0, doneOnTime: 0 });
  const ppcPercent = ppcSummary.planned === 0 ? null : roundOne(100 * ppcSummary.doneOnTime / ppcSummary.planned);

  const completedStatus = TASK_STATUSES.find((status) => TASK_STATUS_LABEL[status] === 'Hoàn tất');
  const cancelledStatus = TASK_STATUSES.find((status) => TASK_STATUS_LABEL[status] === 'Đã hủy');
  if (!completedStatus || !cancelledStatus) throw new Error('Thiếu trạng thái Công việc trong labels.ts');
  const periodEnd = sql<Date>`(((${params.to}::date + 1)::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh') - interval '1 microsecond')`;
  const taskStatusRows = await db.selectFrom('task as task')
    .innerJoin('area as area', 'area.id', 'task.area_id')
    .select([
      'task.id as taskId',
      sql<string>`task_value_at("task"."id", 'status', ${periodEnd})`.as('status'),
      sql<string>`(task_value_at("task"."id", 'due_date', ${periodEnd})::date + task_value_at("task"."id", 'suspended_days', ${periodEnd})::int)::text`.as('effectiveDueDate'),
    ])
    .where(filter)
    .where(sql<boolean>`"task"."created_at" <= ${periodEnd}`)
    .execute();

  const tasksByStatus = Object.fromEntries(TASK_STATUSES.map((status) => [status, 0])) as Record<TaskStatus, number>;
  const statusTaskIds = Object.fromEntries(TASK_STATUSES.map((status) => [status, [] as number[]])) as Record<TaskStatus, number[]>;
  const statusByTaskId = new Map<number, TaskStatus>();
  const effectiveDueByTaskId = new Map<number, string>();
  const overdueAtEndTaskIds: number[] = [];
  for (const row of taskStatusRows) {
    const taskId = Number(row.taskId);
    const status = TASK_STATUSES.find((candidate) => candidate === row.status);
    if (!status) continue;
    tasksByStatus[status] += 1;
    statusTaskIds[status].push(taskId);
    statusByTaskId.set(taskId, status);
    effectiveDueByTaskId.set(taskId, formatDate(row.effectiveDueDate));
    if (status !== completedStatus && status !== cancelledStatus && formatDate(row.effectiveDueDate) < params.to) {
      overdueAtEndTaskIds.push(taskId);
    }
  }

  const doneRows = await loadDoneRows(params, coordinatorAreaIds, cancelledStatus);
  const doneOnTime = doneRows.filter((row) => formatDate(row.doneOn) <= formatDate(row.effectiveDueAtDone));
  const doneLate = doneRows.filter((row) => formatDate(row.doneOn) > formatDate(row.effectiveDueAtDone));
  const doneCount = doneOnTime.length + doneLate.length;
  const onTimeRate = doneCount === 0 ? null : roundOne(100 * doneOnTime.length / doneCount);

  const dueTaskOccurrences = weeklyPpc.flatMap((week) => week.taskRows.map((row) => ({ ...row, weekStart: week.weekStart })));
  const dueTaskIds = [...new Set(dueTaskOccurrences.map((row) => row.taskId))];
  const dueTaskInfo = dueTaskIds.length === 0 ? [] : await db.selectFrom('task as task')
    .innerJoin('area as area', 'area.id', 'task.area_id')
    .leftJoin('v_task_tracking as tracking', 'tracking.task_id', 'task.id')
    .leftJoin('crew as crew', 'crew.id', 'tracking.crew_id')
    .select([
      'task.id as taskId', 'task.code as code', 'task.name as name', 'crew.code as crewCode', 'crew.name as crewName',
    ])
    .where(filter)
    .where('task.id', 'in', dueTaskIds.map(String))
    .execute();
  const dueTaskInfoById = new Map(dueTaskInfo.map((row) => [Number(row.taskId), row]));
  const dueTasks = dueTaskOccurrences.map((row) => {
    const task = dueTaskInfoById.get(row.taskId);
    return {
      taskId: row.taskId,
      code: task?.code ?? '',
      name: task?.name ?? '',
      crewCode: task?.crewCode ?? null,
      crewName: task?.crewName ?? null,
      weekStart: row.weekStart,
      effectiveDueDate: row.effectiveDueDate,
      doneOn: row.doneOn,
      result: row.doneOn === null ? 'PENDING' : formatDate(row.doneOn) <= row.effectiveDueDate ? 'ON_TIME' : 'LATE',
      status: statusByTaskId.get(row.taskId) ?? null,
      statusLabel: statusByTaskId.has(row.taskId) ? TASK_STATUS_LABEL[statusByTaskId.get(row.taskId)!] : 'Chưa có',
    };
  }).sort((left, right) => left.effectiveDueDate.localeCompare(right.effectiveDueDate) || left.code.localeCompare(right.code));

  const filterForIds = (ids: number[]) => makeTaskFilter(params, ids);
  const tasksByStatusFilters = Object.fromEntries(TASK_STATUSES.map((status) => [status, filterForIds(statusTaskIds[status])])) as Record<TaskStatus, TaskFilter>;
  const plannedTaskIds = [...new Set(weeklyPpc.flatMap((week) => week.plannedTaskIds))];
  const onTimeTaskIds = doneOnTime.map((row) => Number(row.taskId));
  const lateTaskIds = doneLate.map((row) => Number(row.taskId));

  return {
    period: params.period,
    from: params.from,
    to: params.to,
    generatedAt: new Date().toISOString(),
    tasksByStatus,
    statusTaskIds,
    weeklyPpc: weeklyPpc.map(({ taskRows: _taskRows, ...week }) => week),
    ppcSummary: { ...ppcSummary, ppcPercent },
    doneOnTimeCount: onTimeTaskIds.length,
    doneOnTimeTaskIds: onTimeTaskIds,
    doneOnTimeFilter: filterForIds(onTimeTaskIds),
    doneLateCount: lateTaskIds.length,
    doneLateTaskIds: lateTaskIds,
    doneLateFilter: filterForIds(lateTaskIds),
    onTimeRate,
    overdueAtEndCount: overdueAtEndTaskIds.length,
    overdueAtEndTaskIds,
    overdueAtEndFilter: filterForIds(overdueAtEndTaskIds),
    dueTaskCount: plannedTaskIds.length,
    dueTaskIds: plannedTaskIds,
    dueTasks,
    filters: { tasksByStatus: tasksByStatusFilters },
  };
}

async function loadWeeklyPpc(
  params: ReportParams,
  coordinatorAreaIds: number[] | null,
  ppcAreaIds: number[] | null,
  weekStart: string,
) {
  const weekEnd = addDays(weekStart, 6);
  const areaIds = ppcAreaIds === null ? [null] : ppcAreaIds;
  const aggregates = await Promise.all(areaIds.map(async (areaId) => {
    const result = await sql<{ planned: number | string; doneOnTime: number | string; ppcPercent: number | string | null }>`
      SELECT planned, done_on_time AS "doneOnTime", ppc_percent AS "ppcPercent"
        FROM ppc(${params.projectId}, ${weekStart}::date, ${areaId}::bigint,
                 ${params.crewId ?? null}::bigint, ${params.workTypeId ?? null}::bigint)
    `.execute(db);
    return result.rows[0];
  }));
  const planned = aggregates.reduce((sum, row) => sum + Number(row?.planned ?? 0), 0);
  const doneOnTime = aggregates.reduce((sum, row) => sum + Number(row?.doneOnTime ?? 0), 0);
  const filter = taskFilter(params, coordinatorAreaIds);
  const idRows = await sql<PpcTaskRow>`
    WITH wk AS (
      SELECT ${weekStart}::date AS d0, (${weekStart}::date + 6) AS d1,
             (${weekStart}::date::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh') AS ts0
    ), base AS (
      SELECT task.id,
             task_value_at(task.id, 'due_date', wk.ts0)::date
               + task_value_at(task.id, 'suspended_days', wk.ts0)::int AS due_at_start,
             wk.d0, wk.d1
        FROM task AS task
        INNER JOIN area AS area ON area.id = task.area_id, wk
       WHERE ${filter}
         AND task.status <> 'CANCELLED'
    ), paused AS (
      SELECT base.id,
             coalesce(sum(greatest(0,
               least(coalesce((history_end.changed_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date, vn_today()), base.d1 + 1)
               - greatest((history.changed_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date, base.d0)
             )) FILTER (WHERE history.id IS NOT NULL), 0) AS days
        FROM base
        LEFT JOIN task_status_history AS history ON history.task_id = base.id AND history.action = 'SUSPEND'
        LEFT JOIN LATERAL (
          SELECT later.changed_at
            FROM task_status_history AS later
           WHERE later.task_id = base.id AND later.id > history.id AND later.from_status = 'SUSPENDED'
           ORDER BY later.id
           LIMIT 1
        ) AS history_end ON true
       GROUP BY base.id
    ), due AS (
      SELECT base.id, (base.due_at_start + paused.days::int) AS due_used, base.d0, base.d1
        FROM base INNER JOIN paused ON paused.id = base.id
    ), done AS (
      SELECT DISTINCT ON (history.task_id)
             history.task_id,
             (coalesce(history.device_time, history.changed_at) AT TIME ZONE 'Asia/Ho_Chi_Minh')::date AS done_on
        FROM task_status_history AS history
       WHERE history.action = 'REPORT_DONE'
         AND NOT EXISTS (
           SELECT 1 FROM task_status_history AS withdrawn
            WHERE withdrawn.task_id = history.task_id AND withdrawn.id > history.id AND withdrawn.action = 'WITHDRAW_DONE'
              AND NOT EXISTS (
                SELECT 1 FROM task_status_history AS restored
                 WHERE restored.task_id = history.task_id AND restored.id > history.id AND restored.id < withdrawn.id
                   AND restored.from_status = 'CONSTRUCTION_DONE'
              )
         )
       ORDER BY history.task_id, history.id
    )
    SELECT due.id AS "taskId", due.due_used::text AS "effectiveDueDate", done.done_on::text AS "doneOn"
      FROM due LEFT JOIN done ON done.task_id = due.id
     WHERE due.due_used BETWEEN due.d0 AND due.d1
     ORDER BY due.due_used, due.id
  `.execute(db);
  const taskRows = idRows.rows.map((row) => ({
    taskId: Number(row.taskId),
    effectiveDueDate: formatDate(row.effectiveDueDate),
    doneOn: row.doneOn === null ? null : formatDate(row.doneOn),
  }));
  const plannedTaskIds = taskRows.map((row) => row.taskId);
  const doneOnTimeTaskIds = taskRows.filter((row) => row.doneOn !== null && row.doneOn <= row.effectiveDueDate).map((row) => row.taskId);
  const missedTaskIds = taskRows.filter((row) => !doneOnTimeTaskIds.includes(row.taskId)).map((row) => row.taskId);
  const idPpcPercent = planned === 0 ? null : roundOne(100 * doneOnTime / planned);
  return {
    weekStart,
    weekEnd,
    planned,
    doneOnTime,
    missed: planned - doneOnTime,
    ppcPercent: idPpcPercent,
    plannedTaskIds,
    doneOnTimeTaskIds,
    missedTaskIds,
    filter: {
      planned: makeTaskFilter(params, plannedTaskIds),
      doneOnTime: makeTaskFilter(params, doneOnTimeTaskIds),
      missed: makeTaskFilter(params, missedTaskIds),
    },
    taskRows,
  };
}

async function loadDoneRows(params: ReportParams, coordinatorAreaIds: number[] | null, cancelledStatus: TaskStatus): Promise<DoneRow[]> {
  const filter = taskFilter(params, coordinatorAreaIds);
  const result = await sql<DoneRow>`
    SELECT DISTINCT ON (history.task_id)
           history.task_id AS "taskId",
           coalesce(history.device_time, history.changed_at) AS "doneAt",
           (coalesce(history.device_time, history.changed_at) AT TIME ZONE 'Asia/Ho_Chi_Minh')::date AS "doneOn",
           (task_value_at(task.id, 'due_date', coalesce(history.device_time, history.changed_at))::date
             + task_value_at(task.id, 'suspended_days', coalesce(history.device_time, history.changed_at))::int)::text AS "effectiveDueAtDone"
      FROM task_status_history AS history
      INNER JOIN task AS task ON task.id = history.task_id
      INNER JOIN area AS area ON area.id = task.area_id
     WHERE history.action = 'REPORT_DONE'
       AND task.status <> ${cancelledStatus}
       AND ${filter}
       AND (coalesce(history.device_time, history.changed_at) AT TIME ZONE 'Asia/Ho_Chi_Minh')::date BETWEEN ${params.from}::date AND ${params.to}::date
       AND NOT EXISTS (
         SELECT 1 FROM task_status_history AS withdrawn
          WHERE withdrawn.task_id = history.task_id AND withdrawn.id > history.id AND withdrawn.action = 'WITHDRAW_DONE'
            AND NOT EXISTS (
              SELECT 1 FROM task_status_history AS restored
               WHERE restored.task_id = history.task_id AND restored.id > history.id AND restored.id < withdrawn.id
                 AND restored.from_status = 'CONSTRUCTION_DONE'
            )
       )
     ORDER BY history.task_id, history.id
  `.execute(db);
  return result.rows;
}

async function getPpcAreaIds(params: ReportParams, coordinatorAreaIds: number[] | null): Promise<number[] | null> {
  if (params.sectionId === undefined && coordinatorAreaIds === null) {
    return params.areaId === undefined ? null : [params.areaId];
  }
  let query = db.selectFrom('area')
    .select('id')
    .where('project_id', '=', String(params.projectId));
  if (params.sectionId !== undefined) query = query.where('section_id', '=', String(params.sectionId));
  if (coordinatorAreaIds !== null) {
    if (coordinatorAreaIds.length === 0) return [];
    query = query.where('id', 'in', coordinatorAreaIds.map(String));
  }
  if (params.areaId !== undefined) query = query.where('id', '=', String(params.areaId));
  const rows = await query.orderBy('id').execute();
  return rows.map((row) => Number(row.id));
}

function taskFilter(params: ReportParams, coordinatorAreaIds: number[] | null) {
  const conditions = [sql<boolean>`"task"."project_id" = ${String(params.projectId)}`];
  if (params.sectionId !== undefined) conditions.push(sql<boolean>`"area"."section_id" = ${String(params.sectionId)}`);
  if (params.areaId !== undefined) conditions.push(sql<boolean>`"task"."area_id" = ${String(params.areaId)}`);
  if (coordinatorAreaIds !== null) {
    conditions.push(coordinatorAreaIds.length === 0
      ? sql<boolean>`false`
      : sql<boolean>`"task"."area_id" IN (${sql.join(coordinatorAreaIds.map((id) => sql`${String(id)}`))})`);
  }
  if (params.workTypeId !== undefined) conditions.push(sql<boolean>`"task"."work_type_id" = ${String(params.workTypeId)}`);
  if (params.crewId !== undefined) {
    conditions.push(sql<boolean>`(
      SELECT assignment.crew_id FROM crew_assignment AS assignment
       WHERE assignment.task_id = task.id
       ORDER BY assignment.assigned_at DESC, assignment.id DESC
       LIMIT 1
    ) = ${String(params.crewId)}`);
  }
  return sql<boolean>`${sql.join(conditions, sql` AND `)}`;
}

function makeTaskFilter(params: ReportParams, ids: number[]): TaskFilter {
  return {
    projectId: params.projectId,
    ...(params.sectionId === undefined ? {} : { sectionId: params.sectionId }),
    ...(params.areaId === undefined ? {} : { areaId: params.areaId }),
    ...(params.crewId === undefined ? {} : { crewId: params.crewId }),
    ...(params.workTypeId === undefined ? {} : { workTypeId: params.workTypeId }),
    ids: ids.join(','),
  };
}

function countByTask<T extends { taskId: string | number }>(rows: T[], taskIds: Set<number>): Map<number, number> {
  const result = new Map<number, number>();
  for (const row of rows) {
    const taskId = Number(row.taskId);
    taskIds.add(taskId);
    result.set(taskId, (result.get(taskId) ?? 0) + 1);
  }
  return result;
}

function latestByTask<T extends { taskId: string | number }>(rows: T[]): Map<number, T> {
  const result = new Map<number, T>();
  for (const row of rows) {
    const taskId = Number(row.taskId);
    if (!result.has(taskId)) result.set(taskId, row);
  }
  return result;
}

function getWeekStarts(from: string, to: string): string[] {
  const first = mondayOf(from);
  const last = mondayOf(to);
  const starts: string[] = [];
  for (let week = first; week <= last; week = addDays(week, 7)) starts.push(week);
  return starts;
}

function mondayOf(day: string): string {
  const date = new Date(`${day}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
  return date.toISOString().slice(0, 10);
}

function addDays(day: string, days: number): string {
  const date = new Date(`${day}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function emptyDay(params: ReportParams) {
  return {
    period: 'DAY', date: params.from, generatedAt: new Date().toISOString(),
    summary: { activeTaskCount: 0, progressUpdateCount: 0, dailyLogCount: 0, issueCount: 0, inspectionCount: 0 },
    activeTasks: [], activeTaskIds: [], progressUpdates: [], dailyLogs: [], issuesCreated: [], inspectionsRecorded: [],
    filters: { activeTasks: makeTaskFilter(params, []) },
  };
}

function emptyPeriod(params: ReportParams) {
  const weeks = getWeekStarts(params.from, params.to).map((weekStart) => ({
    weekStart,
    weekEnd: addDays(weekStart, 6),
    planned: 0,
    doneOnTime: 0,
    missed: 0,
    ppcPercent: null,
    plannedTaskIds: [] as number[],
    doneOnTimeTaskIds: [] as number[],
    missedTaskIds: [] as number[],
    filter: { planned: makeTaskFilter(params, []), doneOnTime: makeTaskFilter(params, []), missed: makeTaskFilter(params, []) },
  }));
  const tasksByStatus = Object.fromEntries(TASK_STATUSES.map((status) => [status, 0])) as Record<TaskStatus, number>;
  const statusTaskIds = Object.fromEntries(TASK_STATUSES.map((status) => [status, [] as number[]])) as Record<TaskStatus, number[]>;
  const taskFilters = Object.fromEntries(TASK_STATUSES.map((status) => [status, makeTaskFilter(params, [])])) as Record<TaskStatus, TaskFilter>;
  return {
    period: params.period, from: params.from, to: params.to, generatedAt: new Date().toISOString(),
    tasksByStatus, statusTaskIds, weeklyPpc: weeks, ppcSummary: { planned: 0, doneOnTime: 0, ppcPercent: null },
    doneOnTimeCount: 0, doneOnTimeTaskIds: [], doneOnTimeFilter: makeTaskFilter(params, []),
    doneLateCount: 0, doneLateTaskIds: [], doneLateFilter: makeTaskFilter(params, []), onTimeRate: null,
    overdueAtEndCount: 0, overdueAtEndTaskIds: [], overdueAtEndFilter: makeTaskFilter(params, []),
    dueTaskCount: 0, dueTaskIds: [], dueTasks: [], filters: { tasksByStatus: taskFilters },
  };
}

function formatDate(value: Date | string): string {
  return value instanceof Date
    ? new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(value)
    : value.slice(0, 10);
}

function formatDateTime(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : value;
}

function formatNumber(value: number): string {
  return new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 }).format(value);
}

function roundOne(value: number): number {
  return Math.round(value * 10) / 10;
}
