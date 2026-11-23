import { ISSUE_STATUSES, type IssueDto, type ListView } from '@vinacon/shared';
import { db } from '../db/kysely';
import { allowedIssueActions } from '../services/issue-actions';
import { reporterRightsHolders } from '../services/issue-handler';
import { parseIdList } from './parse-id-list';
import type { QueryHandler } from './types';

type IssueRow = {
  id: string | number;
  taskId: string | number;
  taskCode: string;
  category: IssueDto['category'];
  level: IssueDto['level'];
  status: IssueDto['status'];
  content: string;
  isBlocking: boolean;
  reporterId: string | number;
  reporterName: string;
  handlerId: string | number;
  handlerName: string;
  resolution: string | null;
  externalCause: boolean | null;
  inspectionId: string | number | null;
  checklistItemId: string | number | null;
  escalationCount: number;
  handlerSince: Date | string;
  recordedAt: Date | string;
  receivedAt: Date | string;
  resolvedAt: Date | string | null;
  closedAt: Date | string | null;
  crewId: string | number | null;
  projectId: string | number;
  areaId: string | number;
};

export const ISSUES: QueryHandler<'ISSUES'> = async (ctx, params) => {
  const issueIds = parseIdList(params.ids);
  if (issueIds?.length === 0) return { items: [], total: 0 };

  let query = db.selectFrom('issue as issue')
    .innerJoin('task as task', 'task.id', 'issue.task_id')
    .innerJoin('account as reporter', 'reporter.id', 'issue.reporter_id')
    .innerJoin('account as handler', 'handler.id', 'issue.handler_id')
    .select([
      'issue.id as id',
      'issue.task_id as taskId',
      'task.code as taskCode',
      'issue.category as category',
      'issue.level as level',
      'issue.status as status',
      'issue.content as content',
      'issue.is_blocking as isBlocking',
      'issue.reporter_id as reporterId',
      'reporter.full_name as reporterName',
      'issue.handler_id as handlerId',
      'handler.full_name as handlerName',
      'issue.resolution as resolution',
      'issue.external_cause as externalCause',
      'issue.inspection_id as inspectionId',
      'issue.checklist_item_id as checklistItemId',
      'issue.escalation_count as escalationCount',
        'issue.handler_since as handlerSince',
      'issue.recorded_at as recordedAt',
      'issue.received_at as receivedAt',
      'issue.resolved_at as resolvedAt',
      'issue.closed_at as closedAt',
      'issue.crew_id as crewId',
      'task.project_id as projectId',
      'task.area_id as areaId',
    ])
    .where('task.project_id', '=', String(params.projectId));
  if (issueIds !== null) query = query.where('issue.id', 'in', issueIds);
  const closedStatus = ISSUE_STATUSES.at(-1)!;
  const openStatuses = ISSUE_STATUSES.filter((status) => status !== closedStatus);
  if (params.view === 'OPEN') query = query.where('issue.status', 'in', openStatuses);
  if (params.view === 'PROCESSED') query = query.where('issue.status', '=', closedStatus);
  if (params.status) query = query.where('issue.status', '=', params.status);
  if (params.level) query = query.where('issue.level', '=', params.level);
  if (params.category) query = query.where('issue.category', '=', params.category);
  if (params.taskId !== undefined) query = query.where('issue.task_id', '=', String(params.taskId));
  if (params.mine === 'HANDLING') query = query.where('issue.handler_id', '=', String(ctx.accountId));

  const rows = await query.orderBy('issue.recorded_at', 'desc').orderBy('issue.id', 'desc').execute() as IssueRow[];
  const role = ctx.actingRole;
  const project = ctx.projects.get(params.projectId);
  const currentCrewTaskIds = role === 'CREW_LEADER'
    ? new Set((await db.selectFrom('task as task')
      .innerJoin('crew_assignment as assignment', (join) => join
        .onRef('assignment.task_id', '=', 'task.id')
        .on('assignment.revoked_at', 'is', null))
      .innerJoin('project_crew as projectCrew', (join) => join
        .onRef('projectCrew.crew_id', '=', 'assignment.crew_id')
        .onRef('projectCrew.project_id', '=', 'task.project_id')
        .on('projectCrew.left_on', 'is', null))
      .select('task.id as taskId')
      .where('task.project_id', '=', String(params.projectId))
      .where('assignment.crew_id', 'in', [...(project?.crewIds ?? [])].map(String))
      .execute()).map((row) => Number(row.taskId)))
    : null;

  const visibleRows: IssueRow[] = [];
  const reporterRightsByIssue = new Map<number, boolean>();
  for (const row of rows) {
    const reporterId = Number(row.reporterId);
    const handlerId = Number(row.handlerId);
    const needsReporterRights = params.mine === 'REPORTED' || role === 'CREW_LEADER' || row.status === 'RESOLVED';
    const reporterRights = needsReporterRights
      ? await reporterRightsHolders({
        id: Number(row.id),
        reporterId,
        taskId: Number(row.taskId),
        projectId: Number(row.projectId),
        areaId: Number(row.areaId),
        crewId: row.crewId === null ? null : Number(row.crewId),
      })
      : [];
    const isReporter = reporterRights.some((right) => right.accountId === ctx.accountId && right.role === role);
    reporterRightsByIssue.set(Number(row.id), isReporter);
    const reporterRight = needsReporterRights ? isReporter : reporterId === ctx.accountId;
    if (params.mine === 'REPORTED' && !reporterRight) continue;
    if (role === 'CREW_LEADER'
      && !currentCrewTaskIds?.has(Number(row.taskId))
      && reporterId !== ctx.accountId
      && handlerId !== ctx.accountId
      && !reporterRight) continue;
    visibleRows.push(row);
  }

  const orderedRows = params.view
    ? await orderIssueRows(visibleRows, params.view, params.projectId)
    : visibleRows;
  const total = orderedRows.length;
  const pageRows = orderedRows.slice((params.page - 1) * params.pageSize, params.page * params.pageSize);
  const items: IssueDto[] = pageRows.map((row) => ({
    id: Number(row.id),
    taskId: Number(row.taskId),
    taskCode: row.taskCode,
    category: row.category,
    level: row.level,
    status: row.status,
    content: row.content,
    isBlocking: row.isBlocking,
    reporterId: Number(row.reporterId),
    reporterName: row.reporterName,
    handlerId: Number(row.handlerId),
    handlerName: row.handlerName,
    resolution: row.resolution,
    externalCause: row.externalCause,
    inspectionId: row.inspectionId === null ? null : Number(row.inspectionId),
    checklistItemId: row.checklistItemId === null ? null : Number(row.checklistItemId),
    escalationCount: Number(row.escalationCount),
      handlerSince: formatDateTime(row.handlerSince),
    recordedAt: formatDateTime(row.recordedAt),
    receivedAt: formatDateTime(row.receivedAt),
      resolvedAt: row.resolvedAt === null ? null : formatDateTime(row.resolvedAt),
      closedAt: row.closedAt === null ? null : formatDateTime(row.closedAt),
    allowedActions: allowedIssueActions(ctx, {
      status: row.status,
      handlerId: Number(row.handlerId),
      inspectionId: row.inspectionId === null ? null : Number(row.inspectionId),
      projectId: Number(row.projectId),
      areaId: Number(row.areaId),
        isReporter: reporterRightsByIssue.get(Number(row.id)) ?? false,
    }),
  }));
  return { items, total };
};

