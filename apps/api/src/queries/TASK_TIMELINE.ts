import {
  APPLY_STATUS_LABEL,
  CHECKLIST_RESULT_LABEL,
  CONCLUSION_LABEL,
  ISSUE_LEVEL_LABEL,
  ISSUE_STATUS_LABEL,
  POINT_TIMING_LABEL,
  PROGRESS_STEP_LABEL,
  REVIEW_DECISION_LABEL,
  REVIEW_REASON_LABEL,
  TASK_ACTION_RULES,
  TASK_STATUS_LABEL,
  TRANSITION_ACTION_LABEL,
  type TaskStatus,
  type TaskTransitionAction,
  type TimelineItem,
} from '@vinacon/shared';
import { ApiError } from '../db/errors';
import { db } from '../db/kysely';
import type { QueryHandler } from './types';

const changeFields = [
  ['name', 'Tên Công việc'],
  ['description', 'Nội dung công việc'],
  ['planned_start_date', 'Ngày bắt đầu dự kiến'],
  ['due_date', 'Hạn'],
  ['planned_quantity', 'Khối lượng dự kiến'],
  ['unit', 'Đơn vị'],
  ['technical_requirements', 'Yêu cầu kỹ thuật'],
  ['reference_documents', 'Tài liệu tham chiếu'],
] as const;
const cancelActionLabel = TASK_ACTION_RULES.find((rule) => rule.action === 'CANCEL')!.label;

interface AuditRow {
  id: string;
  action: string;
  actorId: string | null;
  actorName: string | null;
  actorRole: string | null;
  deviceTime: Date | string | null;
  newValues: unknown;
  oldValues: unknown;
  reason: string | null;
  objectId: string;
  occurredAt: Date | string;
}

