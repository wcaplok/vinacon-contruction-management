import type { Channel, NotificationDto, Role } from '@vinacon/shared';
import { db } from '../db/kysely';
import type { RequestCtx } from '../authz/context';
import type { QueryHandler } from './types';

interface NotificationRow {
  id: string;
  projectId: string | null;
  projectName: string | null;
  content: string;
  objectType: string;
  objectId: string;
  eventCode: string;
  createdAt: Date | string;
  readAt: Date | string | null;
}

export interface NotificationTargetRequest {
  channel: Channel;
  projectId: number | null;
  eventCode: string;
  objectType: string;
  objectId: number;
  roles: ReadonlySet<Role>;
  isAdmin: boolean;
  taskId?: number | null;
  taskProjectId?: number | null;
  conclusion?: string | null;
  workTypeId?: number | null;
}

export const NOTIFICATIONS: QueryHandler<'NOTIFICATIONS'> = async (ctx, params) => {
  const offset = (params.page - 1) * params.pageSize;
  const recipientId = String(ctx.accountId);
  const projectId = params.projectId === undefined ? undefined : String(params.projectId);
  const [rows, totalRow, unreadRow] = await Promise.all([
    db.selectFrom('notification as notification')
      .leftJoin('project as project', 'project.id', 'notification.project_id')
      .select([
        'notification.id as id',
        'notification.project_id as projectId',
        'project.name as projectName',
        'notification.content as content',
        'notification.object_type as objectType',
        'notification.object_id as objectId',
        'notification.event_code as eventCode',
        'notification.created_at as createdAt',
        'notification.read_at as readAt',
      ])
      .where('notification.recipient_id', '=', recipientId)
      .$if(projectId !== undefined, (query) => query.where('notification.project_id', '=', projectId!))
      .$if(params.unreadOnly, (query) => query.where('notification.read_at', 'is', null))
      .orderBy('notification.created_at', 'desc')
      .orderBy('notification.id', 'desc')
      .limit(params.pageSize)
      .offset(offset)
      .execute() as Promise<NotificationRow[]>,
    db.selectFrom('notification')
      .select((eb) => eb.fn.countAll<number>().as('total'))
      .where('recipient_id', '=', recipientId)
      .$if(projectId !== undefined, (query) => query.where('project_id', '=', projectId!))
      .$if(params.unreadOnly, (query) => query.where('read_at', 'is', null))
      .executeTakeFirstOrThrow(),
    db.selectFrom('notification')
      .select((eb) => eb.fn.countAll<number>().as('total'))
      .where('recipient_id', '=', recipientId)
      .where('read_at', 'is', null)
      .$if(projectId !== undefined, (query) => query.where('project_id', '=', projectId!))
      .executeTakeFirstOrThrow(),
  ]);

  const idsByType = (objectType: string) => [...new Set(rows
    .filter((row) => row.objectType === objectType)
    .map((row) => String(row.objectId)))];
  const reviewIds = idsByType('review_request');
  const exceptionIds = idsByType('start_exception');
  const requestIds = idsByType('inspection_request');
  const inspectionIds = idsByType('inspection');
  const catalogIds = idsByType('catalog_version');

  const [reviews, exceptions, requests, inspections, catalogs] = await Promise.all([
    reviewIds.length ? db.selectFrom('review_request').select(['id', 'task_id as taskId']).where('id', 'in', reviewIds).execute() : Promise.resolve([]),
    exceptionIds.length ? db.selectFrom('start_exception').select(['id', 'task_id as taskId']).where('id', 'in', exceptionIds).execute() : Promise.resolve([]),
    requestIds.length ? db.selectFrom('inspection_request').select(['id', 'task_id as taskId']).where('id', 'in', requestIds).execute() : Promise.resolve([]),
    inspectionIds.length ? db.selectFrom('inspection').select(['id', 'task_id as taskId', 'conclusion']).where('id', 'in', inspectionIds).execute() : Promise.resolve([]),
    catalogIds.length ? db.selectFrom('catalog_version as version')
      .innerJoin('work_type as workType', 'workType.id', 'version.work_type_id')
      .select(['version.id', 'version.work_type_id as workTypeId', 'workType.project_id as projectId'])
      .where('version.id', 'in', catalogIds).execute() : Promise.resolve([]),
  ]);

  const taskIds = [...new Set([
    ...rows.filter((row) => row.objectType === 'task').map((row) => String(row.objectId)),
    ...reviews.map((row) => String(row.taskId)),
    ...exceptions.map((row) => String(row.taskId)),
    ...requests.map((row) => String(row.taskId)),
    ...inspections.map((row) => String(row.taskId)),
  ])];
  const tasks = taskIds.length
    ? await db.selectFrom('task').select(['id', 'project_id as projectId']).where('id', 'in', taskIds).execute()
    : [];
  const taskById = new Map(tasks.map((row) => [String(row.id), row]));
  const reviewById = new Map(reviews.map((row) => [String(row.id), row]));
  const exceptionById = new Map(exceptions.map((row) => [String(row.id), row]));
  const requestById = new Map(requests.map((row) => [String(row.id), row]));
  const inspectionById = new Map(inspections.map((row) => [String(row.id), row]));
  const catalogById = new Map(catalogs.map((row) => [String(row.id), row]));

  const items: NotificationDto[] = rows.map((row) => {
    const projectId = row.projectId === null ? null : Number(row.projectId);
    const objectId = Number(row.objectId);
    const relatedTaskId = row.objectType === 'task'
      ? row.objectId
      : row.objectType === 'review_request'
        ? reviewById.get(row.objectId)?.taskId
        : row.objectType === 'start_exception'
          ? exceptionById.get(row.objectId)?.taskId
          : row.objectType === 'inspection_request'
            ? requestById.get(row.objectId)?.taskId
            : row.objectType === 'inspection'
              ? inspectionById.get(row.objectId)?.taskId
              : undefined;
    const relatedTask = relatedTaskId === undefined ? undefined : taskById.get(String(relatedTaskId));
    const version = row.objectType === 'catalog_version' ? catalogById.get(row.objectId) : undefined;
    const roles = projectId === null ? new Set<Role>() : ctx.projects.get(projectId)?.roles ?? new Set<Role>();
    const target = resolveNotificationTarget({
      channel: ctx.channel,
      projectId,
      eventCode: row.eventCode,
      objectType: row.objectType,
      objectId,
      roles,
      isAdmin: ctx.isAdmin,
      taskId: relatedTask && projectId !== null && Number(relatedTask.projectId) === projectId ? Number(relatedTask.id) : null,
      taskProjectId: relatedTask ? Number(relatedTask.projectId) : null,
      conclusion: row.objectType === 'inspection' ? inspectionById.get(row.objectId)?.conclusion ?? null : null,
      workTypeId: version && projectId !== null && Number(version.projectId) === projectId ? Number(version.workTypeId) : null,
    });
    return {
      id: Number(row.id),
      projectId,
      projectName: row.projectName,
      content: row.content,
      objectType: row.objectType,
      objectId,
      createdAt: formatDateTime(row.createdAt),
      readAt: row.readAt === null ? null : formatDateTime(row.readAt),
      target,
    };
  });

  return {
    items,
    total: Number(totalRow.total),
    unreadCount: Number(unreadRow.total),
    page: params.page,
    pageSize: params.pageSize,
  };
};

