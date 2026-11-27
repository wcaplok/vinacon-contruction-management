import {
  BEHIND_THRESHOLD,
  APPLY_STATUSES,
  BLOCKER_KINDS,
  CHECKLIST_GROUP_LABEL,
  CATALOG_STATUSES,
  CONCLUSIONS,
  CONCLUSION_LABEL,
  CREW_REPORTED_TASK_STATUS,
  EXCEPTION_STATUSES,
  INSPECTION_REQUEST_STATUSES,
  INSPECTION_REQUEST_TYPES,
  ISSUE_LEVELS,
  PROGRESS_STEPS,
  REVIEW_STATUSES,
  ISSUE_STATUS_LABEL,
  ISSUE_STATUSES,
  UPCOMING_DAYS,
  POINT_TIMINGS,
  TASK_STATUSES,
  TASK_STATUS_LABEL,
  type TaskHealthReasonType,
  type TaskTrackingReasonFilter,
  type Channel,
  type ChecklistGroup,
  type IssueCategory,
  type ProgressStep,
  type IssueLevel,
  type Role,
  type TaskStatus,
} from '@vinacon/shared';
import { sql, type RawBuilder } from 'kysely';
import { ApiError } from '../db/errors';
import { db } from '../db/kysely';
import type { QueryHandler, QueryParsed } from './types';

type TaskFilter = {
  projectId: number;
  sectionId?: number;
  areaId?: number;
  myAreasOnly?: boolean;
  status?: TaskStatus;
  warning?: TaskWarningFilter;
  ids?: string;
};

type TaskWarningFilter = 'DUE_SOON' | 'OVERDUE' | 'BEHIND' | 'BLOCKING_ISSUE' | 'ATTENTION';

type IssueFilter = { projectId: number; level?: IssueLevel; ids: string };
type QueueFilter = { projectId: number; areaId?: number; requestIds: string };
type HealthReason = {
  type: TaskHealthReasonType;
  category?: IssueCategory;
  content?: string;
  openDays?: number;
  handlerName?: string | null;
  waitHours?: number;
  checklistGroups?: string[];
  reworkCount?: number;
  criterion?: string | null;
};
type TaskHealthRow = {
  taskId: string;
  code: string;
  name: string;
  status: string;
  progressStep: ProgressStep | null;
  areaId: string;
  areaCode: string;
  areaName: string;
  sectionId: string;
  sectionCode: string;
  sectionName: string;
  workTypeId: string;
  workTypeCode: string;
  workTypeName: string;
  crewId: string | null;
  crewName: string | null;
  plannedStartDate: Date | string;
  dueDate: Date | string;
  effectiveDueDate: Date | string;
  cumulativeQuantity: string | number;
  plannedQuantity: string | number | null;
  unit: string | null;
  actualPercent: number | string | null;
  plannedPercent: number | string | null;
  progressLabel: 'OVERDUE' | 'BEHIND' | 'DUE_SOON' | 'ON_TRACK';
  lateStart: boolean;
  isStale: boolean;
  reworkCount: number;
  needsAttention: boolean;
  blocker: { category: IssueCategory; content: string; openDays: number; handlerName: string | null } | null;
  exceptionPending: boolean;
  preInspectionPendingCount: number;
  predecessorPendingCount: number;
  checklistGroups: string[];
  waitingHours: number | string | null;
  latestFailCriterion: string | null;
  lastProgressAt: Date | string | null;
  isOverdue: boolean;
  isDueSoon: boolean;
  acceptanceOverdue: boolean;
  consecutiveFailReached: boolean;
  inspectionWaitOverdue: boolean;
  requestPending: boolean;
};
type ActionCandidateRow = {
  type: string;
  objectType: string;
  objectId: string;
  taskId: string | null;
  code: string | null;
  name: string | null;
  waitingHours: string | number | null;
  overThreshold: boolean;
};
type RoleActionCandidateRow = ActionCandidateRow & { role: Role };
type BlockingIssueRow = { issueId: string; taskId: string };
type CrewMetricRow = {
  crewId: string;
  crewCode: string;
  crewName: string;
  holding: number | string;
  inProgress: number | string;
  behindOrOverdue: number | string;
  openIssues: number | string;
  failsLast7Days: number | string;
  lastProgressAt: Date | string | null;
  taskIds: string[];
};
type QualityRow = {
  failsThisWeek: number | string;
  inspectionId: string | null;
  taskId: string | null;
  code: string | null;
  name: string | null;
  crewId: string | null;
  crewName: string | null;
  criterion: string | null;
  recordedAt: Date | string | null;
  mostFailCrewId: string | null;
  mostFailCrewName: string | null;
  mostFailCount: number | string | null;
};

const [STATUS_UNASSIGNED, STATUS_AWAITING_ACCEPTANCE, STATUS_ACCEPTED, STATUS_IN_PROGRESS,
  STATUS_CONSTRUCTION_DONE, STATUS_REWORK_REQUIRED, STATUS_PASSED, STATUS_CREW_REPORTED,
  STATUS_COMPLETED, STATUS_SUSPENDED, STATUS_CANCELLED] = TASK_STATUSES;
const IN_PROGRESS_STATUSES: TaskStatus[] = [STATUS_IN_PROGRESS, STATUS_REWORK_REQUIRED];
const NOT_STARTED_STATUSES: TaskStatus[] = [STATUS_UNASSIGNED, STATUS_AWAITING_ACCEPTANCE, STATUS_ACCEPTED];
const CONSTRUCTED_STATUSES: TaskStatus[] = [STATUS_CONSTRUCTION_DONE, STATUS_PASSED, STATUS_CREW_REPORTED, STATUS_COMPLETED];
const PASSED_STATUSES: TaskStatus[] = [STATUS_PASSED, STATUS_CREW_REPORTED, STATUS_COMPLETED];