async function orderIssueRows(rows: IssueRow[], view: ListView, projectId: number): Promise<IssueRow[]> {
  if (rows.length === 0) return rows;
  const closedStatus = ISSUE_STATUSES.at(-1)!;
  const openStatuses = ISSUE_STATUSES.filter((status) => status !== closedStatus);
  const resolvedStatus = openStatuses.at(-1)!;
  const threshold = view === 'PROCESSED' ? null : await db.selectFrom('project_threshold')
    .select('issue_resolve_hours as issueResolveHours')
    .where('project_id', '=', String(projectId))
    .executeTakeFirst();
  const cutoff = Date.now() - Number(threshold?.issueResolveHours ?? 48) * 60 * 60 * 1000;
  const overdue = (row: IssueRow) => {
    if (!openStatuses.includes(row.status)) return false;
    const since = row.status === resolvedStatus ? row.resolvedAt : row.handlerSince;
    return since !== null && timestamp(since) < cutoff;
  };
  const oldestFirst = (left: IssueRow, right: IssueRow) =>
    timestamp(left.recordedAt) - timestamp(right.recordedAt) || Number(left.id) - Number(right.id);
  const newestClosedFirst = (left: IssueRow, right: IssueRow) =>
    timestamp(right.closedAt) - timestamp(left.closedAt) || Number(right.id) - Number(left.id);
  const openPriority = (left: IssueRow, right: IssueRow) =>
    Number(right.isBlocking) - Number(left.isBlocking)
    || Number(overdue(right)) - Number(overdue(left))
    || oldestFirst(left, right);

  if (view === 'OPEN') return rows.sort(openPriority);
  if (view === 'PROCESSED') return rows.sort(newestClosedFirst);
  return rows.sort((left, right) => {
    const leftClosed = left.status === closedStatus;
    const rightClosed = right.status === closedStatus;
    if (leftClosed !== rightClosed) return Number(leftClosed) - Number(rightClosed);
    return leftClosed ? newestClosedFirst(left, right) : openPriority(left, right);
  });
}

function timestamp(value: Date | string | null): number {
  if (value === null) return 0;
  return value instanceof Date ? value.getTime() : Date.parse(value);
}

function formatDateTime(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : value;
}