export const TASK_TIMELINE: QueryHandler<'TASK_TIMELINE'> = async (_ctx, params) => {
  const taskId = String(params.taskId);
  const task = await db.selectFrom('task')
    .select(['id', 'project_id as projectId', 'unit'])
    .where('id', '=', taskId)
    .executeTakeFirst();
  if (!task) throw new ApiError('NOT_FOUND', 'Không tìm thấy Công việc');

  const [historyRows, assignments, checklistRows, exceptions, reviews, progressRows, logRows, inspections, issues, reports, taskAudits, predecessorAudits] = await Promise.all([
    db.selectFrom('task_status_history as history')
      .leftJoin('account as actor', 'actor.id', 'history.changed_by')
      .select([
        'history.id as id',
        'history.action as action',
        'history.from_status as fromStatus',
        'history.to_status as toStatus',
        'history.changed_by as changedBy',
        'history.device_time as deviceTime',
        'history.reason as reason',
        'history.changed_at as changedAt',
        'actor.full_name as actorName',
      ])
      .where('history.task_id', '=', taskId)
      .orderBy('history.changed_at', 'asc')
      .orderBy('history.id', 'asc')
      .execute(),
    db.selectFrom('crew_assignment as assignment')
      .innerJoin('crew', 'crew.id', 'assignment.crew_id')
      .leftJoin('account as assigner', 'assigner.id', 'assignment.assigned_by')
      .leftJoin('account as accepter', 'accepter.id', 'assignment.accepted_by')
      .leftJoin('account as revoker', 'revoker.id', 'assignment.revoked_by')
      .select([
        'assignment.id as id',
        'assignment.assigned_at as assignedAt',
        'assignment.accepted_at as acceptedAt',
        'assignment.revoked_at as revokedAt',
        'assignment.revoke_reason as revokeReason',
        'crew.code as crewCode',
        'crew.name as crewName',
        'assigner.full_name as assignerName',
        'accepter.full_name as accepterName',
        'revoker.full_name as revokerName',
      ])
      .where('assignment.task_id', '=', taskId)
      .orderBy('assignment.assigned_at', 'asc')
      .orderBy('assignment.id', 'asc')
      .execute(),
    db.selectFrom('checklist_result as result')
      .innerJoin('checklist_item as item', 'item.id', 'result.checklist_item_id')
      .leftJoin('account as checker', 'checker.id', 'result.recorded_by')
      .select([
        'result.id as id',
        'result.checklist_item_id as itemId',
        'result.result as result',
        'result.waived_by_exception_id as waivedByExceptionId',
        'result.note as note',
        'result.recorded_at as recordedAt',
        'result.recorded_by as recordedBy',
        'item.content as content',
        'checker.full_name as checkerName',
      ])
      .where('result.task_id', '=', taskId)
      .orderBy('result.recorded_at', 'asc')
      .orderBy('result.id', 'asc')
      .execute(),
    db.selectFrom('start_exception as exception')
      .leftJoin('account as requester', 'requester.id', 'exception.requested_by')
      .leftJoin('account as decider', 'decider.id', 'exception.decided_by')
      .select([
        'exception.id as id',
        'exception.status as status',
        'exception.requested_by as requestedBy',
        'exception.requested_at as requestedAt',
        'exception.reason as reason',
        'exception.decided_by as decidedBy',
        'exception.decided_at as decidedAt',
        'exception.decision_note as decisionNote',
        'exception.closed_at as closedAt',
        'exception.close_reason as closeReason',
        'requester.full_name as requesterName',
        'decider.full_name as deciderName',
      ])
      .where('exception.task_id', '=', taskId)
      .orderBy('exception.requested_at', 'asc')
      .orderBy('exception.id', 'asc')
      .execute(),
    db.selectFrom('review_request as review')
      .leftJoin('account as requester', 'requester.id', 'review.requested_by')
      .leftJoin('account as decider', 'decider.id', 'review.decided_by')
      .select([
        'review.id as id',
        'review.reason_code as reasonCode',
        'review.requested_by as requestedBy',
        'review.requested_at as requestedAt',
        'review.note as note',
        'review.decision as decision',
        'review.decided_by as decidedBy',
        'review.decided_at as decidedAt',
        'review.response as response',
        'review.withdrawn_at as withdrawnAt',
        'review.withdraw_reason as withdrawReason',
        'requester.full_name as requesterName',
        'decider.full_name as deciderName',
      ])
      .where('review.task_id', '=', taskId)
      .orderBy('review.requested_at', 'asc')
      .orderBy('review.id', 'asc')
      .execute(),
    db.selectFrom('progress_update as progress')
      .leftJoin('account as recorder', 'recorder.id', 'progress.recorded_by')
      .leftJoin('daily_log as linkedLog', 'linkedLog.progress_update_id', 'progress.id')
      .select([
        'progress.id as id',
        'progress.step as step',
        'progress.quantity_today as quantityToday',
        'progress.is_applied as isApplied',
        'progress.recorded_at as recordedAt',
        'progress.received_at as receivedAt',
        'recorder.full_name as recorderName',
        'linkedLog.content as logContent',
        'linkedLog.worker_count as workerCount',
      ])
      .where('progress.task_id', '=', taskId)
      .orderBy('progress.recorded_at', 'asc')
      .orderBy('progress.id', 'asc')
      .execute(),
    db.selectFrom('daily_log as log')
      .leftJoin('account as recorder', 'recorder.id', 'log.recorded_by')
      .select([
        'log.id as id',
        'log.content as content',
        'log.corrects_log_id as correctsLogId',
        'log.progress_update_id as progressUpdateId',
        'log.worker_count as workerCount',
        'log.recorded_at as recordedAt',
        'log.received_at as receivedAt',
        'recorder.full_name as recorderName',
      ])
      .where('log.task_id', '=', taskId)
      .orderBy('log.recorded_at', 'asc')
      .orderBy('log.id', 'asc')
      .execute(),
    db.selectFrom('inspection as inspection')
      .innerJoin('inspection_point as point', 'point.id', 'inspection.inspection_point_id')
      .leftJoin('account as inspector', 'inspector.id', 'inspection.inspector_id')
      .select([
        'inspection.id as id',
        'inspection.inspection_point_id as pointId',
        'inspection.conclusion as conclusion',
        'inspection.apply_status as applyStatus',
        'inspection.recorded_at as recordedAt',
        'inspection.received_at as receivedAt',
        'inspection.remark as remark',
        'point.name as pointName',
        'point.timing as timing',
        'inspector.full_name as inspectorName',
      ])
      .where('inspection.task_id', '=', taskId)
      .orderBy('inspection.recorded_at', 'asc')
      .orderBy('inspection.id', 'asc')
      .execute(),
    db.selectFrom('issue as issue')
      .leftJoin('account as reporter', 'reporter.id', 'issue.reporter_id')
      .select([
        'issue.id as id',
        'issue.content as content',
        'issue.status as status',
        'issue.level as level',
        'issue.recorded_at as recordedAt',
        'issue.received_at as receivedAt',
        'issue.reporter_id as reporterId',
        'issue.resolution as resolution',
        'reporter.full_name as reporterName',
      ])
      .where('issue.task_id', '=', taskId)
      .orderBy('issue.recorded_at', 'asc')
      .orderBy('issue.id', 'asc')
      .execute(),
    db.selectFrom('crew_report as report')
      .leftJoin('account as submitter', 'submitter.id', 'report.submitted_by')
      .leftJoin('account as reviewer', 'reviewer.id', 'report.reviewed_by')
      .select([
        'report.id as id',
        'report.submission_no as submissionNo',
        'report.is_proxy as isProxy',
        'report.proxy_reason as proxyReason',
        'report.backlog_note as backlogNote',
        'report.summary as summary',
        'report.submitted_by as submittedBy',
        'report.submitted_at as submittedAt',
        'report.reviewed_by as reviewedBy',
        'report.reviewed_at as reviewedAt',
        'report.revision_reason as revisionReason',
        'submitter.full_name as submitterName',
        'reviewer.full_name as reviewerName',
      ])
      .where('report.task_id', '=', taskId)
      .orderBy('report.submitted_at', 'asc')
      .orderBy('report.id', 'asc')
      .execute(),
    loadAuditRows('task', [taskId]),
    loadPredecessorAudits(taskId),
  ]);

  const [assignmentAudits, checklistAudits, exceptionAudits, reviewAudits, issueAudits] = await Promise.all([
    loadAuditRows('crew_assignment', assignments.map((row) => String(row.id))),
    loadAuditRows('checklist_result', checklistRows.map((row) => String(row.id))),
    loadAuditRows('start_exception', exceptions.map((row) => String(row.id))),
    loadAuditRows('review_request', reviews.map((row) => String(row.id))),
    loadAuditRows('issue', issues.map((row) => String(row.id))),
  ]);

  const inspectionPhotoCounts = await loadInspectionPhotoCounts(inspections.map((row) => String(row.id)));
  const predecessorIds = [...new Set(predecessorAudits.map((row) => predecessorId(row)).filter((id): id is string => id !== null))];
  const predecessorTasks = predecessorIds.length === 0
    ? []
    : await db.selectFrom('task').select(['id', 'code', 'name']).where('id', 'in', predecessorIds).execute();
  const predecessorNameById = new Map(predecessorTasks.map((row) => [String(row.id), `${row.code} · ${row.name}`]));

  const items: TimelineItem[] = [];

  // ASSIGN, ACCEPT, REVOKE are represented by the richer crew_assignment events below.
  // Inspection and report transitions are represented by their source records to avoid duplicate timeline rows.
  const detailedTransitionActions = new Set(['ASSIGN', 'ACCEPT', 'REVOKE', 'INSPECT_PASS', 'INSPECT_FAIL', 'SUBMIT_REPORT', 'REQUEST_REVISION']);
  for (const row of historyRows) {
    if (detailedTransitionActions.has(row.action)) continue;
    const serverTime = formatDateTime(row.changedAt);
    const deviceTime = row.deviceTime === null ? null : formatDateTime(row.deviceTime);
    const fromStatus = row.fromStatus as TaskStatus | null;
    const toStatus = row.toStatus as TaskStatus;
    const title = row.action === 'CREATE'
      ? `${TRANSITION_ACTION_LABEL.CREATE} → ${TASK_STATUS_LABEL[toStatus]}`
      : row.action === 'CANCEL'
        ? `${cancelActionLabel} · ${fromStatus ? TASK_STATUS_LABEL[fromStatus] : '—'} → ${TASK_STATUS_LABEL[toStatus]}`
        : `${TRANSITION_ACTION_LABEL[row.action as TaskTransitionAction] ?? row.action} · ${fromStatus ? TASK_STATUS_LABEL[fromStatus] : '—'} → ${TASK_STATUS_LABEL[toStatus]}`;
    const audit = findAudit(taskAudits, row.changedBy, row.changedAt);
    items.push({
      at: deviceTime ?? serverTime,
      deviceTime,
      receivedAt: deviceTime ? serverTime : null,
      actorName: row.actorName ?? (row.changedBy === null ? 'Hệ thống' : 'Tài khoản không còn hiệu lực'),
      actorRole: audit?.actorRole ?? null,
      kind: 'STATUS',
      title,
      reason: row.reason,
      refId: Number(row.id),
    });
  }

  for (const row of assignments) {
    const crewLabel = `${row.crewCode} · ${row.crewName}`;
    const id = String(row.id);
    const assignmentAudit = assignmentAudits.filter((audit) => audit.objectId === id);
    const assignAudit = assignmentAudit.find((audit) => audit.action === 'ASSIGN');
    items.push(makeItem(
      row.assignedAt,
      assignAudit?.deviceTime ?? null,
      assignAudit?.deviceTime ? assignAudit.occurredAt : null,
      row.assignerName ?? 'Tài khoản không còn hiệu lực',
      assignAudit?.actorRole ?? null,
      'ASSIGNMENT',
      `Giao ${crewLabel}`,
      null,
      Number(row.id),
    ));
    if (row.acceptedAt !== null) {
      const acceptAudit = assignmentAudit.find((audit) => audit.action === 'ACCEPT');
      items.push(makeItem(
        row.acceptedAt,
        acceptAudit?.deviceTime ?? null,
        acceptAudit?.deviceTime ? acceptAudit.occurredAt : null,
        row.accepterName ?? 'Tài khoản không còn hiệu lực',
        acceptAudit?.actorRole ?? 'CREW_LEADER',
        'ASSIGNMENT',
        `Tiếp nhận · ${crewLabel}`,
        null,
        Number(row.id),
      ));
    }
    if (row.revokedAt !== null) {
      const revokeAudit = assignmentAudit.find((audit) => audit.action === 'REVOKE');
      items.push(makeItem(
        row.revokedAt,
        revokeAudit?.deviceTime ?? null,
        revokeAudit?.deviceTime ? revokeAudit.occurredAt : null,
        row.revokerName ?? 'Tài khoản không còn hiệu lực',
        revokeAudit?.actorRole ?? null,
        'ASSIGNMENT',
        `Thu hồi khỏi ${crewLabel}`,
        row.revokeReason,
        Number(row.id),
      ));
    }
  }

  for (const row of checklistRows) {
    const auditRows = checklistAudits.filter((audit) => audit.objectId === String(row.id));
    const events: Array<AuditRow | null> = auditRows.length > 0 ? auditRows : [null];
    for (const audit of events) {
      const oldValues = asRecord(audit?.oldValues);
      const newValues = asRecord(audit?.newValues);
      const rawResult = newValues.result ?? oldValues.result ?? row.result;
      const waived = (newValues.waived_by_exception_id ?? oldValues.waived_by_exception_id ?? row.waivedByExceptionId) !== null;
      const result = waived ? CHECKLIST_RESULT_LABEL.WAIVED : CHECKLIST_RESULT_LABEL[rawResult === 'PASS' ? 'PASS' : 'NOT_PASS'];
      const occurredAt = audit?.occurredAt ?? row.recordedAt;
      if (occurredAt === null) continue;
      const deviceTime = audit?.deviceTime ?? null;
      const serverTime = formatDateTime(occurredAt);
      items.push({
        at: deviceTime ? formatDateTime(deviceTime) : serverTime,
        deviceTime: deviceTime ? formatDateTime(deviceTime) : null,
        receivedAt: deviceTime ? serverTime : null,
        actorName: audit?.actorName ?? row.checkerName ?? 'Tài khoản không còn hiệu lực',
        actorRole: audit?.actorRole ?? 'CREW_LEADER',
        kind: 'CHECKLIST',
        title: `Rà điều kiện: ${row.content} – ${result}`,
        reason: textOrNull(newValues.note ?? oldValues.note ?? row.note),
        refId: Number(row.id),
      });
    }
  }

  for (const row of exceptions) {
    const id = String(row.id);
    const requestAudit = exceptionAudits.find((audit) => audit.objectId === id && audit.action === 'EXCEPTION_REQUEST');
    items.push(makeItem(
      row.requestedAt,
      requestAudit?.deviceTime ?? null,
      requestAudit?.deviceTime ? requestAudit.occurredAt : null,
      row.requesterName ?? 'Tài khoản không còn hiệu lực',
      requestAudit?.actorRole ?? null,
      'EXCEPTION',
      'Xin ngoại lệ điều kiện bắt đầu',
      row.reason,
      Number(row.id),
    ));
    if (row.decidedAt !== null) {
      const decisionAudit = exceptionAudits.find((audit) => audit.objectId === id && audit.action === 'APPROVE_EXCEPTION');
      items.push(makeItem(
        row.decidedAt,
        decisionAudit?.deviceTime ?? null,
        decisionAudit?.deviceTime ? decisionAudit.occurredAt : null,
        row.deciderName ?? 'Tài khoản không còn hiệu lực',
        decisionAudit?.actorRole ?? 'PROJECT_MANAGER',
        'EXCEPTION',
        row.status === 'APPROVED' ? 'Duyệt ngoại lệ' : 'Không duyệt ngoại lệ',
        row.decisionNote,
        Number(row.id),
      ));
    }
    if (row.closedAt !== null) {
      const closeAudit = exceptionAudits.find((audit) => audit.objectId === id
        && ['EXCEPTION_WITHDRAW', 'REVOKE_CLEANUP', 'CANCEL_CLEANUP'].includes(audit.action));
      items.push(makeItem(
        row.closedAt,
        closeAudit?.deviceTime ?? null,
        closeAudit?.deviceTime ? closeAudit.occurredAt : null,
        closeAudit?.actorName ?? row.requesterName ?? 'Tài khoản không còn hiệu lực',
        closeAudit?.actorRole ?? null,
        'EXCEPTION',
        row.status === 'EXPIRED' ? 'Ngoại lệ hết hiệu lực' : 'Rút yêu cầu ngoại lệ',
        row.closeReason,
        Number(row.id),
      ));
    }
  }

  for (const row of reviews) {
    const id = String(row.id);
    const requestAudit = reviewAudits.find((audit) => audit.objectId === id && audit.action === 'REVIEW_REQUEST_CREATE');
    const reasonLabel = REVIEW_REASON_LABEL[row.reasonCode as keyof typeof REVIEW_REASON_LABEL] ?? row.reasonCode;
    items.push(makeItem(
      row.requestedAt,
      requestAudit?.deviceTime ?? null,
      requestAudit?.deviceTime ? requestAudit.occurredAt : null,
      row.requesterName ?? 'Tài khoản không còn hiệu lực',
      requestAudit?.actorRole ?? 'CREW_LEADER',
      'REVIEW',
      `Yêu cầu xem xét: ${reasonLabel}`,
      row.note,
      Number(row.id),
    ));
    if (row.decidedAt !== null && row.decision !== null) {
      const decisionAudit = reviewAudits.find((audit) => audit.objectId === id && audit.action === 'REVIEW_REQUEST_DECIDE');
      items.push(makeItem(
        row.decidedAt,
        decisionAudit?.deviceTime ?? null,
        decisionAudit?.deviceTime ? decisionAudit.occurredAt : null,
        row.deciderName ?? 'Tài khoản không còn hiệu lực',
        decisionAudit?.actorRole ?? 'COORDINATOR',
        'REVIEW',
        `Xét: ${REVIEW_DECISION_LABEL[row.decision as keyof typeof REVIEW_DECISION_LABEL] ?? row.decision}`,
        row.response,
        Number(row.id),
      ));
    }
    if (row.withdrawnAt !== null) {
      const withdrawal = reviewAudits.find((audit) => audit.objectId === id && audit.action === 'REVIEW_REQUEST_WITHDRAW');
      items.push(makeItem(
        row.withdrawnAt,
        withdrawal?.deviceTime ?? null,
        withdrawal?.deviceTime ? withdrawal.occurredAt : null,
        withdrawal?.actorName ?? row.requesterName ?? 'Tài khoản không còn hiệu lực',
        withdrawal?.actorRole ?? 'CREW_LEADER',
        'REVIEW',
        'Rút yêu cầu xem xét',
        row.withdrawReason,
        Number(row.id),
      ));
    }
  }

  for (const row of progressRows) {
    const quantity = row.quantityToday === null ? '' : ` · +${formatQuantity(row.quantityToday)}${task.unit ? ` ${task.unit}` : ''}`;
    const log = row.logContent ? `; nhật ký: ${row.logContent}${row.workerCount === null ? '' : `, ${row.workerCount} người`}` : '';
    const unapplied = row.isApplied ? '' : ' (không áp dụng)';
    items.push(makeItem(
      row.recordedAt,
      row.recordedAt,
      row.receivedAt,
      row.recorderName ?? 'Tài khoản không còn hiệu lực',
      'CREW_LEADER',
      'PROGRESS',
      `Cập nhật tiến độ ${PROGRESS_STEP_LABEL[row.step as keyof typeof PROGRESS_STEP_LABEL] ?? row.step}${quantity}${log}${unapplied}`,
      null,
      Number(row.id),
    ));
  }

  for (const row of logRows) {
    if (row.progressUpdateId !== null) continue;
    items.push(makeItem(
      row.recordedAt,
      row.recordedAt,
      row.receivedAt,
      row.recorderName ?? 'Tài khoản không còn hiệu lực',
      'CREW_LEADER',
      'LOG',
      `${row.correctsLogId === null ? 'Nhật ký: ' : 'Đính chính nhật ký: '}${row.content}`,
      row.workerCount === null ? null : `Số người: ${row.workerCount}`,
      Number(row.id),
    ));
  }

  const inspectionAttemptByPoint = new Map<string, number>();
  for (const row of inspections) {
    const applySuffix = APPLY_STATUS_LABEL[row.applyStatus as keyof typeof APPLY_STATUS_LABEL];
    const photoCount = inspectionPhotoCounts.get(String(row.id)) ?? 0;
    const pointId = String(row.pointId);
    const attemptNo = (inspectionAttemptByPoint.get(pointId) ?? 0) + 1;
    inspectionAttemptByPoint.set(pointId, attemptNo);
    const timingLabel = POINT_TIMING_LABEL[row.timing as keyof typeof POINT_TIMING_LABEL];
    const detail = `${row.pointName}${timingLabel ? ` · ${timingLabel}` : ''}`;
    items.push(makeItem(
      row.recordedAt,
      row.recordedAt,
      row.receivedAt,
      row.inspectorName ?? 'Tài khoản không còn hiệu lực',
      'QC',
      'INSPECTION',
      `Kiểm ${detail} · Lần ${attemptNo}: ${CONCLUSION_LABEL[row.conclusion as keyof typeof CONCLUSION_LABEL]}${applySuffix ? ` (${applySuffix})` : ''}${photoCount > 0 ? ` · ${photoCount} ảnh` : ''}`,
      row.remark,
      Number(row.id),
    ));
  }

  for (const row of issues) {
    const id = String(row.id);
    const creationAudit = issueAudits.find((audit) => audit.objectId === id && audit.action === 'ISSUE_CREATE');
    const creationValues = asRecord(creationAudit?.newValues);
    const creationStatus = textOrNull(creationValues.status) ?? row.status;
    items.push(makeItem(
      row.recordedAt,
      row.recordedAt,
      row.receivedAt,
      row.reporterName ?? 'Tài khoản không còn hiệu lực',
      creationAudit?.actorRole ?? null,
      'ISSUE',
      `Vướng mắc: ${row.content} – ${ISSUE_STATUS_LABEL[creationStatus as keyof typeof ISSUE_STATUS_LABEL] ?? creationStatus}`,
      textOrNull(creationValues.resolution),
      Number(row.id),
    ));
    for (const audit of issueAudits.filter((entry) => entry.objectId === id && entry.action !== 'ISSUE_CREATE')) {
      const newValues = asRecord(audit.newValues);
      const oldValues = asRecord(audit.oldValues);
      const nextStatus = textOrNull(newValues.status) ?? row.status;
      const nextLevel = textOrNull(newValues.level);
      const title = issueAuditTitle(audit.action, newValues, oldValues, nextStatus, nextLevel);
      items.push(makeItem(
        audit.occurredAt,
        audit.deviceTime,
        audit.deviceTime ? audit.occurredAt : null,
        audit.actorName ?? 'Tài khoản không còn hiệu lực',
        audit.actorRole,
        'ISSUE',
        title,
        audit.reason ?? textOrNull(newValues.resolution),
        Number(row.id),
      ));
    }
  }

  for (const row of reports) {
    items.push(makeItem(
      row.submittedAt,
      null,
      null,
      row.submitterName ?? 'Tài khoản không còn hiệu lực',
      row.isProxy ? 'COORDINATOR' : 'CREW_LEADER',
      'CREW_REPORT',
      `${TRANSITION_ACTION_LABEL.SUBMIT_REPORT} lần ${row.submissionNo}${row.isProxy ? ' (gửi thay)' : ''}`,
      row.proxyReason ?? row.backlogNote ?? row.summary,
      Number(row.id),
    ));
    if (row.reviewedAt !== null && row.revisionReason !== null) {
      items.push(makeItem(
        row.reviewedAt,
        null,
        null,
        row.reviewerName ?? 'Tài khoản không còn hiệu lực',
        'COORDINATOR',
        'CREW_REPORT',
        `${TRANSITION_ACTION_LABEL.REQUEST_REVISION} báo cáo cấp tổ lần ${row.submissionNo}`,
        row.revisionReason,
        Number(row.id),
      ));
    }
  }

  for (const audit of taskAudits) {
    if (!['TASK_CHANGE_PLAN', 'TASK_UPDATE_DRAFT'].includes(audit.action)) continue;
    const oldValues = asRecord(audit.oldValues);
    const newValues = asRecord(audit.newValues);
    const changes = changeFields.flatMap(([key, label]) => {
      if (!(key in newValues)) return [];
      return [`${label}: ${formatValue(key, oldValues[key])} → ${formatValue(key, newValues[key])}`];
    });
    const occurredAt = formatDateTime(audit.occurredAt);
    const deviceTime = audit.deviceTime === null ? null : formatDateTime(audit.deviceTime);
    items.push({
      at: deviceTime ?? occurredAt,
      deviceTime,
      receivedAt: deviceTime ? occurredAt : null,
      actorName: audit.actorName ?? 'Tài khoản không còn hiệu lực',
      actorRole: audit.actorRole,
      kind: 'CHANGE',
      title: `${audit.action === 'TASK_UPDATE_DRAFT' ? 'Điều chỉnh Công việc' : 'Điều chỉnh kế hoạch'}${changes.length > 0 ? ` · ${changes.join(' · ')}` : ''}`,
      reason: audit.reason,
      refId: Number(audit.id),
    });
  }

  for (const audit of predecessorAudits) {
    const id = predecessorId(audit);
    if (id === null) continue;
    const verb = audit.action === 'REMOVE_PREDECESSOR' ? 'Bỏ việc tiền nhiệm' : 'Thêm việc tiền nhiệm';
    const name = predecessorNameById.get(id) ?? `Công việc #${id}`;
    const occurredAt = formatDateTime(audit.occurredAt);
    const deviceTime = audit.deviceTime === null ? null : formatDateTime(audit.deviceTime);
    items.push({
      at: deviceTime ?? occurredAt,
      deviceTime,
      receivedAt: deviceTime ? occurredAt : null,
      actorName: audit.actorName ?? 'Tài khoản không còn hiệu lực',
      actorRole: audit.actorRole,
      kind: 'CHANGE',
      title: `${verb}: ${name}`,
      reason: audit.reason,
      refId: Number(audit.id),
    });
  }

  return items.sort((left, right) => Date.parse(right.at) - Date.parse(left.at));
};