export const OVERVIEW = (async (ctx, params) => {
  const project = await db.selectFrom('project')
    .select('id')
    .where('id', '=', String(params.projectId))
    .executeTakeFirst();
  if (!project) throw new ApiError('NOT_FOUND', 'Không tìm thấy dự án');

  const projectRoles = ctx.projects.get(params.projectId)?.roles ?? new Set<Role>();
  const overviewRoles = [...projectRoles].filter((role): role is Extract<Role, 'PROJECT_MANAGER' | 'COORDINATOR' | 'QC'> =>
    role === 'PROJECT_MANAGER' || role === 'COORDINATOR' || role === 'QC');
  if (overviewRoles.length === 0 && ctx.actingRole && ['PROJECT_MANAGER', 'COORDINATOR', 'QC'].includes(ctx.actingRole)) {
    overviewRoles.push(ctx.actingRole as Extract<Role, 'PROJECT_MANAGER' | 'COORDINATOR' | 'QC'>);
  }
  const isManager = overviewRoles.includes('PROJECT_MANAGER');
  const hasCoordinator = overviewRoles.includes('COORDINATOR');
  const coordinatorScoped = hasCoordinator && !isManager && params.myAreasOnly !== false;
  const coordinatorAreaIds = coordinatorScoped
    ? [...(ctx.projects.get(params.projectId)?.areaIds ?? [])]
    : null;
  const coordinatorActionAreaIds = hasCoordinator
    ? [...(ctx.projects.get(params.projectId)?.areaIds ?? [])]
    : null;
  const baseTaskFilter: TaskFilter = {
    projectId: params.projectId,
    ...(params.sectionId === undefined ? {} : { sectionId: params.sectionId }),
    ...(params.areaId === undefined ? {} : { areaId: params.areaId }),
    ...(params.warning === undefined ? {} : { warning: params.warning }),
    ...(ctx.actingRole === 'COORDINATOR' ? { myAreasOnly: coordinatorScoped } : {}),
  };
  const now = new Date().toISOString();
  const week = getVietnameseWeek();

  if (coordinatorAreaIds?.length === 0) {
    return emptyOverview(baseTaskFilter, now, week, ctx.actingRole);
  }

  const cancelledStatus = taskStatusForLabel('Đã hủy');
  const completedStatus = taskStatusForLabel('Hoàn tất');
  const closedIssueStatus = issueStatusForLabel('Đã đóng');
  const resolvedIssueStatus = issueStatusForLabel('Đã xử lý');
  const activeIssueStatuses = ISSUE_STATUSES.filter((status) => status !== closedIssueStatus && status !== resolvedIssueStatus);
  const openIssueStatuses = ISSUE_STATUSES.filter((status) => status !== closedIssueStatus);
  const passedConclusion = CONCLUSIONS.find((conclusion) => CONCLUSION_LABEL[conclusion] === 'Đạt');
  if (!passedConclusion) throw new Error('Thiếu nhãn kết luận Đạt');

  const [taskStatusRows, areaRows, overdueTaskRows, issueRows, areaIssueRows, overdueIssueRows, queue, firstPass, healthResult, blockingIssueResult, actionResult, crewResult, qualityResult] = await Promise.all([
    makeTaskStatusQuery(params, coordinatorAreaIds).execute(),
    makeAreaQuery(params, coordinatorAreaIds, cancelledStatus, completedStatus).execute(),
    makeOverdueTaskQuery(params, coordinatorAreaIds).execute(),
    makeIssueLevelQuery(params, coordinatorAreaIds, openIssueStatuses, activeIssueStatuses, resolvedIssueStatus).execute(),
    makeAreaIssueQuery(params, coordinatorAreaIds, closedIssueStatus).execute(),
    makeOverdueIssueQuery(params, coordinatorAreaIds, activeIssueStatuses, resolvedIssueStatus).execute(),
    makeQueueQuery(params, coordinatorAreaIds).executeTakeFirstOrThrow(),
    makeFirstPassQuery(params, coordinatorAreaIds, passedConclusion).executeTakeFirstOrThrow(),
    makeTaskHealthQuery(params, coordinatorAreaIds),
    makeBlockingIssueQuery(params, coordinatorAreaIds),
    Promise.all(overviewRoles.map(async (role) => {
      const roleAreaIds = role === 'COORDINATOR' ? coordinatorActionAreaIds : null;
      const result = await makeActionCandidateQuery(role, ctx.channel, ctx.accountId, params, roleAreaIds);
      return result.rows.map((row): RoleActionCandidateRow => ({ ...row, role }));
    })),
    makeCrewMetricQuery(params, coordinatorAreaIds),
    makeQualityQuery(params, coordinatorAreaIds, week),
  ]);
  const healthRows = healthResult.rows;
  const blockingIssueRows = blockingIssueResult.rows;
  const actionRows = actionResult.flat();
  const crewRows = crewResult.rows;
  const qualityRows = qualityResult.rows;
  const healthTasks = healthRows.map((row) => makeHealthTask(row, baseTaskFilter));

  const tasksByStatus = Object.fromEntries(TASK_STATUSES.map((status) => [status, 0])) as Record<TaskStatus, number>;
  for (const row of taskStatusRows) {
    if (TASK_STATUSES.includes(row.status as TaskStatus)) tasksByStatus[row.status as TaskStatus] = Number(row.count);
  }

  const openIssuesByLevel = Object.fromEntries(ISSUE_LEVELS.map((level) => [level, 0])) as Record<IssueLevel, number>;
  const overdueIssuesByLevel = Object.fromEntries(ISSUE_LEVELS.map((level) => [level, 0])) as Record<IssueLevel, number>;
  const openIssueIdsByLevel = Object.fromEntries(ISSUE_LEVELS.map((level) => [level, [] as number[]])) as Record<IssueLevel, number[]>;
  const openIssueTaskIdsByLevel = Object.fromEntries(ISSUE_LEVELS.map((level) => [level, [] as number[]])) as Record<IssueLevel, number[]>;
  const overdueIssueIdsByLevel = Object.fromEntries(ISSUE_LEVELS.map((level) => [level, [] as number[]])) as Record<IssueLevel, number[]>;
  const overdueIssueTaskIdsByLevel = Object.fromEntries(ISSUE_LEVELS.map((level) => [level, [] as number[]])) as Record<IssueLevel, number[]>;
  for (const row of issueRows) {
    if (!ISSUE_LEVELS.includes(row.level as IssueLevel)) continue;
    const level = row.level as IssueLevel;
    openIssuesByLevel[level] = Number(row.openCount);
    overdueIssuesByLevel[level] = Number(row.overdueCount);
    openIssueIdsByLevel[level] = toNumbers(row.issueIds);
    openIssueTaskIdsByLevel[level] = toNumbers(row.taskIds);
    overdueIssueIdsByLevel[level] = toNumbers(row.overdueIssueIds);
    overdueIssueTaskIdsByLevel[level] = toNumbers(row.overdueTaskIds);
  }

  const openIssueIdsByArea = new Map<number, number[]>();
  const openIssueTaskIdsByArea = new Map<number, number[]>();
  for (const row of areaIssueRows) {
    openIssueIdsByArea.set(Number(row.areaId), toNumbers(row.issueIds));
    openIssueTaskIdsByArea.set(Number(row.areaId), toNumbers(row.taskIds));
  }
  const completionByArea = areaRows.map((row) => {
    const areaId = Number(row.areaId);
    const sectionId = Number(row.sectionId);
    const completedCount = Number(row.completedCount);
    const totalActiveCount = Number(row.totalActiveCount);
    const cancelledCount = Number(row.cancelledCount);
    const activeTaskIds = toNumbers(row.activeTaskIds);
    const completedTaskIds = toNumbers(row.completedTaskIds);
    const openIssueIds = openIssueIdsByArea.get(areaId) ?? [];
    return {
      areaId,
      sectionId,
      areaCode: row.areaCode,
      areaName: row.areaName,
      sectionCode: row.sectionCode,
      sectionName: row.sectionName,
      completedCount,
      totalActiveCount,
      cancelledCount,
      completionRate: totalActiveCount > 0 ? Number(((100 * completedCount) / totalActiveCount).toFixed(1)) : null,
      openIssueCount: openIssueIds.length,
      activeTaskIds,
      completedTaskIds,
      openIssueIds,
      openIssueTaskIds: openIssueTaskIdsByArea.get(areaId) ?? [],
      filter: {
        activeTasks: { ...baseTaskFilter, ids: activeTaskIds.join(',') },
        completedTasks: { ...baseTaskFilter, sectionId, areaId, status: completedStatus, ids: completedTaskIds.join(',') },
        openIssues: { projectId: params.projectId, ids: openIssueIds.join(',') },
      },
    };
  });

  const overdueTaskIds = toNumbersFromSingleRows(overdueTaskRows, 'taskId');
  const overdueIssueIds = overdueIssueRows.map((row) => Number(row.issueId));
  const overdueIssueTaskIds = overdueIssueRows.map((row) => Number(row.taskId));
  const queueRequestIds = toNumbers(queue.requestIds);
  const queueTaskIds = toNumbers(queue.taskIds);
  const firstPassTaskIds = toNumbers(firstPass.taskIds);
  const totalCount = Number(firstPass.totalCount);
  const passedCount = Number(firstPass.passedCount);
  const rate = totalCount > 0 ? Number(((100 * passedCount) / totalCount).toFixed(1)) : null;
  const overdueIssues = overdueIssueIds.length;
  const filters = createFilters(baseTaskFilter, openIssueIdsByLevel, overdueTaskIds, overdueIssueIds, queueRequestIds, queueTaskIds, firstPassTaskIds);
  const strippedBehind = healthTasks.filter((task) => task.progressLabel === 'BEHIND'
    && (task.lateStart || (task.plannedPercent !== null && task.actualPercent !== null
      && task.plannedPercent - task.actualPercent >= BEHIND_THRESHOLD)));
  const inProgressTasks = healthTasks.filter((task) => IN_PROGRESS_STATUSES.includes(task.status as TaskStatus));
  const suspendedTasks = healthTasks.filter((task) => task.status === STATUS_SUSPENDED);
  const actions = groupActions(actionRows, params.projectId);
  if (hasCoordinator) {
    const unknownRows = healthTasks.filter((task) => task.reason?.type === 'UNKNOWN'
      && (coordinatorActionAreaIds === null || coordinatorActionAreaIds.includes(task.areaId)));
    if (unknownRows.length > 0) actions.push(makeTaskAction('UNKNOWN_REASON', unknownRows, params.projectId, 'COORDINATOR'));
  }
  const activeDays = getVietnameseToday();
  const upcomingTasks = healthTasks.filter((task) => {
    const untilStart = dayDifference(activeDays, task.plannedStartDate);
    if (untilStart < 0 || untilStart > UPCOMING_DAYS) return false;
    if (ctx.actingRole === 'QC') return task.preInspectionPendingCount > 0;
    return getUpcomingMissing(task).length > 0;
  });
  const readyForInspection = ctx.actingRole === 'QC'
    ? healthTasks.filter((task) => task.status === STATUS_IN_PROGRESS && (task.progressStep === PROGRESS_STEPS[2] || task.progressStep === PROGRESS_STEPS[3]))
    : undefined;
  const behindTasks = ctx.actingRole === 'COORDINATOR'
    ? healthTasks.filter((task) => IN_PROGRESS_STATUSES.includes(task.status as TaskStatus)
      || (NOT_STARTED_STATUSES.includes(task.status as TaskStatus) && task.progressLabel !== 'ON_TRACK'))
    : healthTasks.filter((task) => task.progressLabel === 'OVERDUE' || task.progressLabel === 'BEHIND' || task.needsAttention);
  behindTasks.sort(compareTaskSeverity);
  readyForInspection?.sort((left, right) => left.effectiveDueDate.localeCompare(right.effectiveDueDate) || left.code.localeCompare(right.code));
  const areaGrid = ctx.actingRole === 'PROJECT_MANAGER' || ctx.actingRole === 'COORDINATOR'
    ? buildAreaGrid(areaRows, healthTasks, params.projectId)
    : undefined;
  const quantities = ctx.actingRole === 'PROJECT_MANAGER' || ctx.actingRole === 'COORDINATOR'
    ? buildQuantities(healthTasks, params.projectId)
    : undefined;
  const crews = ctx.actingRole === 'PROJECT_MANAGER' || ctx.actingRole === 'COORDINATOR'
    ? crewRows.map((row) => ({
      crewId: Number(row.crewId),
      crewCode: row.crewCode,
      crewName: row.crewName,
      holding: Number(row.holding),
      inProgress: Number(row.inProgress),
      behindOrOverdue: Number(row.behindOrOverdue),
      openIssues: Number(row.openIssues),
      failsLast7Days: Number(row.failsLast7Days),
      lastProgressAt: row.lastProgressAt === null ? null : pgDateTime(row.lastProgressAt),
      taskIds: toNumbers(row.taskIds),
      filter: { ...baseTaskFilter, ids: row.taskIds.join(',') },
    }))
    : undefined;

  return {
    generatedAt: now,
    tasksByStatus,
    totalTaskCount: Object.values(tasksByStatus).reduce((sum, count) => sum + count, 0),
    cancelledTaskCount: tasksByStatus[cancelledStatus],
    completionByArea,
    overdueCount: overdueTaskIds.length,
    overdueTaskIds,
    openIssuesByLevel,
    openIssueIdsByLevel,
    openIssueTaskIdsByLevel,
    overdueIssuesByLevel,
    overdueIssueIdsByLevel,
    overdueIssueTaskIdsByLevel,
    overdueIssues,
    overdueIssueIds,
    overdueIssueTaskIds,
    queueCount: Number(queue.count),
    longestWaitHours: queue.longestWaitHours === null ? null : Number(queue.longestWaitHours),
    queueRequestIds,
    queueTaskIds,
    firstPassRateThisWeek: {
      rate,
      passedCount,
      totalCount,
      taskIds: firstPassTaskIds,
      weekStart: week.start,
      weekEnd: week.end,
    },
    strip: {
      inProgress: { count: inProgressTasks.length, taskIds: inProgressTasks.map((task) => task.taskId), filter: { ...baseTaskFilter, ids: inProgressTasks.map((task) => task.taskId).join(',') } },
      behind: { count: strippedBehind.length, lateStartCount: strippedBehind.filter((task) => task.lateStart).length, taskIds: strippedBehind.map((task) => task.taskId), filter: { ...baseTaskFilter, ids: strippedBehind.map((task) => task.taskId).join(',') } },
      overdue: { count: overdueTaskIds.length, taskIds: overdueTaskIds, filter: filters.overdueTasks },
      blockingIssues: { count: blockingIssueRows.length, overdueIssues, issueIds: toNumbersFromSingleRows(blockingIssueRows, 'issueId'), taskIds: toNumbersFromSingleRows(blockingIssueRows, 'taskId'), filter: { projectId: params.projectId, ids: blockingIssueRows.map((row) => row.issueId).join(',') } },
      inspectionQueue: { count: Number(queue.count), longestWaitHours: queue.longestWaitHours === null ? null : Number(queue.longestWaitHours), requestIds: queueRequestIds, taskIds: queueTaskIds, filter: filters.inspectionQueue },
      suspended: { count: suspendedTasks.length, taskIds: suspendedTasks.map((task) => task.taskId), filter: { ...baseTaskFilter, status: taskStatusForLabel('Tạm dừng'), ids: suspendedTasks.map((task) => task.taskId).join(',') } },
    },
    actions,
    ...(ctx.actingRole === 'QC' ? {} : { behindTasks }),
    ...(readyForInspection === undefined ? {} : { readyForInspection }),
    upcoming: upcomingTasks.map((task) => ({
      ...task,
      missing: ctx.actingRole === 'QC' ? ['PRE_INSPECTION_PENDING'] : getUpcomingMissing(task),
      filter: { ...baseTaskFilter, ids: String(task.taskId) },
    })),
    ...(areaGrid === undefined ? {} : { areaGrid }),
    ...(quantities === undefined ? {} : { quantities }),
    ...(crews === undefined ? {} : { crews }),
    quality: {
      firstPassRateThisWeek: { rate, passedCount, totalCount, taskIds: firstPassTaskIds, weekStart: week.start, weekEnd: week.end },
      failsThisWeek: Number(qualityRows[0]?.failsThisWeek ?? 0),
      consecutiveFailTasks: healthTasks.filter((task) => task.consecutiveFailReached).map((task) => task.taskId),
      ...(ctx.actingRole === 'QC' ? {
        recentFails: qualityRows.filter((row) => row.inspectionId !== null).map((row) => ({
          taskId: Number(row.taskId),
          code: row.code,
          name: row.name,
          crewId: row.crewId === null ? null : Number(row.crewId),
          crewName: row.crewName,
          criterion: row.criterion,
          inspectionId: Number(row.inspectionId),
          recordedAt: pgDateTime(row.recordedAt!),
          filter: { projectId: params.projectId, inspectionIds: [Number(row.inspectionId)] },
        })),
        crewWithMostFails: qualityRows.find((row) => row.mostFailCrewId !== null) ? {
          crewId: Number(qualityRows.find((row) => row.mostFailCrewId !== null)!.mostFailCrewId),
          crewName: qualityRows.find((row) => row.mostFailCrewId !== null)!.mostFailCrewName,
          count: Number(qualityRows.find((row) => row.mostFailCrewId !== null)!.mostFailCount),
        } : null,
      } : {}),
    },
    filters,
  };

  function makeTaskStatusQuery(queryParams: QueryParsed<'OVERVIEW'>, areaIds: number[] | null) {
    let query = db.selectFrom('task')
      .innerJoin('area as area', 'area.id', 'task.area_id')
      .select(['task.status as status', (eb) => eb.fn.countAll().as('count')])
      .where('task.project_id', '=', String(queryParams.projectId));
    if (queryParams.sectionId !== undefined) query = query.where('area.section_id', '=', String(queryParams.sectionId));
    if (queryParams.areaId !== undefined) query = query.where('task.area_id', '=', String(queryParams.areaId));
    if (areaIds !== null) query = query.where('task.area_id', 'in', areaIds.map(String));
    if (queryParams.warning !== undefined) query = query.where(taskWarningCondition(queryParams.warning));
    return query.groupBy('task.status');
  }
}) satisfies QueryHandler<'OVERVIEW'>;

