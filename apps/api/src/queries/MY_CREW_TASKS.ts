import { CREW_CARD_NOTE, CREW_TASK_GROUPS, CREW_TASK_GROUP_STATUSES, EXCEPTION_STATUSES, PROCESSED_TASK_STATUSES, TASK_ACTION_RULES, type TaskCardDto, type TaskStatus } from '@vinacon/shared';
import { sql } from 'kysely';
import { db } from '../db/kysely';
import { loadCrewReportAvailability, loadWithdrawDoneAllowed } from '../services/task-actions';
import { loadTaskStartBlockers } from '../services/task-start-blockers';
import type { QueryHandler } from './types';

export const MY_CREW_TASKS: QueryHandler<'MY_CREW_TASKS'> = async (ctx, params) => {
  const crewIds = [...(ctx.projects.get(params.projectId)?.crewIds ?? [])];
  const view = params.view ?? 'ALL';
  const processedStatusValues = sql.join(PROCESSED_TASK_STATUSES.map((status) => sql.val(status)));
  const emptyResult = { items: [], total: 0, viewCounts: { open: 0, processed: 0, total: 0 } };
  if (crewIds.length === 0) return params.view === undefined ? [] : emptyResult;
  const projectActive = ctx.projects.get(params.projectId)?.status === 'ACTIVE';

  let countQuery = db
    .selectFrom('v_task_tracking as tracking')
    .innerJoin('task as task', 'task.id', 'tracking.task_id')
    .select([
      sql<number>`count(*) filter (where ${sql.ref('task.status')} not in (${processedStatusValues}))::int`.as('open'),
      sql<number>`count(*) filter (where ${sql.ref('task.status')} in (${processedStatusValues}))::int`.as('processed'),
      sql<number>`count(*)::int`.as('total'),
    ])
    .where('tracking.project_id', '=', String(params.projectId))
    .where('tracking.crew_id', 'in', crewIds.map(String));
  if (params.status !== undefined) countQuery = countQuery.where('task.status', '=', params.status);
  const count = await countQuery.executeTakeFirstOrThrow();
  const viewCounts = { open: Number(count.open), processed: Number(count.processed), total: Number(count.total) };
  const total = view === 'OPEN' ? viewCounts.open
    : view === 'PROCESSED' ? viewCounts.processed : viewCounts.total;

  let query = db
    .selectFrom('v_task_tracking as tracking')
    .innerJoin('task as task', 'task.id', 'tracking.task_id')
    .innerJoin('area as area', 'area.id', 'task.area_id')
    .leftJoin('crew as crew', 'crew.id', 'tracking.crew_id')
    .select([
      'task.id as id',
      'task.code as code',
      'task.name as name',
      'task.area_id as areaId',
      'area.code as areaCode',
      'area.name as areaName',
      'tracking.section_id as sectionId',
      'task.work_type_id as workTypeId',
      'tracking.crew_id as crewId',
      'crew.name as crewName',
      'task.status as status',
      'task.planned_start_date as plannedStartDate',
      'tracking.effective_due_date as effectiveDueDate',
      'task.due_date as dueDate',
      'task.suspended_days as suspendedDays',
      'task.progress_step as progressStep',
      'task.cumulative_quantity as cumulativeQuantity',
      'task.planned_quantity as plannedQuantity',
      'task.unit as unit',
      'tracking.is_due_soon as isDueSoon',
      'tracking.is_overdue as isOverdue',
      'tracking.open_blocking_issues as openBlockingIssues',
      'tracking.oldest_blocking_days as oldestBlockingDays',
      'tracking.oldest_blocking_content as oldestBlockingContent',
      'tracking.acceptance_overdue as acceptanceOverdue',
      'tracking.inspection_wait_overdue as inspectionWaitOverdue',
      'tracking.consecutive_fail_reached as consecutiveFailReached',
    ])
    .where('tracking.project_id', '=', String(params.projectId))
    .where('tracking.crew_id', 'in', crewIds.map(String));
  if (params.status !== undefined) query = query.where('task.status', '=', params.status);
  if (view === 'OPEN') query = query.where('task.status', 'not in', [...PROCESSED_TASK_STATUSES]);
  if (view === 'PROCESSED') query = query.where('task.status', 'in', [...PROCESSED_TASK_STATUSES]);

  const groupRanks = CREW_TASK_GROUPS.flatMap((group, index) =>
    CREW_TASK_GROUP_STATUSES[group].map((status) => sql`when ${status} then ${sql.lit(index)}`));
  const rows = await query
    .orderBy(sql<number>`case when ${sql.ref('task.status')} in (${processedStatusValues}) then 1 else 0 end`, 'asc')
    .orderBy(sql<Date | null>`case when ${sql.ref('task.status')} in (${processedStatusValues}) then coalesce((
      select max(history.changed_at) from vinacon.task_status_history history
      where history.task_id = ${sql.ref('task.id')} and history.to_status = ${sql.ref('task.status')}
    ), ${sql.ref('task.updated_at')}) end`, 'desc')
    .orderBy(sql<number>`case ${sql.ref('task.status')} ${sql.join(groupRanks, sql` `)} else ${sql.lit(CREW_TASK_GROUPS.length)} end`, 'asc')
    .orderBy('tracking.effective_due_date', 'asc')
    .orderBy('task.code', 'asc')
    .orderBy('task.id', 'asc')
    .execute();
  if (rows.length === 0) return params.view === undefined ? [] : { items: [], total, viewCounts };

  const taskIds = rows.map((row) => String(row.id));
    const crewReportAvailability = await loadCrewReportAvailability(db, taskIds);
    const withdrawDoneAllowedTaskIds = await loadWithdrawDoneAllowed(db, taskIds);
    const startBlockerRows = await Promise.all(rows
      .filter((row) => row.status === 'ACCEPTED')
      .map(async (row) => [String(row.id), await loadTaskStartBlockers(db, Number(row.id))] as const));
    const startBlockersByTask = new Map(startBlockerRows);
    const [defects, suspensions, pendingReviews, beforePoints, beforeRequests, exceptions] = await Promise.all([
    db
      .selectFrom('inspection as inspection')
      .innerJoin('criterion_result as result', 'result.inspection_id', 'inspection.id')
      .innerJoin('inspection_criterion as criterion', 'criterion.id', 'result.criterion_id')
      .select([
        'inspection.task_id as taskId',
        'inspection.id as inspectionId',
        'criterion.content as criterion',
        'result.defect_description as description',
      ])
      .where('inspection.task_id', 'in', taskIds)
      .where('inspection.conclusion', '=', 'FAIL')
      .where('inspection.apply_status', '!=', 'NOT_APPLIED')
      .where('result.result', '=', 'FAIL')
      .orderBy('inspection.recorded_at', 'desc')
      .orderBy('inspection.id', 'desc')
      .orderBy('criterion.sort_order', 'asc')
      .execute(),
    db
      .selectFrom('task_status_history')
      .select(['task_id as taskId', 'reason'])
      .where('task_id', 'in', taskIds)
      .where('action', '=', 'SUSPEND')
      .orderBy('id', 'desc')
      .execute(),
    db.selectFrom('review_request')
      .select('task_id as taskId')
      .where('task_id', 'in', taskIds)
      .where('status', '=', 'PENDING')
      .execute(),
      db.selectFrom('task as task')
        .innerJoin('inspection_point as point', 'point.version_id', 'task.catalog_version_id')
        .select([
          'task.id as taskId',
          'point.id as pointId',
          sql<string | null>`latest_conclusion("task"."id", "point"."id")`.as('latestConclusion'),
        ])
        .where('task.id', 'in', taskIds)
        .where('point.timing', '=', 'BEFORE')
        .execute(),
      db.selectFrom('inspection_request')
        .select(['task_id as taskId', 'inspection_point_id as pointId', 'status'])
        .where('task_id', 'in', taskIds)
        .where('request_type', '=', 'BEFORE')
        .where('status', 'in', ['WAITING', 'ON_HOLD'])
        .execute(),
      db.selectFrom('start_exception as exception')
        .innerJoin('crew_assignment as assignment', 'assignment.id', 'exception.assignment_id')
        .select(['exception.task_id as taskId', 'exception.status as status'])
        .where('exception.task_id', 'in', taskIds)
        .where('assignment.revoked_at', 'is', null)
        .orderBy('exception.requested_at', 'desc')
        .orderBy('exception.id', 'desc')
        .execute(),
  ]);
  const pendingReviewTaskIds = new Set(pendingReviews.map((request) => String(request.taskId)));
    const exceptionStatusByTask = new Map<string, TaskCardDto['exceptionStatus']>();
    for (const exception of exceptions) {
      const key = String(exception.taskId);
      if (!exceptionStatusByTask.has(key)) exceptionStatusByTask.set(key, exception.status as NonNullable<TaskCardDto['exceptionStatus']>);
    }
    const pendingExceptionTaskIds = new Set(exceptions.filter((exception) => exception.status === EXCEPTION_STATUSES[0]).map((exception) => String(exception.taskId)));
    const openBeforeRequestKeys = new Set(beforeRequests.map((request) => `${request.taskId}:${request.pointId}`));

  const defectByTask = new Map<string, NonNullable<TaskCardDto['firstDefect']>>();
  for (const defect of defects) {
    const key = String(defect.taskId);
    if (!defectByTask.has(key)) {
      defectByTask.set(key, {
        inspectionId: Number(defect.inspectionId),
        criterion: defect.criterion,
        description: defect.description ?? '',
      });
    }
  }
  const suspendReasonByTask = new Map<string, string>();
  for (const suspension of suspensions) {
    const key = String(suspension.taskId);
    if (suspension.reason && !suspendReasonByTask.has(key)) suspendReasonByTask.set(key, suspension.reason);
  }

  const items = rows.map((row): TaskCardDto => {
    const status = row.status as TaskStatus;
    const id = Number(row.id);
    const attention: TaskCardDto['warnings']['attention'] = [];
    if (row.acceptanceOverdue) attention.push('ACCEPTANCE_OVERDUE');
    if (row.inspectionWaitOverdue) attention.push('INSPECTION_WAIT_OVERDUE');
    if (row.consecutiveFailReached) attention.push('CONSECUTIVE_FAIL');
      const hasRequestableBeforePoint = beforePoints.some((point) =>
        String(point.taskId) === String(id)
        && point.latestConclusion !== 'PASS'
        && !openBeforeRequestKeys.has(`${point.taskId}:${point.pointId}`),
      );
      const hasWaitingBeforeRequest = beforeRequests.some((request) =>
        String(request.taskId) === String(id) && request.status === 'WAITING',
      );
      const actions = PROCESSED_TASK_STATUSES.some((processedStatus) => processedStatus === status) ? [] : TASK_ACTION_RULES
            .filter((rule) => ['ACCEPT', 'START', 'UPDATE_PROGRESS', 'REPORT_DONE', 'REPORT_FIXED', 'VIEW_DEFECTS', 'WITHDRAW_DONE', 'SUBMIT_REPORT', 'REVIEW_REQUEST', 'REVIEW_WITHDRAW', 'CHECKLIST', 'REQUEST_INSPECTION', 'WITHDRAW_INSPECTION_REQUEST', 'EXCEPTION_REQUEST', 'EXCEPTION_WITHDRAW', 'WRITE_LOG', 'CREATE_ISSUE'].includes(rule.action)
        && rule.roles.includes('CREW_LEADER')
        && rule.channels.includes('MOBILE')
        && rule.statuses.includes(status))
      .filter((rule) => !rule.visibleIf?.includes('NO_PENDING_REVIEW') || !pendingReviewTaskIds.has(String(id)))
      .filter((rule) => !rule.visibleIf?.includes('HAS_PENDING_REVIEW') || pendingReviewTaskIds.has(String(id)))
        .filter((rule) => !rule.visibleIf?.includes('NO_PENDING_EXCEPTION') || !pendingExceptionTaskIds.has(String(id)))
        .filter((rule) => !rule.visibleIf?.includes('HAS_PENDING_EXCEPTION') || pendingExceptionTaskIds.has(String(id)))
        .filter((rule) => !rule.visibleIf?.includes('HAS_REQUESTABLE_BEFORE_POINT') || hasRequestableBeforePoint)
        .filter((rule) => !rule.visibleIf?.includes('HAS_WAITING_BEFORE_REQUEST') || hasWaitingBeforeRequest)
        .filter((rule) => !rule.visibleIf?.includes('CREW_STILL_PRESENT') || crewReportAvailability.crewStillPresent.has(String(id)))
        .filter((rule) => !rule.visibleIf?.includes('WITHDRAW_DONE_ALLOWED') || withdrawDoneAllowedTaskIds.has(String(id)))
        .map((rule) => {
          const blockers = rule.action === 'START' ? startBlockersByTask.get(String(id)) ?? [] : [];
          const ready = rule.action !== 'START' || blockers.length === 0;
          return {
            action: rule.action,
            label: rule.label,
            command: rule.command,
            screen: rule.screen ?? null,
            primary: Boolean(rule.primary),
            enabled: projectActive && ready,
            disabledReason: !projectActive
              ? 'Chỉ thao tác khi dự án Đang thực hiện.'
              : !ready ? `Còn ${blockers.length} điều kiện chưa đủ` : null,
            blockers,
          };
        });

    return {
      id,
      code: row.code,
      name: row.name,
      areaId: Number(row.areaId),
      areaCode: row.areaCode,
      areaName: row.areaName,
      sectionId: Number(row.sectionId),
      workTypeId: Number(row.workTypeId),
      crewId: row.crewId === null ? null : Number(row.crewId),
      crewName: row.crewName,
      status,
      exceptionStatus: exceptionStatusByTask.get(String(id)) ?? null,
      plannedStartDate: formatDate(row.plannedStartDate),
      effectiveDueDate: formatDate(row.effectiveDueDate ?? row.dueDate),
      dueDate: formatDate(row.dueDate),
      suspendedDays: Number(row.suspendedDays),
      progressStep: row.progressStep as TaskCardDto['progressStep'],
      cumulativeQuantity: Number(row.cumulativeQuantity),
      plannedQuantity: row.plannedQuantity === null ? null : Number(row.plannedQuantity),
      unit: row.unit,
      warnings: {
        dueSoon: Boolean(row.isDueSoon),
        overdue: Boolean(row.isOverdue),
        blockingIssue: Number(row.openBlockingIssues ?? 0) > 0
          ? { content: row.oldestBlockingContent ?? '', daysOpen: Number(row.oldestBlockingDays ?? 0) }
          : null,
        attention,
      },
      firstDefect: status === 'REWORK_REQUIRED' ? defectByTask.get(String(row.id)) ?? null : null,
      suspendReason: status === 'SUSPENDED' ? suspendReasonByTask.get(String(row.id)) ?? null : null,
      cardNote: CREW_CARD_NOTE[status] ?? null,
      actions,
    };
  });
  return params.view === undefined ? items : { items, total, viewCounts };
};

function formatDate(value: Date | string): string {
  return value instanceof Date ? value.toISOString().slice(0, 10) : value.slice(0, 10);
}