async function loadAuditRows(objectType: string, objectIds: string[]): Promise<AuditRow[]> {
  if (objectIds.length === 0) return [];
  const rows = await db.selectFrom('audit_log as audit')
    .leftJoin('account as actor', 'actor.id', 'audit.actor_id')
    .select([
      'audit.id as id',
      'audit.action as action',
      'audit.actor_id as actorId',
      'audit.actor_role as actorRole',
      'audit.device_time as deviceTime',
      'audit.new_values as newValues',
      'audit.old_values as oldValues',
      'audit.reason as reason',
      'audit.object_id as objectId',
      'audit.occurred_at as occurredAt',
      'actor.full_name as actorName',
    ])
    .where('audit.object_type', '=', objectType)
    .where('audit.object_id', 'in', [...new Set(objectIds)])
    .orderBy('audit.occurred_at', 'asc')
    .orderBy('audit.id', 'asc')
    .execute();
  return rows.map((row) => ({ ...row, id: String(row.id), actorId: row.actorId === null ? null : String(row.actorId), objectId: row.objectId }));
}

async function loadPredecessorAudits(taskId: string): Promise<AuditRow[]> {
  const rows = await db.selectFrom('audit_log as audit')
    .leftJoin('account as actor', 'actor.id', 'audit.actor_id')
    .select([
      'audit.id as id',
      'audit.action as action',
      'audit.actor_id as actorId',
      'audit.actor_role as actorRole',
      'audit.device_time as deviceTime',
      'audit.new_values as newValues',
      'audit.old_values as oldValues',
      'audit.reason as reason',
      'audit.object_id as objectId',
      'audit.occurred_at as occurredAt',
      'actor.full_name as actorName',
    ])
    .where('audit.object_type', '=', 'task_predecessor')
    .where('audit.object_id', 'like', `${taskId}/%`)
    .where('audit.action', 'in', ['ADD_PREDECESSOR', 'REMOVE_PREDECESSOR'])
    .orderBy('audit.occurred_at', 'asc')
    .orderBy('audit.id', 'asc')
    .execute();
  return rows.map((row) => ({ ...row, id: String(row.id), actorId: row.actorId === null ? null : String(row.actorId), objectId: row.objectId }));
}