function makeTaskHealthQuery(params: { projectId: number; sectionId?: number; areaId?: number; warning?: TaskWarningFilter }, areaIds: number[] | null, taskIds?: readonly string[]) {
  const conditions = [
    sql`health.project_id = ${String(params.projectId)}`,
    sql`health.status <> ${STATUS_CANCELLED}`,
  ];
  if (params.sectionId !== undefined) conditions.push(sql`area.section_id = ${String(params.sectionId)}`);
  if (params.areaId !== undefined) conditions.push(sql`health.area_id = ${String(params.areaId)}`);
  if (params.warning === 'BEHIND') conditions.push(sql`health.progress_label = 'BEHIND'`);
  else if (params.warning !== undefined) conditions.push(trackingWarningCondition(params.warning, 'tracking'));
  if (taskIds !== undefined) conditions.push(taskIds.length === 0
    ? sql`false`
    : sql`health.task_id in (${sql.join(taskIds.map((id) => sql.val(id)))})`);
  if (areaIds !== null) conditions.push(areaIds.length === 0
    ? sql`false`
    : sql`health.area_id in (${sql.join(areaIds.map((id) => sql.val(String(id))))})`);

  return sql<TaskHealthRow>`
    SELECT health.task_id::text AS "taskId",
           health.code,
           health.name,
           health.status,
           health.progress_step AS "progressStep",
           health.area_id::text AS "areaId",
           area.code AS "areaCode",
           area.name AS "areaName",
           section.id::text AS "sectionId",
           section.code AS "sectionCode",
           section.name AS "sectionName",
           health.work_type_id::text AS "workTypeId",
           work_type.code AS "workTypeCode",
           work_type.name AS "workTypeName",
           health.crew_id::text AS "crewId",
           crew.name AS "crewName",
           health.planned_start_date AS "plannedStartDate",
           health.due_date AS "dueDate",
           health.effective_due_date AS "effectiveDueDate",
           health.cumulative_quantity AS "cumulativeQuantity",
           health.planned_quantity AS "plannedQuantity",
           health.unit,
           health.actual_percent AS "actualPercent",
           health.planned_percent AS "plannedPercent",
           health.progress_label AS "progressLabel",
           health.late_start AS "lateStart",
           health.is_stale AS "isStale",
           health.rework_count AS "reworkCount",
           health.needs_attention AS "needsAttention",
           health.is_overdue AS "isOverdue",
           health.is_due_soon AS "isDueSoon",
           health.consecutive_fail_reached AS "consecutiveFailReached",
           health.acceptance_overdue AS "acceptanceOverdue",
           tracking.inspection_wait_overdue AS "inspectionWaitOverdue",
           EXISTS (SELECT 1 FROM inspection_request request
                    JOIN inspection_point point ON point.id = request.inspection_point_id
                   WHERE request.task_id = health.task_id AND point.timing = ${POINT_TIMINGS[0]}
                     AND request.status IN (${sql.join([INSPECTION_REQUEST_STATUSES[0], INSPECTION_REQUEST_STATUSES[1]].map((status) => sql.val(status)))})) AS "requestPending",
           (SELECT jsonb_build_object(
                     'category', issue.category,
                     'content', issue.content,
                     'openDays', vn_today() - (issue.recorded_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date,
                     'handlerName', handler.full_name)
              FROM issue
              LEFT JOIN account handler ON handler.id = issue.handler_id
             WHERE issue.task_id = health.task_id AND issue.is_blocking AND issue.status <> ${ISSUE_STATUSES[3]}
             ORDER BY issue.recorded_at, issue.id LIMIT 1) AS blocker,
           EXISTS (SELECT 1 FROM start_exception exception
                    WHERE exception.task_id = health.task_id AND exception.status = ${EXCEPTION_STATUSES[0]}) AS "exceptionPending",
           (SELECT count(*)::int FROM start_blockers(health.task_id) blocker
             WHERE blocker.kind = ${BLOCKER_KINDS[2]}) AS "preInspectionPendingCount",
           (SELECT count(*)::int FROM start_blockers(health.task_id) blocker
             WHERE blocker.kind = ${BLOCKER_KINDS[1]}) AS "predecessorPendingCount",
           coalesce((SELECT array_agg(DISTINCT item.item_group::text ORDER BY item.item_group::text)
                       FROM start_blockers(health.task_id) blocker
                       JOIN checklist_item item ON item.id = blocker.ref_id
                      WHERE blocker.kind = ${BLOCKER_KINDS[0]}), '{}'::text[]) AS "checklistGroups",
           (SELECT round(extract(epoch FROM now() - assignment.assigned_at) / 3600, 1)
              FROM crew_assignment assignment
             WHERE assignment.task_id = health.task_id AND assignment.revoked_at IS NULL
             LIMIT 1) AS "waitingHours",
           (SELECT criterion.content
              FROM inspection failed_inspection
              JOIN criterion_result result ON result.inspection_id = failed_inspection.id AND result.result = ${CONCLUSIONS[1]}
              JOIN inspection_criterion criterion ON criterion.id = result.criterion_id
             WHERE failed_inspection.task_id = health.task_id AND failed_inspection.conclusion = ${CONCLUSIONS[1]}
               AND failed_inspection.apply_status <> ${APPLY_STATUSES[2]}
             ORDER BY failed_inspection.recorded_at DESC, failed_inspection.id DESC, criterion.sort_order
             LIMIT 1) AS "latestFailCriterion",
           (SELECT max(p_update.recorded_at) FROM progress_update p_update
             WHERE p_update.task_id = health.task_id AND p_update.is_applied) AS "lastProgressAt"
      FROM v_task_health health
      JOIN v_task_tracking tracking ON tracking.task_id = health.task_id
      JOIN area ON area.id = health.area_id
      JOIN project_section section ON section.id = area.section_id
      JOIN work_type ON work_type.id = health.work_type_id
      LEFT JOIN crew_assignment assignment ON assignment.task_id = health.task_id AND assignment.revoked_at IS NULL
      LEFT JOIN crew ON crew.id = assignment.crew_id
     WHERE ${sql.join(conditions, sql` AND `)}
     ORDER BY health.planned_start_date, health.due_date, health.task_id
  `.execute(db);
}

