import { CHECKLIST_GROUP_LABEL, CREW_CARD_NOTE, EXCEPTION_STATUSES, TASK_ACTION_RULES, TASK_STATUS_LABEL, type Blocker, type ChecklistGroup, type TaskCardDto, type TaskDetailDto, type TaskStatus } from '@vinacon/shared';
import { sql } from 'kysely';
import { ApiError } from '../db/errors';
import { db } from '../db/kysely';
import { TASK_START_BLOCKERS } from './TASK_START_BLOCKERS';
import { loadCrewReportAvailability, loadWithdrawDoneAllowed } from '../services/task-actions';
import { loadTaskCompleteBlockers } from '../services/task-complete-blockers';
import type { QueryHandler } from './types';

export const TASK: QueryHandler<'TASK'> = async (ctx, params) => {
  const task = await db
    .selectFrom('task as task')
    .innerJoin('area as area', 'area.id', 'task.area_id')
    .innerJoin('project_section as section', 'section.id', 'area.section_id')
    .innerJoin('work_type as workType', 'workType.id', 'task.work_type_id')
    .innerJoin('catalog_version as version', 'version.id', 'task.catalog_version_id')
    .leftJoin('v_task_tracking as tracking', 'tracking.task_id', 'task.id')
    .leftJoin('crew_assignment as assignment', (join) => join
      .onRef('assignment.task_id', '=', 'task.id')
      .on('assignment.revoked_at', 'is', null))
    .leftJoin('crew as crew', 'crew.id', 'assignment.crew_id')
    .leftJoin('crew_member as leader', (join) => join
      .onRef('leader.crew_id', '=', 'crew.id')
      .on('leader.role', '=', 'LEADER')
      .on('leader.valid_to', 'is', null))
    .leftJoin('account as leaderAccount', 'leaderAccount.id', 'leader.account_id')
    .leftJoin('account as assignedBy', 'assignedBy.id', 'assignment.assigned_by')
    .leftJoin('account as acceptedBy', 'acceptedBy.id', 'assignment.accepted_by')
    .select([
      'task.id as id',
      'task.project_id as projectId',
      'task.area_id as areaId',
      'area.code as areaCode',
      'area.name as areaName',
      'section.id as sectionId',
      'task.work_type_id as workTypeId',
      'workType.code as workTypeCode',
      'workType.name as workTypeName',
      'version.id as versionId',
      'version.version_no as catalogVersionNo',
      'task.code as code',
      'task.name as name',
      'task.description as description',
      'task.planned_start_date as plannedStartDate',
      'task.due_date as dueDate',
      'task.effective_due_date as effectiveDueDate',
      'task.suspended_days as suspendedDays',
      'task.progress_step as progressStep',
      'task.cumulative_quantity as cumulativeQuantity',
      'task.planned_quantity as plannedQuantity',
      'task.unit as unit',
      'task.technical_requirements as technicalRequirements',
      'task.reference_documents as referenceDocuments',
      'task.status as status',
      'tracking.is_due_soon as isDueSoon',
      'tracking.is_overdue as isOverdue',
      'tracking.open_blocking_issues as openBlockingIssues',
      'tracking.oldest_blocking_days as oldestBlockingDays',
      'tracking.oldest_blocking_content as oldestBlockingContent',
      'tracking.acceptance_overdue as acceptanceOverdue',
      'tracking.inspection_wait_overdue as inspectionWaitOverdue',
      'tracking.consecutive_fail_reached as consecutiveFailReached',
      'assignment.id as assignmentId',
      'assignment.crew_id as crewId',
      'crew.name as crewName',
      sql<string | null>`COALESCE("leaderAccount"."full_name", "leader"."full_name")`.as('leaderName'),
      'assignedBy.full_name as assignedByName',
      'assignment.assigned_at as assignedAt',
      'acceptedBy.full_name as acceptedByName',
      'assignment.accepted_at as acceptedAt',
    ])
    .where('task.id', '=', String(params.taskId))
    .executeTakeFirst();
  if (!task) throw new ApiError('NOT_FOUND', 'Không tìm thấy Công việc');
  const projectGrant = ctx.projects.get(Number(task.projectId));
  const isProjectManager = Boolean(projectGrant?.roles.has('PROJECT_MANAGER'));
  const isCoordinatorInProject = Boolean(projectGrant?.roles.has('COORDINATOR'));
  const coordinatorCanManageArea = isCoordinatorInProject
    && Boolean(projectGrant?.areaIds.has(Number(task.areaId)));
  const isQcInProject = Boolean(projectGrant?.roles.has('QC'));
  const isTaskCrewLeader = Boolean(projectGrant?.roles.has('CREW_LEADER'))
    && task.crewId !== null
    && Boolean(projectGrant?.crewIds.has(Number(task.crewId)));
  const projectStatus = projectGrant?.status;
  const areaHasCoordinator = task.status !== 'COMPLETED' || !isProjectManager
    ? true
    : Boolean(await db.selectFrom('area_assignment as assignment')
      .innerJoin('project_member as member', 'member.id', 'assignment.member_id')
      .innerJoin('account as account', 'account.id', 'member.account_id')
      .select('assignment.id')
      .where('assignment.project_id', '=', String(task.projectId))
      .where('assignment.area_id', '=', String(task.areaId))
      .where('assignment.valid_to', 'is', null)
      .where('member.role', '=', 'COORDINATOR')
      .where('member.valid_to', 'is', null)
      .where('account.status', '=', 'ACTIVE')
      .executeTakeFirst());

  const taskId = String(task.id);
  const versionId = String(task.versionId);
  const [everAssigned, predecessors, checklistRows, points, requests, inspections, pendingReview, exceptions, issueCount, latestCrewReport, suspendHistory, defects, progressRows, logRows] = await Promise.all([
    db.selectFrom('crew_assignment').select('id').where('task_id', '=', taskId).executeTakeFirst(),
    db.selectFrom('task_predecessor as predecessor')
      .innerJoin('task as predecessorTask', 'predecessorTask.id', 'predecessor.predecessor_id')
      .select(['predecessorTask.id as id', 'predecessorTask.code as code', 'predecessorTask.name as name', 'predecessorTask.status as status'])
      .where('predecessor.task_id', '=', taskId)
      .orderBy('predecessorTask.code')
      .execute(),
    db.selectFrom('checklist_item as item')
      .leftJoin('checklist_result as result', (join) => join
        .onRef('result.checklist_item_id', '=', 'item.id')
        .on('result.task_id', '=', taskId))
      .select([
        'item.id as itemId',
        'item.item_group as group',
        'item.content as content',
        'item.is_mandatory as isMandatory',
        'result.result as result',
        'result.waived_by_exception_id as waivedByExceptionId',
        'result.note as note',
        'result.recorded_at as recordedAt',
      ])
      .where('item.version_id', '=', versionId)
      .orderBy('item.item_group')
      .orderBy('item.sort_order')
      .execute(),
    db.selectFrom('inspection_point as point')
      .select([
        'point.id as id',
        'point.name as name',
        'point.timing as timing',
        sql<string | null>`latest_conclusion(${taskId}::bigint, "point"."id")`.as('latestConclusion'),
      ])
      .where('point.version_id', '=', versionId)
      .orderBy('point.sort_order')
      .execute(),
    db.selectFrom('inspection_request')
      .select(['id', 'inspection_point_id as pointId', 'request_type as type', 'is_supplementary as isSupplementary', 'status', 'queued_at as queuedAt'])
      .where('task_id', '=', taskId)
      .where('status', 'in', ['WAITING', 'ON_HOLD'])
      .orderBy('queued_at', 'desc')
      .execute(),
    db.selectFrom('inspection as inspection')
      .innerJoin('inspection_request as request', 'request.id', 'inspection.request_id')
      .innerJoin('account as inspector', 'inspector.id', 'inspection.inspector_id')
      .select([
        'inspection.id as id',
        'inspection.inspection_point_id as pointId',
        'request.is_supplementary as isSupplementary',
        'inspection.conclusion as conclusion',
        'inspection.apply_status as applyStatus',
        sql<boolean>`EXISTS (
          SELECT 1 FROM task_status_history history
          WHERE history.inspection_id = inspection.id
        )`.as('wasApplied'),
        'inspector.full_name as inspectorName',
        'inspection.recorded_at as recordedAt',
        'inspection.received_at as receivedAt',
        'inspection.previous_inspection_id as previousInspectionId',
        sql<number>`(
          SELECT COUNT(*)::int FROM inspection_photo photo
          WHERE photo.inspection_id = inspection.id
        )`.as('photoCount'),
      ])
      .where('inspection.task_id', '=', taskId)
      .orderBy('inspection.recorded_at', 'desc')
      .orderBy('inspection.id', 'desc')
      .execute(),
    db.selectFrom('review_request')
      .select(['id', 'reason_code as reasonCode', 'proposal', 'note', 'requested_at as requestedAt'])
      .where('task_id', '=', taskId)
      .where('status', '=', 'PENDING')
      .orderBy('requested_at', 'desc')
      .executeTakeFirst(),
    db.selectFrom('start_exception as exception')
      .innerJoin('account as requester', 'requester.id', 'exception.requested_by')
      .leftJoin('account as decider', 'decider.id', 'exception.decided_by')
      .select([
        'exception.id as id',
        'exception.status as status',
        'requester.full_name as requestedByName',
        'exception.requested_at as requestedAt',
        'exception.reason as reason',
        'exception.risk as risk',
        'exception.mitigation as mitigation',
        'decider.full_name as decidedByName',
        'exception.decided_at as decidedAt',
        'exception.decision_note as decisionNote',
        'exception.closed_at as closedAt',
        'exception.close_reason as closeReason',
      ])
      .where('exception.task_id', '=', taskId)
      .orderBy('exception.requested_at', 'desc')
      .orderBy('exception.id', 'desc')
      .execute(),
    db.selectFrom('issue')
      .select((eb) => eb.fn.countAll().as('count'))
      .where('task_id', '=', taskId)
      .where('status', '!=', 'CLOSED')
      .executeTakeFirstOrThrow(),
    db.selectFrom('crew_report')
      .select(['id', 'submission_no as submissionNo', 'summary', 'has_backlog as hasBacklog', 'backlog_note as backlogNote', 'is_proxy as isProxy', 'revision_reason as revisionReason'])
      .where('task_id', '=', taskId)
      .orderBy('submission_no', 'desc')
      .executeTakeFirst(),
    db.selectFrom('task_status_history')
      .select('reason')
      .where('task_id', '=', taskId)
      .where('action', '=', 'SUSPEND')
      .orderBy('id', 'desc')
      .executeTakeFirst(),
    db.selectFrom('inspection as inspection')
      .innerJoin('criterion_result as result', 'result.inspection_id', 'inspection.id')
      .innerJoin('inspection_criterion as criterion', 'criterion.id', 'result.criterion_id')
      .select([
        'inspection.id as inspectionId',
        'criterion.content as criterion',
        'result.defect_description as description',
      ])
      .where('inspection.task_id', '=', taskId)
      .where('inspection.conclusion', '=', 'FAIL')
      .where('inspection.apply_status', '!=', 'NOT_APPLIED')
      .where('result.result', '=', 'FAIL')
      .orderBy('inspection.recorded_at', 'desc')
      .orderBy('inspection.id', 'desc')
      .orderBy('criterion.sort_order', 'asc')
      .execute(),
    db.selectFrom('progress_update as update')
      .innerJoin('account as recorder', 'recorder.id', 'update.recorded_by')
      .select([
        'update.id as id',
        'update.step as step',
        'update.quantity_today as quantityToday',
        'update.is_applied as applied',
        'recorder.full_name as recordedByName',
        'update.recorded_at as recordedAt',
        'update.received_at as receivedAt',
      ])
      .where('update.task_id', '=', taskId)
      .orderBy('update.recorded_at', 'desc')
      .orderBy('update.id', 'desc')
      .execute(),
    db.selectFrom('daily_log as log')
      .innerJoin('account as recorder', 'recorder.id', 'log.recorded_by')
      .leftJoin('progress_update as update', 'update.id', 'log.progress_update_id')
      .select([
        'log.id as id',
          'log.corrects_log_id as correctsLogId',
        'log.log_date as logDate',
        'log.content as content',
        'log.worker_count as workerCount',
        'recorder.full_name as recordedByName',
        'log.recorded_at as recordedAt',
        'log.received_at as receivedAt',
        sql<boolean>`COALESCE("update"."is_applied", true)`.as('applied'),
      ])
      .where('log.task_id', '=', taskId)
      .orderBy('log.log_date', 'desc')
      .orderBy('log.recorded_at', 'desc')
      .orderBy('log.id', 'desc')
      .execute(),
  ]);

  let cumulativeQuantity = 0;
  const cumulativeById = new Map<number, number>();
  const receivedRows = [...progressRows].sort((left, right) =>
    new Date(left.receivedAt).getTime() - new Date(right.receivedAt).getTime());
  for (const row of receivedRows) {
    if (row.applied && row.quantityToday !== null) cumulativeQuantity += Number(row.quantityToday);
    cumulativeById.set(Number(row.id), cumulativeQuantity);
  }
  const progressUpdates: TaskDetailDto['progressUpdates'] = progressRows.map((row) => ({
    id: Number(row.id),
    step: row.step as TaskDetailDto['progressUpdates'][number]['step'],
    quantityToday: row.quantityToday === null ? null : Number(row.quantityToday),
    cumulativeQuantity: cumulativeById.get(Number(row.id)) ?? 0,
    applied: row.applied,
    recordedByName: row.recordedByName,
    recordedAt: formatDateTime(row.recordedAt),
    receivedAt: formatDateTime(row.receivedAt),
  }));
  const dailyLogs: TaskDetailDto['dailyLogs'] = logRows.map((row) => ({
    id: Number(row.id),
      correctsLogId: row.correctsLogId === null ? null : Number(row.correctsLogId),
    logDate: formatDate(row.logDate),
    content: row.content,
    workerCount: row.workerCount === null ? null : Number(row.workerCount),
    applied: row.applied,
    recordedByName: row.recordedByName,
    recordedAt: formatDateTime(row.recordedAt),
    receivedAt: formatDateTime(row.receivedAt),
  }));

  const exceptionItemRows = exceptions.length === 0 ? [] : await db.selectFrom('start_exception_item as exceptionItem')
    .leftJoin('checklist_item as checklistItem', 'checklistItem.id', 'exceptionItem.checklist_item_id')
    .leftJoin('task as predecessor', 'predecessor.id', 'exceptionItem.predecessor_task_id')
    .select([
      'exceptionItem.exception_id as exceptionId',
      'exceptionItem.checklist_item_id as checklistItemId',
      'exceptionItem.predecessor_task_id as predecessorTaskId',
      'checklistItem.item_group as checklistGroup',
      'checklistItem.content as checklistContent',
      'predecessor.code as predecessorCode',
      'predecessor.name as predecessorName',
      'predecessor.status as predecessorStatus',
    ])
    .where('exceptionItem.exception_id', 'in', exceptions.map((item) => String(item.id)))
    .orderBy('exceptionItem.id')
    .execute();

  const exceptionItemsById = new Map<number, TaskDetailDto['exceptions'][number]['items']>();
  for (const item of exceptionItemRows) {
    const key = Number(item.exceptionId);
    const items = exceptionItemsById.get(key) ?? [];
    if (item.checklistItemId !== null && item.checklistGroup !== null && item.checklistContent !== null) {
      items.push({
        kind: 'CHECKLIST',
        refId: Number(item.checklistItemId),
        description: `${CHECKLIST_GROUP_LABEL[item.checklistGroup as ChecklistGroup]} – ${item.checklistContent}`,
      });
    } else if (item.predecessorTaskId !== null && item.predecessorCode !== null && item.predecessorName !== null && item.predecessorStatus !== null) {
      items.push({
        kind: 'PREDECESSOR',
        refId: Number(item.predecessorTaskId),
        description: `Việc tiền nhiệm – ${item.predecessorCode} ${item.predecessorName}: ${TASK_STATUS_LABEL[item.predecessorStatus as TaskStatus]}`,
      });
    }
    exceptionItemsById.set(key, items);
  }
  const taskStartBlockers = await TASK_START_BLOCKERS(ctx, { taskId: Number(task.id) }) as Blocker[];
  const detailedExceptions: TaskDetailDto['exceptions'] = exceptions.map((item) => {
    const items = exceptionItemsById.get(Number(item.id)) ?? [];
    const requestedItems = new Set(items.map((exceptionItem) => `${exceptionItem.kind}:${exceptionItem.refId}`));
    return {
      id: Number(item.id),
      status: item.status as TaskDetailDto['exceptions'][number]['status'],
      requestedByName: item.requestedByName,
      requestedAt: formatDateTime(item.requestedAt),
      reason: item.reason,
      risk: item.risk,
      mitigation: item.mitigation,
      decidedByName: item.decidedByName,
      decidedAt: item.decidedAt === null ? null : formatDateTime(item.decidedAt),
      decisionNote: item.decisionNote,
      closedAt: item.closedAt === null ? null : formatDateTime(item.closedAt),
      closeReason: item.closeReason,
      items,
      stillBlocking: item.status === 'PENDING'
        ? taskStartBlockers.filter((blocker) => !requestedItems.has(`${blocker.kind}:${blocker.refId}`))
        : taskStartBlockers,
    };
  });

  const checklist = checklistRows.map((row) => ({
    itemId: Number(row.itemId),
    group: row.group as TaskDetailDto['checklist'][number]['group'],
    content: row.content,
    isMandatory: row.isMandatory,
    result: row.result as TaskDetailDto['checklist'][number]['result'],
    waived: row.waivedByExceptionId !== null,
    note: row.note,
    recordedAt: row.recordedAt === null ? null : formatDateTime(row.recordedAt),
  }));
  const waitingRequestByPoint = new Map<string, (typeof requests)[number]>();
  for (const request of requests) {
    const key = String(request.pointId);
    if (!waitingRequestByPoint.has(key)) waitingRequestByPoint.set(key, request);
  }
  const inspectionsByPoint = new Map<string, typeof inspections>();
  for (const inspection of inspections) {
    const key = String(inspection.pointId);
    inspectionsByPoint.set(key, [...(inspectionsByPoint.get(key) ?? []), inspection]);
  }
  const criteria = await db.selectFrom('inspection_criterion')
    .select(['id', 'point_id as pointId', 'content', 'method_tolerance as methodTolerance'])
    .where('point_id', 'in', points.map((point) => String(point.id)))
    .orderBy('sort_order')
    .execute();
  const criteriaByPoint = new Map<string, typeof criteria>();
  for (const criterion of criteria) {
    const key = String(criterion.pointId);
    criteriaByPoint.set(key, [...(criteriaByPoint.get(key) ?? []), criterion]);
  }
  const detailPoints: TaskDetailDto['points'] = points.map((point) => {
    const key = String(point.id);
    const request = waitingRequestByPoint.get(key);
    return {
      id: Number(point.id),
      name: point.name,
      timing: point.timing as TaskDetailDto['points'][number]['timing'],
      criteria: (criteriaByPoint.get(key) ?? []).map((criterion) => ({
        id: Number(criterion.id),
        content: criterion.content,
        methodTolerance: criterion.methodTolerance,
      })),
      latestConclusion: point.latestConclusion as TaskDetailDto['points'][number]['latestConclusion'],
      waitingRequest: request ? {
        id: Number(request.id),
        type: request.type as NonNullable<TaskDetailDto['points'][number]['waitingRequest']>['type'],
        isSupplementary: request.isSupplementary,
        status: request.status as NonNullable<TaskDetailDto['points'][number]['waitingRequest']>['status'],
        queuedAt: formatDateTime(request.queuedAt),
      } : null,
      inspections: (inspectionsByPoint.get(key) ?? []).map((inspection) => ({
        id: Number(inspection.id),
        pointId: Number(inspection.pointId),
        conclusion: inspection.conclusion as TaskDetailDto['points'][number]['inspections'][number]['conclusion'],
        applyStatus: (inspection.applyStatus === 'HELD' && inspection.wasApplied ? 'APPLIED' : inspection.applyStatus) as TaskDetailDto['points'][number]['inspections'][number]['applyStatus'],
        isSupplementary: inspection.isSupplementary,
        inspectorName: inspection.inspectorName,
        recordedAt: formatDateTime(inspection.recordedAt),
        receivedAt: formatDateTime(inspection.receivedAt),
        previousInspectionId: inspection.previousInspectionId === null ? null : Number(inspection.previousInspectionId),
        photoCount: Number(inspection.photoCount),
      })),
    };
  });

  const status = task.status as TaskStatus;
  const taskCompleteBlockers = status === 'CREW_REPORTED' && coordinatorCanManageArea
    ? await loadTaskCompleteBlockers(db, Number(task.id), ctx.accountId, ctx.channel)
    : [];
  const crewReportAvailability = status === 'PASSED'
    ? await loadCrewReportAvailability(db, [taskId])
    : { crewStillPresent: new Set<string>(), reopenedAndCrewGone: new Set<string>() };
  const withdrawDoneAllowed = status === 'CONSTRUCTION_DONE'
    && (await loadWithdrawDoneAllowed(db, [taskId])).has(taskId);
  const taskProjectStatus = projectStatus;
  const everAssignedValue = Boolean(everAssigned);
  const hasPendingException = exceptions.some((item) => item.status === EXCEPTION_STATUSES[0]);
  const hasRequestableBeforePoint = detailPoints.some((point) =>
    point.timing === 'BEFORE' && point.latestConclusion !== 'PASS' && point.waitingRequest === null,
  );
  const hasWaitingBeforeRequest = detailPoints.some((point) =>
    point.timing === 'BEFORE' && point.waitingRequest?.status === 'WAITING',
  );
  const hasWaitingRequest = detailPoints.some((point) =>
    point.waitingRequest?.status === 'WAITING',
  );
  const firstDefect = defects[0] ? {
    inspectionId: Number(defects[0].inspectionId),
    criterion: defects[0].criterion,
    description: defects[0].description ?? '',
  } : null;
  const attention: TaskCardDto['warnings']['attention'] = [];
  if (task.acceptanceOverdue) attention.push('ACCEPTANCE_OVERDUE');
  if (task.inspectionWaitOverdue) attention.push('INSPECTION_WAIT_OVERDUE');
  if (task.consecutiveFailReached) attention.push('CONSECUTIVE_FAIL');
  const hasAnyRoleOnTask = isProjectManager || isCoordinatorInProject || isQcInProject || isTaskCrewLeader;
  const allowedActions = hasAnyRoleOnTask
    ? TASK_ACTION_RULES
      .filter((rule) => {
        if (!rule.channels.includes(ctx.channel) || !rule.statuses.includes(status)) return false;
        const matchesManager = isProjectManager
          && rule.roles.includes('PROJECT_MANAGER')
          && ['EXCEPTION_DECIDE', 'CANCEL', 'REOPEN'].includes(rule.action);
        const matchesCoordinator = rule.roles.includes('COORDINATOR') && (
          (coordinatorCanManageArea
            && ['ASSIGN', 'EDIT_DRAFT', 'DELETE', 'CLONE', 'SET_PREDECESSORS', 'CHANGE_PLAN', 'SUSPEND', 'RESUME', 'REVOKE', 'REVIEW_DECIDE', 'SUBMIT_REPORT_PROXY', 'EXCEPTION_REQUEST', 'WRITE_LOG', 'CREATE_ISSUE', 'CONFIRM_COMPLETE', 'REQUEST_REVISION', 'REQUEST_SUPPLEMENTARY'].includes(rule.action))
          || (isCoordinatorInProject && ['WRITE_LOG', 'CREATE_ISSUE'].includes(rule.action))
        );
        const matchesQc = isQcInProject
          && rule.roles.includes('QC')
          && ['INSPECT', 'CREATE_ISSUE'].includes(rule.action);
        const matchesCrewLeader = isTaskCrewLeader
          && rule.roles.includes('CREW_LEADER')
          && ['ACCEPT', 'START', 'UPDATE_PROGRESS', 'REPORT_DONE', 'REPORT_FIXED', 'VIEW_DEFECTS', 'WITHDRAW_DONE', 'SUBMIT_REPORT', 'REVIEW_REQUEST', 'REVIEW_WITHDRAW', 'CHECKLIST', 'REQUEST_INSPECTION', 'WITHDRAW_INSPECTION_REQUEST', 'EXCEPTION_REQUEST', 'EXCEPTION_WITHDRAW', 'WRITE_LOG', 'CREATE_ISSUE'].includes(rule.action);
        return matchesManager || matchesCoordinator || matchesQc || matchesCrewLeader;
      })
      .filter((rule) => !rule.visibleIf?.includes('NEVER_ASSIGNED') || !everAssignedValue)
      .filter((rule) => !rule.visibleIf?.includes('EVER_ASSIGNED') || everAssignedValue)
      .filter((rule) => !rule.visibleIf?.includes('NO_PENDING_REVIEW') || !pendingReview)
      .filter((rule) => !rule.visibleIf?.includes('HAS_PENDING_REVIEW') || Boolean(pendingReview))
      .filter((rule) => !rule.visibleIf?.includes('HAS_PENDING_EXCEPTION') || hasPendingException)
      .filter((rule) => !rule.visibleIf?.includes('NO_PENDING_EXCEPTION') || !hasPendingException)
      .filter((rule) => !rule.visibleIf?.includes('HAS_REQUESTABLE_BEFORE_POINT') || hasRequestableBeforePoint)
      .filter((rule) => !rule.visibleIf?.includes('HAS_WAITING_BEFORE_REQUEST') || hasWaitingBeforeRequest)
      .filter((rule) => !rule.visibleIf?.includes('HAS_WAITING_REQUEST') || hasWaitingRequest)
      .filter((rule) => !rule.visibleIf?.includes('CREW_STILL_PRESENT') || crewReportAvailability.crewStillPresent.has(taskId))
      .filter((rule) => !rule.visibleIf?.includes('REOPENED_AND_CREW_GONE') || crewReportAvailability.reopenedAndCrewGone.has(taskId))
      .filter((rule) => !rule.visibleIf?.includes('WITHDRAW_DONE_ALLOWED') || withdrawDoneAllowed)
      .filter((rule, index, all) => all.findIndex((entry) => entry.action === rule.action) === index)
      .map((rule) => {
        const blockers: Blocker[] = rule.action === 'START'
          ? taskStartBlockers
          : rule.action === 'CONFIRM_COMPLETE' ? taskCompleteBlockers : [];
        const projectActive = taskProjectStatus === 'ACTIVE';
        const reopenDisabledReason = taskProjectStatus === 'CLOSED'
          ? 'Dự án Đã kết thúc; mở lại dự án trước'
          : !projectActive
            ? 'Chỉ thao tác khi dự án Đang thực hiện.'
            : !areaHasCoordinator
              ? 'Khu vực không còn Điều phối viên phụ trách; phân người trước (FR-43 (4))'
              : null;
        const ready = (rule.action !== 'START' && rule.action !== 'CONFIRM_COMPLETE') || blockers.length === 0;
        const selfConfirm = rule.action === 'CONFIRM_COMPLETE'
          && blockers.some((blocker) => blocker.kind === 'SELF_CONFIRM');
        const selfInspect = rule.action === 'INSPECT' && isTaskCrewLeader;
        return {
          action: rule.action,
          label: rule.label,
          command: rule.command,
          screen: rule.screen ?? null,
          primary: Boolean(rule.primary),
          enabled: rule.action === 'REOPEN'
            ? projectActive && areaHasCoordinator
            : rule.action === 'INSPECT'
              ? projectActive && !selfInspect
              : projectActive && ready,
          disabledReason: rule.action === 'REOPEN'
            ? reopenDisabledReason
            : !projectActive
              ? 'Chỉ thao tác khi dự án Đang thực hiện.'
              : selfInspect
                ? 'Bạn đang là Tổ trưởng của Tổ thực hiện; không tự kiểm, không tự xác nhận (RL-05)'
                : !ready && rule.action === 'CONFIRM_COMPLETE'
                  ? selfConfirm
                    ? 'Bạn đang là Tổ trưởng của Tổ thực hiện; không tự xác nhận Hoàn tất (RL-05).'
                    : `Còn ${blockers.length} mục phải xử lý trước`
                  : !ready ? `Còn ${blockers.length} điều kiện chưa đủ` : null,
          blockers,
        };
      })
    : [];

  return {
    id: Number(task.id),
    projectId: Number(task.projectId),
    areaId: Number(task.areaId),
    areaCode: task.areaCode,
    areaName: task.areaName,
    sectionId: Number(task.sectionId),
    workTypeId: Number(task.workTypeId),
    code: task.code,
    name: task.name,
    status,
    plannedStartDate: formatDate(task.plannedStartDate),
    effectiveDueDate: formatDate(task.effectiveDueDate ?? task.dueDate),
    dueDate: formatDate(task.dueDate),
    suspendedDays: Number(task.suspendedDays),
    progressStep: task.progressStep as TaskCardDto['progressStep'],
    cumulativeQuantity: Number(task.cumulativeQuantity),
    plannedQuantity: task.plannedQuantity === null ? null : Number(task.plannedQuantity),
    unit: task.unit,
    warnings: {
      dueSoon: Boolean(task.isDueSoon),
      overdue: Boolean(task.isOverdue),
      blockingIssue: Number(task.openBlockingIssues ?? 0) > 0
        ? { content: task.oldestBlockingContent ?? '', daysOpen: Number(task.oldestBlockingDays ?? 0) }
        : null,
      attention,
    },
    firstDefect: status === 'REWORK_REQUIRED' ? firstDefect : null,
    suspendReason: status === 'SUSPENDED' ? suspendHistory?.reason ?? null : null,
    cardNote: CREW_CARD_NOTE[status] ?? null,
    description: task.description,
    technicalRequirements: task.technicalRequirements,
    referenceDocuments: task.referenceDocuments,
    workTypeCode: task.workTypeCode,
    workTypeName: task.workTypeName,
    catalogVersionNo: Number(task.catalogVersionNo),
    crewId: task.crewId === null ? null : Number(task.crewId),
    crewName: task.crewName,
    assignment: task.assignmentId === null ? null : {
      id: Number(task.assignmentId),
      crewId: Number(task.crewId),
      crewName: task.crewName ?? '',
      leaderName: task.leaderName,
      assignedByName: task.assignedByName ?? '',
      assignedAt: formatDateTime(task.assignedAt!),
      acceptedByName: task.acceptedByName,
      acceptedAt: task.acceptedAt === null ? null : formatDateTime(task.acceptedAt),
    },
    everAssigned: everAssignedValue,
    predecessors: predecessors.map((item) => ({ ...item, id: Number(item.id), status: item.status as TaskStatus })),
    checklist,
    points: detailPoints,
    progressUpdates,
    dailyLogs,
    pendingReview: pendingReview ? {
      id: Number(pendingReview.id),
      reasonCode: pendingReview.reasonCode as NonNullable<TaskDetailDto['pendingReview']>['reasonCode'],
      proposal: pendingReview.proposal as NonNullable<TaskDetailDto['pendingReview']>['proposal'],
      note: pendingReview.note,
      requestedAt: formatDateTime(pendingReview.requestedAt),
    } : null,
    exceptions: detailedExceptions,
    openIssueCount: Number(issueCount.count),
    latestCrewReport: latestCrewReport ? {
      id: Number(latestCrewReport.id),
      submissionNo: Number(latestCrewReport.submissionNo),
      summary: latestCrewReport.summary,
      hasBacklog: latestCrewReport.hasBacklog,
      backlogNote: latestCrewReport.backlogNote,
      isProxy: latestCrewReport.isProxy,
      revisionReason: latestCrewReport.revisionReason,
    } : null,
    allowedActions,
  } satisfies TaskDetailDto;
};

function formatDate(value: Date | string): string {
  return value instanceof Date
    ? new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(value)
    : value.slice(0, 10);
}

function formatDateTime(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : value;
}
