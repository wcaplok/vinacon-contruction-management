import type { IssueDto } from '@vinacon/shared';
import { sql } from 'kysely';
import { ApiError } from '../db/errors';
import { db } from '../db/kysely';
import { allowedIssueActions } from '../services/issue-actions';
import { reporterRightsHolders } from '../services/issue-handler';
import type { QueryHandler } from './types';

const HISTORY_LABELS: Record<string, string> = {
  ISSUE_CREATE: 'Ghi vướng mắc',
  ISSUE_ACCEPT: 'Nhận xử lý',
  ISSUE_ESCALATE: 'Chuyển cấp',
  ISSUE_TRANSFER: 'Tự chuyển người xử lý',
  ISSUE_RESOLVE: 'Ghi cách giải quyết',
  ISSUE_CLOSE: 'Xác nhận đóng',
  ISSUE_REJECT: 'Chưa đồng ý',
};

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

export const ISSUE: QueryHandler<'ISSUE'> = async (ctx, params) => {
  const result = await db.selectFrom('issue as issue')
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
    .where('issue.id', '=', String(params.issueId))
    .executeTakeFirst() as IssueRow | undefined;
  if (!result) throw new ApiError('NOT_FOUND', 'Không tìm thấy vướng mắc');

  const isReporter = (await reporterRightsHolders({
    id: Number(result.id),
    reporterId: Number(result.reporterId),
    taskId: Number(result.taskId),
    projectId: Number(result.projectId),
    areaId: Number(result.areaId),
    crewId: result.crewId === null ? null : Number(result.crewId),
  })).some((right) => right.accountId === ctx.accountId && right.role === ctx.actingRole);

  const historyRows = await db.selectFrom('audit_log as audit')
    .leftJoin('account as actor', 'actor.id', 'audit.actor_id')
    .select([
      'audit.id as id',
      'audit.action as action',
      'audit.actor_role as actorRole',
      'actor.full_name as actorName',
      'audit.occurred_at as occurredAt',
      'audit.reason as reason',
      sql<string | null>`audit.old_values->>'level'`.as('fromLevel'),
      sql<string | null>`audit.new_values->>'level'`.as('toLevel'),
      sql<string | null>`audit.new_values->>'handler_id'`.as('newHandlerId'),
    ])
    .where('audit.object_type', '=', 'issue')
    .where('audit.object_id', '=', String(result.id))
    .where('audit.action', 'in', Object.keys(HISTORY_LABELS))
    .orderBy('audit.occurred_at', 'desc')
    .orderBy('audit.id', 'desc')
    .execute();

  const newHandlerIds = [...new Set(historyRows
    .map((item) => item.newHandlerId)
    .filter((id): id is string => id !== null))];
  const handlerRows = newHandlerIds.length
    ? await db.selectFrom('account')
      .select(['id', 'full_name as fullName'])
      .where('id', 'in', newHandlerIds)
      .execute()
    : [];
  const handlerNames = new Map(handlerRows.map((item) => [String(item.id), item.fullName]));

  const issue: IssueDto = {
    id: Number(result.id),
    taskId: Number(result.taskId),
    taskCode: result.taskCode,
    category: result.category,
    level: result.level,
    status: result.status,
    content: result.content,
    isBlocking: result.isBlocking,
    reporterId: Number(result.reporterId),
    reporterName: result.reporterName,
    handlerId: Number(result.handlerId),
    handlerName: result.handlerName,
    resolution: result.resolution,
    externalCause: result.externalCause,
    inspectionId: result.inspectionId === null ? null : Number(result.inspectionId),
    checklistItemId: result.checklistItemId === null ? null : Number(result.checklistItemId),
    escalationCount: Number(result.escalationCount),
    handlerSince: formatDateTime(result.handlerSince),
    recordedAt: formatDateTime(result.recordedAt),
    receivedAt: formatDateTime(result.receivedAt),
      resolvedAt: result.resolvedAt === null ? null : formatDateTime(result.resolvedAt),
      closedAt: result.closedAt === null ? null : formatDateTime(result.closedAt),
    allowedActions: allowedIssueActions(ctx, {
      status: result.status,
      handlerId: Number(result.handlerId),
      inspectionId: result.inspectionId === null ? null : Number(result.inspectionId),
      projectId: Number(result.projectId),
      areaId: Number(result.areaId),
        isReporter,
    }),
  };

  return {
    ...issue,
    history: historyRows.map((item) => ({
      id: Number(item.id),
      action: item.action,
        actionLabel: item.action === 'ISSUE_ESCALATE' && item.reason === 'Thu hồi Công việc khỏi Tổ'
          ? 'Tự chuyển cấp'
          : HISTORY_LABELS[item.action] ?? 'Cập nhật vướng mắc',
      actorName: item.actorName ?? 'Hệ thống',
      actorRole: item.actorRole,
      occurredAt: formatDateTime(item.occurredAt),
      reason: item.reason,
      fromLevel: item.fromLevel,
      toLevel: item.toLevel,
      newHandlerName: item.newHandlerId === null ? null : handlerNames.get(item.newHandlerId) ?? null,
    })),
  };
};

function formatDateTime(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : value;
}