function makeBlockingIssueQuery(params: QueryParsed<'OVERVIEW'>, areaIds: number[] | null) {
  const scope = taskScope(params, areaIds);
  return sql<BlockingIssueRow>`
    SELECT issue.id::text AS "issueId", task.id::text AS "taskId"
      FROM issue JOIN task ON task.id = issue.task_id
     WHERE task.project_id = ${String(params.projectId)} AND issue.is_blocking
       AND issue.status <> ${ISSUE_STATUSES[3]} ${scope}
     ORDER BY issue.recorded_at, issue.id
  `.execute(db);
}

function makeCrewMetricQuery(params: QueryParsed<'OVERVIEW'>, areaIds: number[] | null) {
  const scope = taskScope(params, areaIds);
  const issueScope = taskScope(params, areaIds, 'issue_task');
  return sql<CrewMetricRow>`
    SELECT crew.id::text AS "crewId", crew.code AS "crewCode", crew.name AS "crewName",
           count(*) FILTER (WHERE task.status <> ${TASK_STATUSES[8]})::int AS holding,
           count(*) FILTER (WHERE task.status IN (${sql.join(IN_PROGRESS_STATUSES.map((status) => sql.val(status)))}))::int AS "inProgress",
           count(*) FILTER (WHERE health.progress_label IN ('BEHIND', 'OVERDUE'))::int AS "behindOrOverdue",
           (SELECT count(*)::int FROM issue
              JOIN task issue_task ON issue_task.id = issue.task_id
             WHERE issue.crew_id = crew.id AND issue_task.project_id = ${String(params.projectId)}
               AND issue.status <> ${ISSUE_STATUSES[3]} ${issueScope}) AS "openIssues",
           (SELECT count(DISTINCT inspection.id)::int
              FROM inspection
              JOIN task fail_task ON fail_task.id = inspection.task_id
             WHERE inspection.crew_id = crew.id AND fail_task.project_id = ${String(params.projectId)}
               AND inspection.conclusion = ${CONCLUSIONS[1]} AND inspection.apply_status <> ${APPLY_STATUSES[2]}
               AND inspection.recorded_at >= now() - interval '7 days'
               AND NOT EXISTS (SELECT 1 FROM issue external_issue
                                WHERE external_issue.inspection_id = inspection.id
                                  AND external_issue.external_cause IS TRUE
                                  AND external_issue.status = ${ISSUE_STATUSES[3]}) ${taskScope(params, areaIds, 'fail_task')}) AS "failsLast7Days",
           (SELECT max(p_update.recorded_at)
              FROM progress_update p_update JOIN task progress_task ON progress_task.id = p_update.task_id
             WHERE progress_task.project_id = ${String(params.projectId)} AND p_update.is_applied
               AND EXISTS (SELECT 1 FROM crew_assignment assignment
                            WHERE assignment.task_id = progress_task.id AND assignment.crew_id = crew.id
                              AND assignment.revoked_at IS NULL) ${taskScope(params, areaIds, 'progress_task')}) AS "lastProgressAt",
           array_agg(task.id::text ORDER BY task.id) AS "taskIds"
      FROM crew
      JOIN crew_assignment assignment ON assignment.crew_id = crew.id AND assignment.revoked_at IS NULL
      JOIN task ON task.id = assignment.task_id
      JOIN v_task_health health ON health.task_id = task.id
     WHERE task.project_id = ${String(params.projectId)} AND task.status <> ${TASK_STATUSES[10]} ${scope}
     GROUP BY crew.id, crew.code, crew.name
     ORDER BY crew.code, crew.id
  `.execute(db);
}

function makeQualityQuery(params: QueryParsed<'OVERVIEW'>, areaIds: number[] | null, week: { start: string; end: string }) {
  const scope = taskScope(params, areaIds);
  return sql<QualityRow>`
    WITH fails AS (
      SELECT inspection.id AS inspection_id, inspection.task_id, inspection.crew_id, inspection.recorded_at,
             task.code, task.name, crew.name AS crew_name,
             (array_agg(criterion.content ORDER BY criterion.sort_order, criterion.id))[1] AS criterion
        FROM inspection
        JOIN task ON task.id = inspection.task_id
        JOIN crew ON crew.id = inspection.crew_id
        JOIN criterion_result result ON result.inspection_id = inspection.id AND result.result = ${CONCLUSIONS[1]}
        JOIN inspection_criterion criterion ON criterion.id = result.criterion_id
       WHERE task.project_id = ${String(params.projectId)}
         AND inspection.conclusion = ${CONCLUSIONS[1]}
         AND inspection.apply_status <> ${APPLY_STATUSES[2]}
         AND inspection.recorded_at >= now() - interval '7 days' ${scope}
       GROUP BY inspection.id, inspection.task_id, inspection.crew_id, inspection.recorded_at,
                task.code, task.name, crew.name
    ),
    crew_counts AS (
      SELECT crew_id, crew_name,
             count(*) FILTER (WHERE (recorded_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date BETWEEN ${week.start}::date AND ${week.end}::date)::int AS fail_count
        FROM fails GROUP BY crew_id, crew_name
       HAVING count(*) FILTER (WHERE (recorded_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date BETWEEN ${week.start}::date AND ${week.end}::date) > 0
    ),
    winner AS (
      SELECT crew_id, crew_name, fail_count FROM crew_counts
       ORDER BY fail_count DESC, crew_name, crew_id LIMIT 1
    )
    SELECT (SELECT count(*) FILTER (WHERE (recorded_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date BETWEEN ${week.start}::date AND ${week.end}::date)::int FROM fails) AS "failsThisWeek",
           recent.inspection_id::text AS "inspectionId", recent.task_id::text AS "taskId",
           recent.code, recent.name, recent.crew_id::text AS "crewId", recent.crew_name AS "crewName",
           recent.criterion, recent.recorded_at AS "recordedAt",
           winner.crew_id::text AS "mostFailCrewId", winner.crew_name AS "mostFailCrewName",
           winner.fail_count AS "mostFailCount"
      FROM fails recent LEFT JOIN winner ON true
     ORDER BY recent.recorded_at DESC, recent.inspection_id DESC
  `.execute(db);
}

function makeHealthTask(row: TaskHealthRow, base: TaskFilter) {
  const checklistGroups = row.checklistGroups.map((group) => CHECKLIST_GROUP_LABEL[group as ChecklistGroup] ?? group);
  const reasons: HealthReason[] = [];
  if (row.blocker) reasons.push({ type: 'BLOCKING_ISSUE', category: row.blocker.category, content: row.blocker.content, openDays: Number(row.blocker.openDays), handlerName: row.blocker.handlerName });
  if (row.exceptionPending) reasons.push({ type: 'EXCEPTION_PENDING' });
  if (row.preInspectionPendingCount > 0) reasons.push({ type: 'PRE_INSPECTION_PENDING' });
  if (row.predecessorPendingCount > 0) reasons.push({ type: 'PREDECESSOR_NOT_DONE' });
  if (row.status === STATUS_UNASSIGNED) reasons.push({ type: 'NOT_ASSIGNED' });
  if (row.status === STATUS_AWAITING_ACCEPTANCE) reasons.push({ type: 'NOT_ACCEPTED', ...(row.waitingHours === null ? {} : { waitHours: Number(row.waitingHours) }) });
  if (row.status === STATUS_ACCEPTED && checklistGroups.length > 0) reasons.push({ type: 'CHECKLIST_NOT_MET', checklistGroups });
  if (row.status === STATUS_REWORK_REQUIRED) reasons.push({ type: 'REWORK', reworkCount: row.reworkCount, criterion: row.latestFailCriterion });
  if (row.isStale) reasons.push({ type: 'STALE' });
  const reasonRelevant = row.progressLabel !== 'ON_TRACK' || row.needsAttention;
  if (reasonRelevant && reasons.length === 0) reasons.push({ type: 'UNKNOWN' });
  const [reason, ...otherReasons] = reasonRelevant ? reasons : [];
  return {
    taskId: Number(row.taskId),
    code: row.code,
    name: row.name,
    status: row.status,
    areaId: Number(row.areaId),
    areaCode: row.areaCode,
    areaName: row.areaName,
    sectionId: Number(row.sectionId),
    sectionCode: row.sectionCode,
    sectionName: row.sectionName,
    workTypeId: Number(row.workTypeId),
    workTypeCode: row.workTypeCode,
    workTypeName: row.workTypeName,
    crewId: row.crewId === null ? null : Number(row.crewId),
    crewName: row.crewName,
    plannedStartDate: pgDate(row.plannedStartDate),
    dueDate: pgDate(row.dueDate),
    effectiveDueDate: pgDate(row.effectiveDueDate),
    actualPercent: row.actualPercent === null ? null : Number(row.actualPercent),
    plannedPercent: row.plannedPercent === null ? null : Number(row.plannedPercent),
    progressLabel: row.progressLabel,
    lateStart: row.lateStart,
    isStale: row.isStale,
    reworkCount: row.reworkCount,
    needsAttention: row.needsAttention,
    behindSince: null,
    reason: reason ?? null,
    otherReasons,
    preInspectionPendingCount: row.preInspectionPendingCount,
    predecessorPendingCount: row.predecessorPendingCount,
    checklistGroups,
    exceptionPending: row.exceptionPending,
    waitingHours: row.waitingHours === null ? null : Number(row.waitingHours),
    latestFailCriterion: row.latestFailCriterion,
    lastProgressAt: row.lastProgressAt === null ? null : pgDateTime(row.lastProgressAt),
    isOverdue: row.isOverdue,
    isDueSoon: row.isDueSoon,
    consecutiveFailReached: row.consecutiveFailReached,
    inspectionWaitOverdue: row.inspectionWaitOverdue,
    acceptanceOverdue: row.acceptanceOverdue,
    requestPending: row.requestPending,
    progressStep: row.progressStep,
    cumulativeQuantity: Number(row.cumulativeQuantity),
    plannedQuantity: row.plannedQuantity === null ? null : Number(row.plannedQuantity),
    unit: row.unit,
    filter: { ...base, ids: String(row.taskId) },
  };
}