async function loadInspectionPhotoCounts(inspectionIds: string[]): Promise<Map<string, number>> {
  if (inspectionIds.length === 0) return new Map();
  const rows = await db.selectFrom('inspection_photo')
    .select(['inspection_id as inspectionId', (eb) => eb.fn.countAll().as('count')])
    .where('inspection_id', 'in', inspectionIds)
    .groupBy('inspection_id')
    .execute();
  return new Map(rows.map((row) => [String(row.inspectionId), Number(row.count)]));
}

function makeItem(
  time: Date | string,
  deviceTime: Date | string | null,
  receivedAt: Date | string | null,
  actorName: string,
  actorRole: string | null,
  kind: TimelineItem['kind'],
  title: string,
  reason: string | null,
  refId: number | null,
): TimelineItem {
  const serverTime = receivedAt === null ? null : formatDateTime(receivedAt);
  const device = deviceTime === null ? null : formatDateTime(deviceTime);
  return {
    at: device ?? formatDateTime(time),
    deviceTime: device,
    receivedAt: device ? serverTime ?? formatDateTime(time) : null,
    actorName,
    actorRole,
    kind,
    title,
    reason,
    refId,
  };
}

function findAudit(rows: AuditRow[], actorId: string | null, occurredAt: Date | string): AuditRow | undefined {
  if (actorId === null) return rows.find((row) => row.actorId === null && sameTime(row.occurredAt, occurredAt));
  return rows.find((row) => row.actorId === actorId && sameTime(row.occurredAt, occurredAt));
}