export function resolveNotificationTarget(input: NotificationTargetRequest): NotificationDto['target'] {
  const { channel, projectId, eventCode, objectType, objectId, roles } = input;
  const mobile = channel === 'MOBILE';
  const canOpenProjectTask = mobile
    ? hasRole(roles, ['CREW_LEADER', 'COORDINATOR', 'PROJECT_MANAGER', 'QC'])
    : hasRole(roles, ['COORDINATOR', 'PROJECT_MANAGER', 'QC']);
  const taskId = input.taskId ?? null;
  const taskMatchesProject = projectId !== null
    && taskId !== null
    && (input.taskProjectId === undefined || input.taskProjectId === projectId);
  const taskTarget = (): NotificationDto['target'] => taskMatchesProject && canOpenProjectTask
    ? { screen: mobile ? 'MH-M02' : 'MH-W16', params: mobile ? { taskId } : { projectId, taskId } }
    : null;

  if (objectType === 'task') {
    if (mobile && eventCode === 'EXCEPTION_DECIDED' && hasRole(roles, ['CREW_LEADER']) && taskMatchesProject) {
      return { screen: 'MH-M03', params: { taskId } };
    }
    return taskTarget();
  }
  if (objectType === 'issue') {
    if (projectId === null) return null;
    const canOpenIssue = mobile
      ? hasRole(roles, ['CREW_LEADER', 'COORDINATOR', 'PROJECT_MANAGER', 'QC'])
      : hasRole(roles, ['COORDINATOR', 'PROJECT_MANAGER']);
    return canOpenIssue
      ? { screen: mobile ? 'MH-M10' : 'MH-W19', params: { projectId, issueId: objectId } }
      : null;
  }
  if (objectType === 'review_request') {
    if (!taskMatchesProject) return null;
    if (['REVIEW_REQUESTED', 'REVIEW_OVERDUE'].includes(eventCode) && hasRole(roles, ['COORDINATOR'])) {
      return { screen: mobile ? 'MH-M18' : 'MH-W17', params: { projectId: projectId! } };
    }
    return taskTarget();
  }
  if (objectType === 'start_exception') {
    if (!taskMatchesProject) return null;
    if (eventCode === 'EXCEPTION_REQUESTED' && hasRole(roles, ['PROJECT_MANAGER'])) {
      return { screen: mobile ? 'MH-M19' : 'MH-W18', params: { projectId: projectId! } };
    }
    return taskTarget();
  }
  if (objectType === 'inspection_request') {
    if (!taskMatchesProject) return null;
    if (eventCode === 'INSPECTION_REQUESTED' && hasRole(roles, ['QC'])) {
      return mobile
        ? { screen: 'MH-M14', params: { requestId: objectId } }
        : { screen: 'MH-W20', params: { projectId: projectId! } };
    }
    return taskTarget();
  }
  if (objectType === 'inspection') {
    if (!taskMatchesProject) return null;
    if (mobile && eventCode === 'INSPECTION_RECORDED' && input.conclusion === 'FAIL' && hasRole(roles, ['CREW_LEADER'])) {
      return { screen: 'MH-M07', params: { inspectionId: objectId } };
    }
    return taskTarget();
  }
  if (objectType === 'catalog_version') {
    return !mobile && projectId !== null && input.workTypeId !== null && input.workTypeId !== undefined
      && hasRole(roles, ['PROJECT_MANAGER', 'QC'])
      ? { screen: 'MH-W12', params: { projectId, workTypeId: input.workTypeId } }
      : null;
  }
  if (objectType === 'crew') {
    if (!mobile && (input.isAdmin || hasRole(roles, ['PROJECT_MANAGER', 'COORDINATOR']))) {
      return { screen: 'MH-W03', params: { crewId: objectId } };
    }
    return null;
  }
  if (objectType === 'account') {
    if (mobile) return null;
    return input.isAdmin ? { screen: 'MH-W01', params: { accountId: objectId } } : null;
  }
  return null;
}

function hasRole(roles: ReadonlySet<Role>, accepted: readonly Role[]): boolean {
  return accepted.some((role) => roles.has(role));
}

function formatDateTime(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : value;
}