/** Trả về cùng dữ liệu tiến độ và lý do mà MH-W21/MH-M16 dùng. */
export async function loadTaskHealthForTracking(projectId: number, taskIds: readonly string[]) {
  if (taskIds.length === 0) return new Map<string, ReturnType<typeof makeHealthTask>>();
  const healthById = new Map<string, ReturnType<typeof makeHealthTask>>();
  for (let offset = 0; offset < taskIds.length; offset += 500) {
    const batch = taskIds.slice(offset, offset + 500);
    const result = await makeTaskHealthQuery({ projectId }, null, batch);
    for (const row of result.rows) healthById.set(row.taskId, makeHealthTask(row, { projectId }));
  }
  return healthById;
}

export function matchesTaskHealthReasonFilter(task: ReturnType<typeof makeHealthTask>, filter: TaskTrackingReasonFilter): boolean {
  const reasonTypes = [task.reason?.type, ...task.otherReasons.map((reason) => reason.type)];
  if (filter === 'START_CONDITION') {
    return reasonTypes.some((type) => type === 'PRE_INSPECTION_PENDING' || type === 'PREDECESSOR_NOT_DONE' || type === 'CHECKLIST_NOT_MET');
  }
  return reasonTypes.some((type) => type === filter);
}

function makeActionCandidateQuery(role: string | undefined, channel: Channel, accountId: number, params: QueryParsed<'OVERVIEW'>, areaIds: number[] | null) {
  const projectId = String(params.projectId);
  const account = String(accountId);
  const scoped = taskScope(params, areaIds);
  const candidates: RawBuilder<ActionCandidateRow>[] = [];
  if (role === 'PROJECT_MANAGER') {
    candidates.push(sql<ActionCandidateRow>`
      SELECT 'EXCEPTION_PENDING' AS type, 'exception' AS "objectType", exception.id::text AS "objectId",
             task.id::text AS "taskId", task.code, task.name,
             round(extract(epoch FROM now() - exception.requested_at) / 3600, 1) AS "waitingHours",
             false AS "overThreshold"
        FROM start_exception exception JOIN task ON task.id = exception.task_id
       WHERE task.project_id = ${projectId} AND exception.status = ${EXCEPTION_STATUSES[0]} ${scoped}
      UNION ALL
      SELECT 'PROJECT_ISSUE', 'issue', issue.id::text, task.id::text, task.code, task.name,
             round(extract(epoch FROM now() - issue.handler_since) / 3600, 1),
             issue.handler_since < now() - make_interval(hours => threshold.issue_resolve_hours)
        FROM issue JOIN task ON task.id = issue.task_id
        JOIN project_threshold threshold ON threshold.project_id = task.project_id
       WHERE task.project_id = ${projectId} AND issue.level = ${ISSUE_LEVELS[2]}
         AND issue.status IN (${sql.join(ISSUE_STATUSES.slice(0, 2).map((status) => sql.val(status)))})
         AND issue.handler_id = ${account} ${scoped}
      UNION ALL
      SELECT 'ISSUE_TO_CONFIRM', 'issue', issue.id::text, task.id::text, task.code, task.name,
             round(extract(epoch FROM now() - issue.resolved_at) / 3600, 1), false
        FROM issue JOIN task ON task.id = issue.task_id
       WHERE task.project_id = ${projectId} AND issue.status = ${ISSUE_STATUSES[2]}
         AND issue.reporter_id = ${account} ${scoped}
      UNION ALL
      SELECT 'CONSECUTIVE_FAIL', 'task', task.id::text, task.id::text, task.code, task.name,
             round(extract(epoch FROM now() - (SELECT max(inspection.recorded_at) FROM inspection
               WHERE inspection.task_id = task.id AND inspection.conclusion = ${CONCLUSIONS[1]}
                 AND inspection.apply_status <> ${APPLY_STATUSES[2]})) / 3600, 1), true
        FROM task JOIN v_task_tracking tracking ON tracking.task_id = task.id
       WHERE task.project_id = ${projectId} AND tracking.consecutive_fail_reached ${scoped}
      UNION ALL
      SELECT 'CATALOG_TO_ISSUE', 'catalogVersion', version.id::text, NULL::text, work_type.code,
             work_type.name || ' – Phiên bản ' || version.version_no::text,
             round(extract(epoch FROM now() - coalesce(version.submitted_at, version.created_at)) / 3600, 1), false
        FROM catalog_version version JOIN work_type ON work_type.id = version.work_type_id
       WHERE work_type.project_id = ${projectId} AND version.status = ${CATALOG_STATUSES[1]}
         AND ${channel === 'WEB'}
    `);
  }
  if (role === 'COORDINATOR') {
    candidates.push(sql<ActionCandidateRow>`
      SELECT 'TO_CONFIRM_COMPLETE' AS type, 'task' AS "objectType", task.id::text AS "objectId",
             task.id::text AS "taskId", task.code, task.name,
             round(extract(epoch FROM now() - (SELECT max(history.changed_at) FROM task_status_history history
               WHERE history.task_id = task.id AND history.to_status = ${CREW_REPORTED_TASK_STATUS})) / 3600, 1) AS "waitingHours",
             false AS "overThreshold"
        FROM task WHERE task.project_id = ${projectId} AND task.status = ${CREW_REPORTED_TASK_STATUS} ${scoped}
      UNION ALL
      SELECT 'REVIEW_PENDING', 'reviewRequest', request.id::text, task.id::text, task.code, task.name,
             round(extract(epoch FROM now() - request.requested_at) / 3600, 1),
             request.requested_at < now() - make_interval(hours => threshold.review_wait_hours)
        FROM review_request request JOIN task ON task.id = request.task_id
        JOIN project_threshold threshold ON threshold.project_id = task.project_id
       WHERE task.project_id = ${projectId} AND request.status = ${REVIEW_STATUSES[0]} ${scoped}
      UNION ALL
      SELECT 'COORD_ISSUE', 'issue', issue.id::text, task.id::text, task.code, task.name,
             round(extract(epoch FROM now() - issue.handler_since) / 3600, 1),
             issue.handler_since < now() - make_interval(hours => threshold.issue_resolve_hours)
        FROM issue JOIN task ON task.id = issue.task_id
        JOIN project_threshold threshold ON threshold.project_id = task.project_id
       WHERE task.project_id = ${projectId} AND issue.level = ${ISSUE_LEVELS[1]}
         AND issue.status IN (${sql.join(ISSUE_STATUSES.slice(0, 2).map((status) => sql.val(status)))})
         AND issue.handler_id = ${account} ${scoped}
      UNION ALL
      SELECT 'ISSUE_TO_CONFIRM', 'issue', issue.id::text, task.id::text, task.code, task.name,
             round(extract(epoch FROM now() - issue.resolved_at) / 3600, 1), false
        FROM issue JOIN task ON task.id = issue.task_id
       WHERE task.project_id = ${projectId} AND issue.status = ${ISSUE_STATUSES[2]}
         AND issue.reporter_id = ${account} ${scoped}
      UNION ALL
      SELECT 'ACCEPTANCE_OVERDUE', 'task', task.id::text, task.id::text, task.code, task.name,
             round(extract(epoch FROM now() - assignment.assigned_at) / 3600, 1), true
        FROM task JOIN crew_assignment assignment ON assignment.task_id = task.id AND assignment.revoked_at IS NULL
        JOIN project_threshold threshold ON threshold.project_id = task.project_id
       WHERE task.project_id = ${projectId} AND task.status = ${STATUS_AWAITING_ACCEPTANCE}
         AND assignment.assigned_at < now() - make_interval(hours => threshold.acceptance_wait_hours) ${scoped}
      UNION ALL
      SELECT 'CONSECUTIVE_FAIL', 'task', task.id::text, task.id::text, task.code, task.name,
             round(extract(epoch FROM now() - (SELECT max(inspection.recorded_at) FROM inspection
               WHERE inspection.task_id = task.id AND inspection.conclusion = ${CONCLUSIONS[1]}
                 AND inspection.apply_status <> ${APPLY_STATUSES[2]})) / 3600, 1), true
        FROM task JOIN v_task_tracking tracking ON tracking.task_id = task.id
       WHERE task.project_id = ${projectId} AND tracking.consecutive_fail_reached ${scoped}
      UNION ALL
      SELECT 'REPORT_ON_BEHALF', 'task', task.id::text, task.id::text, task.code, task.name,
             round(extract(epoch FROM now() - (SELECT max(history.changed_at) FROM task_status_history history
               WHERE history.task_id = task.id AND history.to_status = ${STATUS_PASSED})) / 3600, 1), false
        FROM task
       WHERE task.project_id = ${projectId} AND task.status = ${STATUS_PASSED} ${scoped}
         AND EXISTS (SELECT 1 FROM crew_assignment assignment
                      JOIN project_crew membership ON membership.crew_id = assignment.crew_id
                     WHERE assignment.task_id = task.id AND assignment.revoked_at IS NOT NULL
                       AND membership.project_id = task.project_id AND membership.left_on IS NOT NULL)
         AND NOT EXISTS (SELECT 1 FROM crew_assignment active_assignment
                          WHERE active_assignment.task_id = task.id AND active_assignment.revoked_at IS NULL)
    `);
  }
  if (role === 'QC') {
    candidates.push(sql<ActionCandidateRow>`
      SELECT CASE request.request_type WHEN ${INSPECTION_REQUEST_TYPES[0]} THEN 'INSPECTION_PRE'
                                      WHEN ${INSPECTION_REQUEST_TYPES[1]} THEN 'INSPECTION_POST' ELSE 'INSPECTION_RECHECK' END AS type,
             'inspectionRequest' AS "objectType", request.id::text AS "objectId",
             task.id::text AS "taskId", task.code, task.name,
             round(extract(epoch FROM now() - request.queued_at) / 3600, 1) AS "waitingHours",
             request.queued_at < now() - make_interval(hours => threshold.inspection_wait_hours) AS "overThreshold"
        FROM inspection_request request JOIN task ON task.id = request.task_id
        JOIN project_threshold threshold ON threshold.project_id = task.project_id
       WHERE task.project_id = ${projectId} AND request.status = ${INSPECTION_REQUEST_STATUSES[0]} ${scoped}
    `);
    if (channel === 'MOBILE') {
      candidates.push(sql<ActionCandidateRow>`
        SELECT 'ISSUE_TO_CONFIRM', 'issue', issue.id::text, task.id::text, task.code, task.name,
               round(extract(epoch FROM now() - issue.resolved_at) / 3600, 1), false
          FROM issue JOIN task ON task.id = issue.task_id
         WHERE task.project_id = ${projectId} AND issue.status = ${ISSUE_STATUSES[2]}
           AND issue.reporter_id = ${account}
      `);
    }
  }
  if (candidates.length === 0) return sql<ActionCandidateRow>`SELECT NULL::text AS type, NULL::text AS "objectType", NULL::text AS "objectId", NULL::text AS "taskId", NULL::text AS code, NULL::text AS name, NULL::numeric AS "waitingHours", false AS "overThreshold" WHERE false`.execute(db);
  return sql<ActionCandidateRow>`SELECT * FROM (${sql.join(candidates, sql` UNION ALL `)}) action_items
    ORDER BY action_items.type, action_items."waitingHours" DESC NULLS LAST, action_items."objectId"`.execute(db);
}