function sameTime(left: Date | string, right: Date | string): boolean {
  return Date.parse(formatDateTime(left)) === Date.parse(formatDateTime(right));
}

function asRecord(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return {};
  return value as Record<string, unknown>;
}

function textOrNull(value: unknown): string | null {
  if (typeof value === 'string') return value;
  if (typeof value === 'number') return String(value);
  return null;
}

function predecessorId(audit: AuditRow): string | null {
  const values = asRecord(audit.action === 'REMOVE_PREDECESSOR' ? audit.oldValues : audit.newValues);
  const value = values.predecessor_id;
  if (typeof value === 'string' || typeof value === 'number') return String(value);
  const parts = audit.objectId.split('/');
  return parts.length > 1 && parts[1] ? parts[1] : null;
}

function issueAuditTitle(
  action: string,
  newValues: Record<string, unknown>,
  oldValues: Record<string, unknown>,
  nextStatus: string,
  nextLevel: string | null,
): string {
  if (action === 'ISSUE_ACCEPT') return 'Nhận xử lý vướng mắc';
  if (action === 'ISSUE_ESCALATE') {
    const level = nextLevel ?? textOrNull(oldValues.level);
    return `Chuyển cấp vướng mắc${level ? ` · ${ISSUE_LEVEL_LABEL[level as keyof typeof ISSUE_LEVEL_LABEL] ?? level}` : ''}`;
  }
  if (action === 'ISSUE_RESOLVE') {
    const resolution = textOrNull(newValues.resolution);
    return resolution ? `Ghi cách giải quyết: ${resolution}` : 'Ghi cách giải quyết vướng mắc';
  }
  if (action === 'ISSUE_CLOSE') return 'Xác nhận đóng vướng mắc';
  if (action === 'ISSUE_REJECT_RESOLUTION') return 'Không đồng ý cách giải quyết vướng mắc';
  if (action === 'ISSUE_MARK_EXTERNAL') {
    const external = newValues.external_cause;
    return `Đánh dấu nguyên nhân ngoài Tổ: ${external === true ? 'Có' : 'Không'}`;
  }
  const status = ISSUE_STATUS_LABEL[nextStatus as keyof typeof ISSUE_STATUS_LABEL] ?? nextStatus;
  return `Cập nhật vướng mắc · ${status}`;
}

function formatValue(key: string, value: unknown): string {
  if (value === null || value === undefined || value === '') return '—';
  if (key === 'planned_start_date' || key === 'due_date') {
    const raw = String(value).slice(0, 10);
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
    return match ? `${match[3]}/${match[2]}/${match[1]}` : raw;
  }
  if (key === 'planned_quantity') {
    const quantity = Number(value);
    return Number.isFinite(quantity) ? quantity.toLocaleString('vi-VN') : String(value);
  }
  return String(value);
}

function formatQuantity(value: number | string): string {
  const quantity = Number(value);
  return Number.isFinite(quantity) ? quantity.toLocaleString('vi-VN') : String(value);
}

function formatDateTime(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : value;
}