function taskScope(params: QueryParsed<'OVERVIEW'>, areaIds: number[] | null, taskAlias = 'task') {
  const conditions = [];
  if (params.sectionId !== undefined) conditions.push(sql`${sql.ref(`${taskAlias}.area_id`)} IN (SELECT area.id FROM area WHERE area.section_id = ${String(params.sectionId)})`);
  if (params.areaId !== undefined) conditions.push(sql`${sql.ref(`${taskAlias}.area_id`)} = ${String(params.areaId)}`);
  if (areaIds !== null) conditions.push(areaIds.length === 0 ? sql`false` : sql`${sql.ref(`${taskAlias}.area_id`)} IN (${sql.join(areaIds.map((id) => sql.val(String(id))))})`);
  if (params.warning !== undefined) conditions.push(taskWarningCondition(params.warning, taskAlias));
  return conditions.length === 0 ? sql`` : sql`AND ${sql.join(conditions, sql` AND `)}`;
}

function trackingWarningCondition(warning: Exclude<TaskWarningFilter, 'BEHIND'>, trackingAlias: string): RawBuilder<boolean> {
  switch (warning) {
    case 'DUE_SOON': return sql<boolean>`${sql.ref(`${trackingAlias}.is_due_soon`)} = true`;
    case 'OVERDUE': return sql<boolean>`${sql.ref(`${trackingAlias}.is_overdue`)} = true`;
    case 'BLOCKING_ISSUE': return sql<boolean>`coalesce(${sql.ref(`${trackingAlias}.open_blocking_issues`)}, 0) > 0`;
    case 'ATTENTION': return sql<boolean>`(
      ${sql.ref(`${trackingAlias}.acceptance_overdue`)} = true
      or ${sql.ref(`${trackingAlias}.inspection_wait_overdue`)} = true
      or ${sql.ref(`${trackingAlias}.consecutive_fail_reached`)} = true
    )`;
  }
}

function taskWarningCondition(warning: TaskWarningFilter, taskAlias = 'task'): RawBuilder<boolean> {
  if (warning === 'BEHIND') {
    return sql<boolean>`EXISTS (
      SELECT 1
        FROM v_task_health warning_health
       WHERE warning_health.task_id = ${sql.ref(`${taskAlias}.id`)}
         AND warning_health.progress_label = 'BEHIND'
    )`;
  }
  return sql<boolean>`EXISTS (
    SELECT 1
      FROM v_task_tracking warning_tracking
     WHERE warning_tracking.task_id = ${sql.ref(`${taskAlias}.id`)}
       AND ${trackingWarningCondition(warning, 'warning_tracking')}
  )`;
}

function groupActions(rows: RoleActionCandidateRow[], projectId: number) {
  const groups = new Map<string, RoleActionCandidateRow[]>();
  for (const row of rows) {
    const key = `${row.role}:${row.type}`;
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  return [...groups.entries()].map(([, items]) => {
    const oldest = items[0]!;
    const type = oldest.type;
    const filter: Record<string, unknown> = { projectId };
    const objectIds = items.map((item) => Number(item.objectId));
    const taskIds = items.flatMap((item) => item.taskId === null ? [] : [Number(item.taskId)]);
    if (oldest.objectType === 'issue') filter.ids = objectIds.join(',');
    else if (oldest.objectType === 'inspectionRequest') filter.requestIds = objectIds.join(',');
    else if (oldest.objectType === 'reviewRequest' || oldest.objectType === 'exception') filter.ids = objectIds.join(',');
    else if (oldest.objectType === 'catalogVersion') filter.catalogVersionIds = objectIds;
    if (taskIds.length > 0 && oldest.objectType === 'task') filter.ids = taskIds.join(',');
    return {
      role: oldest.role,
      type,
      count: items.length,
      oldest: oldest.taskId === null ? null : {
        taskId: Number(oldest.taskId),
        code: oldest.code,
        name: oldest.name,
        waitHours: oldest.waitingHours === null ? null : Number(oldest.waitingHours),
      },
      overThreshold: items.some((item) => item.overThreshold),
      filter,
    };
  }).sort((left, right) => Number(right.overThreshold) - Number(left.overThreshold)
    || Number((right.oldest as { waitHours: number | null } | null)?.waitHours ?? 0)
      - Number((left.oldest as { waitHours: number | null } | null)?.waitHours ?? 0));
}

function makeTaskAction(type: string, tasks: ReturnType<typeof makeHealthTask>[], projectId: number, role: Role) {
  const orderedTasks = [...tasks].sort(compareTaskSeverity);
  const oldest = orderedTasks[0]!;
  const waitHours = oldest.progressLabel === 'OVERDUE'
    ? Math.max(0, dayDifference(oldest.effectiveDueDate, getVietnameseToday()) * 24)
    : oldest.lateStart ? Math.max(0, dayDifference(oldest.plannedStartDate, getVietnameseToday()) * 24) : null;
  return {
    role,
    type,
    count: tasks.length,
    oldest: { taskId: oldest.taskId, code: oldest.code, name: oldest.name, waitHours },
    overThreshold: false,
    filter: {
      projectId,
      ids: tasks.map((task) => task.taskId).join(','),
      ...(type === 'UNKNOWN_REASON' ? { reason: 'UNKNOWN' } : {}),
    },
  };
}

function getUpcomingMissing(task: ReturnType<typeof makeHealthTask>) {
  const missing: string[] = [];
  if (task.status === STATUS_UNASSIGNED) missing.push('NOT_ASSIGNED');
  if (task.status === STATUS_AWAITING_ACCEPTANCE) missing.push('NOT_ACCEPTED');
  if (task.checklistGroups.length > 0) missing.push('CHECKLIST_NOT_MET');
  if (task.preInspectionPendingCount > 0) missing.push('PRE_INSPECTION_PENDING');
  if (task.predecessorPendingCount > 0) missing.push('PREDECESSOR_NOT_DONE');
  return missing;
}

function buildAreaGrid(
  areas: Array<{ areaId: string | number; sectionId: string | number; areaCode: string; areaName: string; sectionCode: string; sectionName: string }>,
  tasks: ReturnType<typeof makeHealthTask>[],
  projectId: number,
) {
  const columnsByType = new Map<number, { workTypeId: number; code: string; name: string; firstStart: string }>();
  for (const task of tasks) {
    const current = columnsByType.get(task.workTypeId);
    if (!current || task.plannedStartDate < current.firstStart) {
      columnsByType.set(task.workTypeId, { workTypeId: task.workTypeId, code: task.workTypeCode, name: task.workTypeName, firstStart: task.plannedStartDate });
    }
  }
  const columns = [...columnsByType.values()].sort((left, right) => left.firstStart.localeCompare(right.firstStart) || left.code.localeCompare(right.code));
  const rows = areas.map((area) => {
    const areaId = Number(area.areaId);
    const areaTasks = tasks.filter((task) => task.areaId === areaId);
    return {
      areaId,
      areaCode: area.areaCode,
      areaName: area.areaName,
      sectionId: Number(area.sectionId),
      sectionCode: area.sectionCode,
      sectionName: area.sectionName,
      done: {
        constructed: areaTasks.filter((task) => CONSTRUCTED_STATUSES.includes(task.status as TaskStatus)).length,
        passed: areaTasks.filter((task) => PASSED_STATUSES.includes(task.status as TaskStatus)).length,
        completed: areaTasks.filter((task) => task.status === STATUS_COMPLETED).length,
        total: areaTasks.length,
      },
      cells: columns.map((column) => {
        const cellTasks = areaTasks.filter((task) => task.workTypeId === column.workTypeId);
        const unfinishedTasks = cellTasks.filter((task) => task.status !== STATUS_COMPLETED);
        const ordered = [...(unfinishedTasks.length > 0 ? unfinishedTasks : cellTasks)].sort(compareTaskSeverity);
        return {
          workTypeId: column.workTypeId,
          taskCount: cellTasks.length,
          tasks: cellTasks.map((task) => ({ taskId: task.taskId, code: task.code, name: task.name, status: task.status, progressLabel: task.progressLabel, lateStart: task.lateStart, actualPercent: task.actualPercent })),
          heaviest: ordered[0] ? { taskId: ordered[0].taskId, code: ordered[0].code, name: ordered[0].name, status: ordered[0].status, progressLabel: ordered[0].progressLabel, lateStart: ordered[0].lateStart, actualPercent: ordered[0].actualPercent } : null,
          filter: { projectId, areaId, workTypeId: column.workTypeId, ids: cellTasks.map((task) => task.taskId).join(',') },
        };
      }),
    };
  }).sort((left, right) => left.areaCode.localeCompare(right.areaCode, 'vi', { numeric: true }));
  return { columns, rows };
}

function compareTaskSeverity(left: ReturnType<typeof makeHealthTask>, right: ReturnType<typeof makeHealthTask>) {
  const priority = (task: ReturnType<typeof makeHealthTask>) => task.progressLabel === 'OVERDUE' ? 0
    : task.progressLabel === 'BEHIND' ? 1
    : task.progressLabel === 'DUE_SOON' ? 2 : 3;
  const order = priority(left) - priority(right)
    || Number(right.needsAttention) - Number(left.needsAttention);
  if (order !== 0) return order;
  if (left.progressLabel === 'OVERDUE' && right.progressLabel === 'OVERDUE') {
    return dayDifference(right.effectiveDueDate, getVietnameseToday()) - dayDifference(left.effectiveDueDate, getVietnameseToday());
  }
  const leftGap = Number(left.plannedPercent ?? 0) - Number(left.actualPercent ?? 0);
  const rightGap = Number(right.plannedPercent ?? 0) - Number(right.actualPercent ?? 0);
  return rightGap - leftGap || left.dueDate.localeCompare(right.dueDate);
}

function buildQuantities(tasks: ReturnType<typeof makeHealthTask>[], projectId: number) {
  const groups = new Map<string, ReturnType<typeof makeHealthTask>[]>();
  for (const task of tasks) {
    if (task.plannedQuantity === null || task.plannedQuantity <= 0 || task.unit === null) continue;
    const unit = normalizeQuantityUnit(task.unit);
    const key = `${task.workTypeId}:${unit}`;
    groups.set(key, [...(groups.get(key) ?? []), task]);
  }
  return [...groups.values()].map((items) => {
    const first = items[0]!;
    return {
      workTypeId: first.workTypeId,
      workTypeCode: first.workTypeCode,
      workTypeName: first.workTypeName,
      unit: normalizeQuantityUnit(first.unit),
      cumulativeQuantity: items.reduce((sum, task) => sum + task.cumulativeQuantity, 0),
      plannedQuantity: items.reduce((sum, task) => sum + (task.plannedQuantity ?? 0), 0),
      reportedTasks: items.filter((task) => task.cumulativeQuantity > 0).length,
      plannedTasks: items.filter((task) => task.plannedQuantity !== null).length,
      taskIds: items.map((task) => task.taskId),
      filter: { projectId, workTypeId: first.workTypeId, ids: items.map((task) => task.taskId).join(',') },
    };
  }).sort((left, right) => left.workTypeCode.localeCompare(right.workTypeCode) || String(left.unit ?? '').localeCompare(String(right.unit ?? '')));
}

function normalizeQuantityUnit(unit: string | null): string | null {
  if (unit === 'm3') return 'm³';
  if (unit === 'm2') return 'm²';
  return unit;
}

function makeAreaQuery(
  params: QueryParsed<'OVERVIEW'>,
  areaIds: number[] | null,
  cancelledStatus: TaskStatus,
  completedStatus: TaskStatus,
) {
  const taskMatchesWarning = params.warning === undefined ? sql<boolean>`true` : taskWarningCondition(params.warning);
  let query = db.selectFrom('area as area')
    .innerJoin('project_section as section', 'section.id', 'area.section_id')
    .leftJoin('task as task', 'task.area_id', 'area.id')
    .select([
      'area.id as areaId',
      'area.section_id as sectionId',
      'area.code as areaCode',
      'area.name as areaName',
      'section.code as sectionCode',
      'section.name as sectionName',
      sql<string | number>`count(task.id) filter (where ${sql.ref('task.status')} = ${sql.val(completedStatus)} and ${taskMatchesWarning})`.as('completedCount'),
      sql<string | number>`count(task.id) filter (where ${sql.ref('task.status')} <> ${sql.val(cancelledStatus)} and ${taskMatchesWarning})`.as('totalActiveCount'),
      sql<string | number>`count(task.id) filter (where ${sql.ref('task.status')} = ${sql.val(cancelledStatus)} and ${taskMatchesWarning})`.as('cancelledCount'),
      sql<string[]>`coalesce(array_agg(${sql.ref('task.id')} order by ${sql.ref('task.id')}) filter (where ${sql.ref('task.id')} is not null and ${sql.ref('task.status')} <> ${sql.val(cancelledStatus)} and ${taskMatchesWarning}), '{}'::bigint[])`.as('activeTaskIds'),
      sql<string[]>`coalesce(array_agg(${sql.ref('task.id')} order by ${sql.ref('task.id')}) filter (where ${sql.ref('task.status')} = ${sql.val(completedStatus)} and ${taskMatchesWarning}), '{}'::bigint[])`.as('completedTaskIds'),
    ])
    .where('area.project_id', '=', String(params.projectId));
  if (params.sectionId !== undefined) query = query.where('area.section_id', '=', String(params.sectionId));
  if (params.areaId !== undefined) query = query.where('area.id', '=', String(params.areaId));
  if (areaIds !== null) query = query.where('area.id', 'in', areaIds.map(String));
  return query.groupBy(['area.id', 'area.section_id', 'area.code', 'area.name', 'section.code', 'section.name'])
    .orderBy('area.section_id').orderBy('area.code');
}

function makeOverdueTaskQuery(params: QueryParsed<'OVERVIEW'>, areaIds: number[] | null) {
  let query = db.selectFrom('v_task_tracking as tracking')
    .innerJoin('task as task', 'task.id', 'tracking.task_id')
    .innerJoin('area as area', 'area.id', 'task.area_id')
    .select('task.id as taskId')
    .where('tracking.project_id', '=', String(params.projectId))
    .where('tracking.is_overdue', '=', true);
  if (params.sectionId !== undefined) query = query.where('area.section_id', '=', String(params.sectionId));
  if (params.areaId !== undefined) query = query.where('task.area_id', '=', String(params.areaId));
  if (areaIds !== null) query = query.where('task.area_id', 'in', areaIds.map(String));
  if (params.warning !== undefined) query = query.where(taskWarningCondition(params.warning));
  return query.orderBy('task.id');
}

function makeIssueLevelQuery(
  params: QueryParsed<'OVERVIEW'>,
  areaIds: number[] | null,
  openStatuses: string[],
  handlerStatuses: string[],
  resolvedStatus: string,
) {
  const overduePredicate = issueOverduePredicate(handlerStatuses, resolvedStatus);
  let query = db.selectFrom('issue as issue')
    .innerJoin('task as task', 'task.id', 'issue.task_id')
    .innerJoin('area as area', 'area.id', 'task.area_id')
    .innerJoin('project_threshold as threshold', 'threshold.project_id', 'task.project_id')
    .select([
      'issue.level as level',
      (eb) => eb.fn.countAll().as('openCount'),
      sql<string | number>`count(*) filter (where ${overduePredicate})`.as('overdueCount'),
      sql<string[]>`coalesce(array_agg(${sql.ref('issue.id')} order by ${sql.ref('issue.id')}), '{}'::bigint[])`.as('issueIds'),
      sql<string[]>`coalesce(array_agg(${sql.ref('issue.task_id')} order by ${sql.ref('issue.task_id')}), '{}'::bigint[])`.as('taskIds'),
      sql<string[]>`coalesce(array_agg(${sql.ref('issue.id')} order by ${sql.ref('issue.id')}) filter (where ${overduePredicate}), '{}'::bigint[])`.as('overdueIssueIds'),
      sql<string[]>`coalesce(array_agg(${sql.ref('issue.task_id')} order by ${sql.ref('issue.task_id')}) filter (where ${overduePredicate}), '{}'::bigint[])`.as('overdueTaskIds'),
    ])
    .where('task.project_id', '=', String(params.projectId))
    .where('issue.status', 'in', openStatuses);
  if (params.sectionId !== undefined) query = query.where('area.section_id', '=', String(params.sectionId));
  if (params.areaId !== undefined) query = query.where('task.area_id', '=', String(params.areaId));
  if (areaIds !== null) query = query.where('task.area_id', 'in', areaIds.map(String));
  if (params.warning !== undefined) query = query.where(taskWarningCondition(params.warning));
  return query.groupBy('issue.level');
}

function makeAreaIssueQuery(params: QueryParsed<'OVERVIEW'>, areaIds: number[] | null, closedStatus: string) {
  let query = db.selectFrom('issue as issue')
    .innerJoin('task as task', 'task.id', 'issue.task_id')
    .innerJoin('area as area', 'area.id', 'task.area_id')
    .select([
      'task.area_id as areaId',
      sql<string[]>`coalesce(array_agg(${sql.ref('issue.id')} order by ${sql.ref('issue.id')}), '{}'::bigint[])`.as('issueIds'),
      sql<string[]>`coalesce(array_agg(${sql.ref('issue.task_id')} order by ${sql.ref('issue.task_id')}), '{}'::bigint[])`.as('taskIds'),
    ])
    .where('task.project_id', '=', String(params.projectId))
    .where('issue.status', '<>', closedStatus);
  if (params.sectionId !== undefined) query = query.where('area.section_id', '=', String(params.sectionId));
  if (params.areaId !== undefined) query = query.where('task.area_id', '=', String(params.areaId));
  if (areaIds !== null) query = query.where('task.area_id', 'in', areaIds.map(String));
  if (params.warning !== undefined) query = query.where(taskWarningCondition(params.warning));
  return query.groupBy('task.area_id');
}

function makeOverdueIssueQuery(
  params: QueryParsed<'OVERVIEW'>,
  areaIds: number[] | null,
  handlerStatuses: string[],
  resolvedStatus: string,
) {
  let query = db.selectFrom('issue as issue')
    .innerJoin('task as task', 'task.id', 'issue.task_id')
    .innerJoin('area as area', 'area.id', 'task.area_id')
    .innerJoin('project_threshold as threshold', 'threshold.project_id', 'task.project_id')
    .select(['issue.id as issueId', 'issue.task_id as taskId'])
    .where('task.project_id', '=', String(params.projectId))
    .where(issueOverduePredicate(handlerStatuses, resolvedStatus));
  if (params.sectionId !== undefined) query = query.where('area.section_id', '=', String(params.sectionId));
  if (params.areaId !== undefined) query = query.where('task.area_id', '=', String(params.areaId));
  if (areaIds !== null) query = query.where('task.area_id', 'in', areaIds.map(String));
  if (params.warning !== undefined) query = query.where(taskWarningCondition(params.warning));
  return query.orderBy('issue.id');
}

function makeQueueQuery(params: QueryParsed<'OVERVIEW'>, areaIds: number[] | null) {
  let query = db.selectFrom('v_inspection_queue as queue')
    .innerJoin('task as task', 'task.id', 'queue.task_id')
    .innerJoin('area as area', 'area.id', 'task.area_id')
    .select([
      (eb) => eb.fn.countAll().as('count'),
      sql<string | number | null>`max(${sql.ref('queue.waiting_hours')})`.as('longestWaitHours'),
      sql<string[]>`coalesce(array_agg(distinct ${sql.ref('queue.request_id')} order by ${sql.ref('queue.request_id')}), '{}'::bigint[])`.as('requestIds'),
      sql<string[]>`coalesce(array_agg(distinct ${sql.ref('task.id')} order by ${sql.ref('task.id')}), '{}'::bigint[])`.as('taskIds'),
    ])
    .where('queue.project_id', '=', String(params.projectId));
  if (params.sectionId !== undefined) query = query.where('area.section_id', '=', String(params.sectionId));
  if (params.areaId !== undefined) query = query.where('task.area_id', '=', String(params.areaId));
  if (areaIds !== null) query = query.where('task.area_id', 'in', areaIds.map(String));
  if (params.warning !== undefined) query = query.where(taskWarningCondition(params.warning));
  return query;
}

function makeFirstPassQuery(params: QueryParsed<'OVERVIEW'>, areaIds: number[] | null, passedConclusion: string) {
  let query = db.selectFrom('v_first_inspection as first')
    .innerJoin('task as task', 'task.id', 'first.task_id')
    .innerJoin('area as area', 'area.id', 'task.area_id')
    .select([
      (eb) => eb.fn.countAll().as('totalCount'),
      sql<string | number>`count(*) filter (where ${sql.ref('first.conclusion')} = ${sql.val(passedConclusion)})`.as('passedCount'),
      sql<string[]>`coalesce(array_agg(distinct ${sql.ref('task.id')} order by ${sql.ref('task.id')}), '{}'::bigint[])`.as('taskIds'),
    ])
    .where('first.project_id', '=', String(params.projectId))
    .where(sql<boolean>`
      (${sql.ref('first.recorded_at')} at time zone 'Asia/Ho_Chi_Minh')::date >= date_trunc('week', vn_today()::timestamp)::date
      and (${sql.ref('first.recorded_at')} at time zone 'Asia/Ho_Chi_Minh')::date < (date_trunc('week', vn_today()::timestamp) + interval '7 days')::date
    `);
  if (params.sectionId !== undefined) query = query.where('area.section_id', '=', String(params.sectionId));
  if (params.areaId !== undefined) query = query.where('task.area_id', '=', String(params.areaId));
  if (areaIds !== null) query = query.where('task.area_id', 'in', areaIds.map(String));
  if (params.warning !== undefined) query = query.where(taskWarningCondition(params.warning));
  return query;
}

function issueOverduePredicate(handlerStatuses: string[], resolvedStatus: string) {
  return sql<boolean>`(
    (${sql.ref('issue.status')} in (${sql.join(handlerStatuses.map((status) => sql.val(status)))})
      and ${sql.ref('issue.handler_since')} < now() - make_interval(hours => ${sql.ref('threshold.issue_resolve_hours')})
    ) or (
      ${sql.ref('issue.status')} = ${sql.val(resolvedStatus)}
      and ${sql.ref('issue.resolved_at')} < now() - make_interval(hours => ${sql.ref('threshold.issue_resolve_hours')})
    )
  )`;
}

function createFilters(
  base: TaskFilter,
  issueIdsByLevel: Record<IssueLevel, number[]>,
  overdueTaskIds: number[],
  overdueIssueIds: number[],
  queueRequestIds: number[],
  queueTaskIds: number[],
  firstPassTaskIds: number[],
) {
  return {
    tasksByStatus: Object.fromEntries(TASK_STATUSES.map((status) => [status, { ...base, status }])) as Record<TaskStatus, TaskFilter>,
    overdueTasks: { ...base, ids: overdueTaskIds.join(',') },
    openIssuesByLevel: Object.fromEntries(ISSUE_LEVELS.map((level) => [level, {
      projectId: base.projectId,
      level,
      ids: issueIdsByLevel[level].join(','),
    }])) as Record<IssueLevel, IssueFilter>,
    overdueIssues: { projectId: base.projectId, ids: overdueIssueIds.join(',') },
    inspectionQueue: {
      projectId: base.projectId,
      ...(base.areaId === undefined ? {} : { areaId: base.areaId }),
      requestIds: queueRequestIds.join(','),
    } satisfies QueueFilter,
    inspectionQueueTasks: { ...base, ids: queueTaskIds.join(',') },
    firstPassThisWeek: { ...base, ids: firstPassTaskIds.join(',') },
  };
}

function emptyOverview(base: TaskFilter, generatedAt: string, week: { start: string; end: string }, role: string | undefined) {
  const tasksByStatus = Object.fromEntries(TASK_STATUSES.map((status) => [status, 0])) as Record<TaskStatus, number>;
  const openIssuesByLevel = Object.fromEntries(ISSUE_LEVELS.map((level) => [level, 0])) as Record<IssueLevel, number>;
  const issueIdsByLevel = Object.fromEntries(ISSUE_LEVELS.map((level) => [level, [] as number[]])) as Record<IssueLevel, number[]>;
  return {
    generatedAt,
    tasksByStatus,
    totalTaskCount: 0,
    cancelledTaskCount: 0,
    completionByArea: [],
    overdueCount: 0,
    overdueTaskIds: [],
    openIssuesByLevel,
    openIssueIdsByLevel: issueIdsByLevel,
    openIssueTaskIdsByLevel: issueIdsByLevel,
    overdueIssuesByLevel: openIssuesByLevel,
    overdueIssueIdsByLevel: issueIdsByLevel,
    overdueIssueTaskIdsByLevel: issueIdsByLevel,
    overdueIssues: 0,
    overdueIssueIds: [],
    overdueIssueTaskIds: [],
    queueCount: 0,
    longestWaitHours: null,
    queueRequestIds: [],
    queueTaskIds: [],
    firstPassRateThisWeek: { rate: null, passedCount: 0, totalCount: 0, taskIds: [], weekStart: week.start, weekEnd: week.end },
    strip: {
      inProgress: { count: 0, taskIds: [], filter: { ...base, ids: '' } },
      behind: { count: 0, lateStartCount: 0, taskIds: [], filter: { ...base, ids: '' } },
      overdue: { count: 0, taskIds: [], filter: { ...base, warning: 'OVERDUE', ids: '' } },
      blockingIssues: { count: 0, overdueIssues: 0, issueIds: [], taskIds: [], filter: { projectId: base.projectId, ids: '' } },
      inspectionQueue: { count: 0, longestWaitHours: null, requestIds: [], taskIds: [], filter: { projectId: base.projectId, requestIds: '' } },
      suspended: { count: 0, taskIds: [], filter: { ...base, status: taskStatusForLabel('Tạm dừng'), ids: '' } },
    },
    actions: [],
    ...(role === 'QC' ? { readyForInspection: [] } : { behindTasks: [] }),
    upcoming: [],
    ...(role === 'PROJECT_MANAGER' || role === 'COORDINATOR' ? { areaGrid: { columns: [], rows: [] }, quantities: [], crews: [] } : {}),
    quality: {
      firstPassRateThisWeek: { rate: null, passedCount: 0, totalCount: 0, taskIds: [], weekStart: week.start, weekEnd: week.end },
      failsThisWeek: 0,
      consecutiveFailTasks: [],
      ...(role === 'QC' ? { recentFails: [], crewWithMostFails: null } : {}),
    },
    filters: createFilters(base, issueIdsByLevel, [], [], [], [], []),
  };
}

function taskStatusForLabel(label: string): TaskStatus {
  const status = TASK_STATUSES.find((candidate) => TASK_STATUS_LABEL[candidate] === label);
  if (!status) throw new Error(`Thiếu trạng thái Công việc: ${label}`);
  return status;
}

function issueStatusForLabel(label: string) {
  const status = ISSUE_STATUSES.find((candidate) => ISSUE_STATUS_LABEL[candidate] === label);
  if (!status) throw new Error(`Thiếu trạng thái vướng mắc: ${label}`);
  return status;
}

function toNumbers(values: string[] | number[] | null): number[] {
  return values?.map(Number) ?? [];
}

function toNumbersFromSingleRows<T extends Record<K, string | number | null>, K extends string>(rows: T[], key: K): number[] {
  return rows.map((row) => Number(row[key])).filter(Number.isFinite);
}

function getVietnameseWeek(): { start: string; end: string } {
  const localDate = getVietnameseToday();
  const [year, month, day] = localDate.split('-').map(Number);
  const start = new Date(Date.UTC(year!, month! - 1, day!));
  start.setUTCDate(start.getUTCDate() - ((start.getUTCDay() + 6) % 7));
  const end = new Date(start);
  end.setUTCDate(end.getUTCDate() + 6);
  return { start: start.toISOString().slice(0, 10), end: end.toISOString().slice(0, 10) };
}

function getVietnameseToday() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function dayDifference(from: string, to: string) {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

function pgDate(value: Date | string) {
  return value instanceof Date ? value.toISOString().slice(0, 10) : value.slice(0, 10);
}

function pgDateTime(value: Date | string) {
  return value instanceof Date ? value.toISOString() : value;
}
