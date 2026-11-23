import type { Role, Scope } from '@vinacon/shared';
import { sql } from 'kysely';
import { db } from '../db/kysely';
import { reporterRightsHolders } from '../services/issue-handler';
import type { RequestCtx } from './context';

type ScopeTarget = {
  sourceId: string | number;
  projectId?: string | number;
  areaId?: string | number;
  taskId?: string | number;
};
type IdGroup = { present: boolean; valid: boolean; ids: number[] };

export async function scopeAllows(
  ctx: RequestCtx,
  role: Role,
  scope: Scope,
  input: unknown,
): Promise<boolean> {
  const data = isRecord(input) ? input : {};
  switch (scope) {
    case 'COMPANY':
      return ctx.isAdmin;
    case 'SELF': {
      const accountId = data.accountId === undefined ? ctx.accountId : Number(data.accountId);
      return Number.isSafeInteger(accountId) && accountId === ctx.accountId;
    }
    case 'PROJECT':
      return hasProjectScope(ctx, role, data);
    case 'AREA':
      return hasAreaScope(ctx, role, data);
    case 'OWN_CREW':
      return hasOwnCrewScope(ctx, role, data);
    case 'CREW_OF_TASK':
      return hasCrewOfTaskScope(ctx, role, data);
    case 'ISSUE_HANDLER':
      return hasIssueHandlerScope(ctx, role, data);
    case 'ISSUE_REPORTER':
      return hasIssueReporterScope(ctx, role, data);
    case 'REQUESTER':
      return hasRequesterScope(ctx, role, data);
  }
}

export async function roleIsEffective(ctx: RequestCtx, role: Role): Promise<boolean> {
  if (role === 'ADMIN') return ctx.isAdmin;
  if ([...ctx.projects.values()].some((project) => project.roles.has(role))) return true;
  if (role !== 'CREW_LEADER') return false;
  return (await activeCrewsLedBy(ctx.accountId)).length > 0;
}

async function hasProjectScope(ctx: RequestCtx, role: Role, data: Record<string, unknown>): Promise<boolean> {
  const selected = selectedProjectId(data);
  if (!selected.valid) return false;
  const targets = await resolveTargets(data);
  if (!targets) return false;
  const targetProjectIds = new Set(
    targets.flatMap((target) => target.projectId === undefined ? [] : [Number(target.projectId)]),
  );
  if (selected.id !== null && [...targetProjectIds].some((id) => id !== selected.id)) return false;
  if (selected.id !== null) targetProjectIds.add(selected.id);
  if (!targetProjectIds.size) {
    return [...ctx.projects.values()].some((project) => project.roles.has(role));
  }
  return [...targetProjectIds].every((id) => ctx.projects.get(id)?.roles.has(role) ?? false);
}

async function hasAreaScope(ctx: RequestCtx, role: Role, data: Record<string, unknown>): Promise<boolean> {
  if (role !== 'COORDINATOR') return false;
  const selected = selectedProjectId(data);
  if (!selected.valid) return false;
  const targets = await resolveTargets(data);
  if (!targets?.length) return false;
  const areaTargets = targets.filter((target) => target.areaId !== undefined);
  if (!areaTargets.length) return false;
  const targetProjectIds = new Set(
    targets.flatMap((target) => target.projectId === undefined ? [] : [Number(target.projectId)]),
  );
  if (selected.id !== null && [...targetProjectIds].some((id) => id !== selected.id)) return false;
  if (selected.id !== null) targetProjectIds.add(selected.id);
  if (targetProjectIds.size !== 1) return false;
  const [projectId] = targetProjectIds;
  const project = projectId === undefined ? undefined : ctx.projects.get(projectId);
  return project?.roles.has(role) === true && areaTargets.every(
    (target) => Number(target.projectId) === projectId && project.areaIds.has(Number(target.areaId)),
  );
}

async function hasOwnCrewScope(ctx: RequestCtx, role: Role, data: Record<string, unknown>): Promise<boolean> {
  if (role !== 'CREW_LEADER') return false;
  const crews = readIdGroup(data, 'crewId');
  const members = readIdGroup(data, 'crewMemberId');
  if ((!crews.present && !members.present) || !crews.valid || !members.valid) return false;
  if ((crews.present && crews.ids.length === 0) || (members.present && members.ids.length === 0)) return false;

  const targetCrewIds = new Set(crews.ids);
  if (members.present) {
    const rows = await db
      .selectFrom('crew_member')
      .select(['id as memberId', 'crew_id as crewId'])
      .where('id', 'in', members.ids.map(String))
      .execute();
    if (rows.length !== members.ids.length) return false;
    const memberCrewIds = rows.map((row) => Number(row.crewId));
    if (crews.present && memberCrewIds.some((crewId) => !crews.ids.includes(crewId))) return false;
    for (const crewId of memberCrewIds) targetCrewIds.add(crewId);
  }
  if (!targetCrewIds.size) return false;

  const ownCrewIds = new Set(await activeCrewsLedBy(ctx.accountId));
  return [...targetCrewIds].every((crewId) => ownCrewIds.has(crewId));
}

async function hasCrewOfTaskScope(ctx: RequestCtx, role: Role, data: Record<string, unknown>): Promise<boolean> {
  if (role !== 'CREW_LEADER') return false;
  const taskIds = await resolveTaskIds(data);
  if (!taskIds?.length) return false;
  const rows = await db
    .selectFrom('task as task')
    .innerJoin('crew_assignment as assignment', (join) => join
      .onRef('assignment.task_id', '=', 'task.id')
      .on('assignment.revoked_at', 'is', null))
    .innerJoin('project_crew as projectCrew', (join) => join
      .onRef('projectCrew.crew_id', '=', 'assignment.crew_id')
      .onRef('projectCrew.project_id', '=', 'task.project_id')
      .on('projectCrew.left_on', 'is', null))
    .innerJoin('crew as crew', (join) => join
      .onRef('crew.id', '=', 'assignment.crew_id')
      .on('crew.status', '=', 'ACTIVE'))
    .select([
      'task.id as taskId',
      'task.project_id as projectId',
      'assignment.crew_id as crewId',
    ])
    .where('task.id', 'in', taskIds.map(String))
    .execute();
  const byTask = new Map(rows.map((row) => [Number(row.taskId), row]));
  if (taskIds.some((id) => !byTask.has(id))) return false;
  return taskIds.every((id) => {
    const row = byTask.get(id);
    const project = row ? ctx.projects.get(Number(row.projectId)) : undefined;
    return project?.roles.has(role) === true && project.crewIds.has(Number(row?.crewId));
  });
}

export async function hasHistoricalCrewOfTaskScope(ctx: RequestCtx, role: Role, data: Record<string, unknown>): Promise<boolean> {
  if (role !== 'CREW_LEADER' || typeof data.deviceTime !== 'string') return false;
  const deviceTime = new Date(data.deviceTime);
  if (!Number.isFinite(deviceTime.getTime())) return false;
  const taskIds = await resolveTaskIds(data);
  if (!taskIds?.length) return false;
  const rows = await db.selectFrom('task as task')
    .innerJoin('crew_assignment as assignment', (join) => join
      .onRef('assignment.task_id', '=', 'task.id')
      .on('assignment.assigned_at', '<=', deviceTime)
      .on((eb) => eb.or([
        eb('assignment.revoked_at', 'is', null),
        eb('assignment.revoked_at', '>', deviceTime),
      ])))
    .innerJoin('project_crew as projectCrew', (join) => join
      .onRef('projectCrew.crew_id', '=', 'assignment.crew_id')
      .onRef('projectCrew.project_id', '=', 'task.project_id')
      .on((eb) => eb.and([
        sql<boolean>`"projectCrew"."joined_on" <= (${deviceTime}::timestamptz AT TIME ZONE 'Asia/Ho_Chi_Minh')::date`,
        eb.or([
          eb('projectCrew.left_on', 'is', null),
          sql<boolean>`"projectCrew"."left_on" >= (${deviceTime}::timestamptz AT TIME ZONE 'Asia/Ho_Chi_Minh')::date`,
        ]),
      ])))
    .innerJoin('crew_member as leader', (join) => join
      .onRef('leader.crew_id', '=', 'assignment.crew_id')
      .on('leader.account_id', '=', String(ctx.accountId))
      .on('leader.role', '=', 'LEADER')
      .on((eb) => eb.and([
        sql<boolean>`"leader"."valid_from" <= (${deviceTime}::timestamptz AT TIME ZONE 'Asia/Ho_Chi_Minh')::date`,
        eb.or([
          eb('leader.valid_to', 'is', null),
          sql<boolean>`"leader"."valid_to" >= (${deviceTime}::timestamptz AT TIME ZONE 'Asia/Ho_Chi_Minh')::date`,
        ]),
      ])))
    .select('task.id as taskId')
    .where('task.id', 'in', taskIds.map(String))
    .execute();
  const authorizedTasks = new Set(rows.map((row) => Number(row.taskId)));
  return taskIds.every((taskId) => authorizedTasks.has(taskId));
}

export async function hasHistoricalQcScope(ctx: RequestCtx, role: Role, data: Record<string, unknown>): Promise<boolean> {
  if (role !== 'QC' || typeof data.deviceTime !== 'string') return false;
  const deviceTime = new Date(data.deviceTime);
  if (!Number.isFinite(deviceTime.getTime())) return false;
  const requestId = readId(data.requestId);
  const taskId = readId(data.taskId);
  if (requestId === null && taskId === null) return false;

  const task = taskId !== null
    ? await db.selectFrom('task').select('project_id as projectId').where('id', '=', String(taskId)).executeTakeFirst()
    : await db.selectFrom('inspection_request as request')
      .innerJoin('task as task', 'task.id', 'request.task_id')
      .select('task.project_id as projectId')
      .where('request.id', '=', String(requestId))
      .executeTakeFirst();
  if (!task) return false;

  const row = await db.selectFrom('project_member as member')
    .select('member.id')
    .where('member.project_id', '=', String(task.projectId))
    .where('member.account_id', '=', String(ctx.accountId))
    .where('member.role', '=', 'QC')
    .where('member.valid_from', '<=', deviceTime)
    .where((eb) => eb.or([
      eb('member.valid_to', 'is', null),
      eb('member.valid_to', '>=', deviceTime),
    ]))
    .executeTakeFirst();
  return Boolean(row);
}

async function hasIssueHandlerScope(ctx: RequestCtx, role: Role, data: Record<string, unknown>): Promise<boolean> {
  const issueId = readId(data.issueId);
  if (issueId === null) return false;
  const row = await db
    .selectFrom('issue as issue')
    .innerJoin('task as task', 'task.id', 'issue.task_id')
    .select(['issue.handler_id as handlerId', 'issue.level as level', 'task.project_id as projectId'])
    .where('issue.id', '=', String(issueId))
    .executeTakeFirst();
  if (!row || Number(row.handlerId) !== ctx.accountId) return false;
  const allowedRoles: Record<string, Role[]> = {
    CREW: ['CREW_LEADER', 'COORDINATOR', 'PROJECT_MANAGER'],
    COORDINATION: ['COORDINATOR', 'PROJECT_MANAGER'],
    PROJECT: ['PROJECT_MANAGER'],
  };
  return allowedRoles[row.level]?.includes(role) === true
    && (ctx.projects.get(Number(row.projectId))?.roles.has(role) ?? false);
}

async function hasIssueReporterScope(ctx: RequestCtx, role: Role, data: Record<string, unknown>): Promise<boolean> {
  const issueId = readId(data.issueId);
  if (issueId === null) return false;
  const issue = await db
    .selectFrom('issue as issue')
    .innerJoin('task as task', 'task.id', 'issue.task_id')
    .select([
      'issue.id as issueId',
      'issue.reporter_id as reporterId',
      'issue.crew_id as crewId',
      'issue.task_id as taskId',
      'task.project_id as projectId',
      'task.area_id as areaId',
    ])
    .where('issue.id', '=', String(issueId))
    .executeTakeFirst();
  if (!issue) return false;
  const rights = await reporterRightsHolders({
    id: Number(issue.issueId),
    reporterId: Number(issue.reporterId),
    taskId: Number(issue.taskId),
    projectId: Number(issue.projectId),
    areaId: Number(issue.areaId),
    crewId: issue.crewId === null ? null : Number(issue.crewId),
  });
  return rights.some((right) => right.accountId === ctx.accountId && right.role === role);
}

async function hasRequesterScope(ctx: RequestCtx, role: Role, data: Record<string, unknown>): Promise<boolean> {
  if (role !== 'CREW_LEADER') return false;
  const requestId = readId(data.reviewRequestId);
  const exceptionId = readId(data.exceptionId);
  if (requestId === null && exceptionId === null) return false;
  if (exceptionId !== null) {
    const row = await db
      .selectFrom('start_exception as exception')
      .innerJoin('task as task', 'task.id', 'exception.task_id')
      .innerJoin('crew_assignment as assignment', (join) => join
        .onRef('assignment.id', '=', 'exception.assignment_id')
        .onRef('assignment.task_id', '=', 'task.id')
        .on('assignment.revoked_at', 'is', null))
      .innerJoin('project_crew as projectCrew', (join) => join
        .onRef('projectCrew.crew_id', '=', 'assignment.crew_id')
        .onRef('projectCrew.project_id', '=', 'task.project_id')
        .on('projectCrew.left_on', 'is', null))
      .innerJoin('crew as crew', (join) => join
        .onRef('crew.id', '=', 'assignment.crew_id')
        .on('crew.status', '=', 'ACTIVE'))
      .select(['task.project_id as projectId', 'assignment.crew_id as crewId'])
      .where('exception.id', '=', String(exceptionId))
      .executeTakeFirst();
    if (!row) return false;
    const project = ctx.projects.get(Number(row.projectId));
    return project?.roles.has(role) === true && project.crewIds.has(Number(row.crewId));
  }
  if (requestId === null) return false;
  const row = await db
    .selectFrom('review_request as request')
    .innerJoin('task as task', 'task.id', 'request.task_id')
    .innerJoin('crew_assignment as assignment', (join) => join
      .onRef('assignment.id', '=', 'request.assignment_id')
      .onRef('assignment.task_id', '=', 'task.id')
      .on('assignment.revoked_at', 'is', null))
    .innerJoin('project_crew as projectCrew', (join) => join
      .onRef('projectCrew.crew_id', '=', 'assignment.crew_id')
      .onRef('projectCrew.project_id', '=', 'task.project_id')
      .on('projectCrew.left_on', 'is', null))
    .innerJoin('crew as crew', (join) => join
      .onRef('crew.id', '=', 'assignment.crew_id')
      .on('crew.status', '=', 'ACTIVE'))
    .select(['task.project_id as projectId', 'assignment.crew_id as crewId'])
    .where('request.id', '=', String(requestId))
    .executeTakeFirst();
  if (!row) return false;
  const project = ctx.projects.get(Number(row.projectId));
  return project?.roles.has(role) === true && project.crewIds.has(Number(row.crewId));
}

async function resolveTargets(data: Record<string, unknown>): Promise<ScopeTarget[] | null> {
  const queries: Array<Promise<ScopeTarget[] | null>> = [];
  addTargetQuery(queries, data, 'areaId', 'areaIds', (ids) => db
    .selectFrom('area').select(['id as sourceId', 'project_id as projectId', 'id as areaId'])
    .where('id', 'in', ids.map(String)).execute());
  addTargetQuery(queries, data, 'taskId', 'taskIds', (ids) => db
    .selectFrom('task').select(['id as sourceId', 'id as taskId', 'project_id as projectId', 'area_id as areaId'])
    .where('id', 'in', ids.map(String)).execute());
  addTargetQuery(queries, data, 'sectionId', undefined, (ids) => db
    .selectFrom('project_section').select(['id as sourceId', 'project_id as projectId'])
    .where('id', 'in', ids.map(String)).execute());
  addTargetQuery(queries, data, 'memberId', undefined, (ids) => db
    .selectFrom('project_member').select(['id as sourceId', 'project_id as projectId'])
    .where('id', 'in', ids.map(String)).execute());
  addTargetQuery(queries, data, 'crewMemberId', undefined, (ids) => db
    .selectFrom('crew_member as member')
    .innerJoin('project_crew as projectCrew', 'projectCrew.crew_id', 'member.crew_id')
    .select(['member.id as sourceId', 'projectCrew.project_id as projectId'])
    .where('member.id', 'in', ids.map(String))
    .execute());
  addTargetQuery(queries, data, 'crewId', undefined, (ids) => db
      .selectFrom('crew').select('id as sourceId')
      .where('id', 'in', ids.map(String)).execute());
  addTargetQuery(queries, data, 'projectCrewId', undefined, (ids) => db
    .selectFrom('project_crew').select(['id as sourceId', 'project_id as projectId'])
    .where('id', 'in', ids.map(String)).execute());
  addTargetQuery(queries, data, 'workTypeId', undefined, (ids) => db
    .selectFrom('work_type').select(['id as sourceId', 'project_id as projectId'])
    .where('id', 'in', ids.map(String)).execute());
  addTargetQuery(queries, data, 'versionId', undefined, (ids) => db
    .selectFrom('catalog_version as version')
    .innerJoin('work_type as type', 'type.id', 'version.work_type_id')
    .select(['version.id as sourceId', 'type.project_id as projectId'])
    .where('version.id', 'in', ids.map(String))
    .execute());
  addTargetQuery(queries, data, 'reviewRequestId', undefined, (ids) => taskTargetsFor('review_request', ids));
  addTargetQuery(queries, data, 'exceptionId', undefined, (ids) => taskTargetsFor('start_exception', ids));
  addTargetQuery(queries, data, 'requestId', undefined, (ids) => taskTargetsFor('inspection_request', ids));
  addTargetQuery(queries, data, 'inspectionId', undefined, (ids) => taskTargetsFor('inspection', ids));
  addTargetQuery(queries, data, 'issueId', undefined, (ids) => taskTargetsFor('issue', ids));
    addTargetQuery(queries, data, 'excludeProjectId', undefined, (ids) => db
      .selectFrom('project').select(['id as sourceId', 'id as projectId'])
      .where('id', 'in', ids.map(String)).execute());
    addFileKeyTargetQuery(queries, data);
  const results = await Promise.all(queries);
  if (results.some((result) => result === null)) return null;
  return results.flatMap((result) => result ?? []);
}

function taskTargetsFor(
  table: 'review_request' | 'start_exception' | 'inspection_request' | 'inspection' | 'issue',
  ids: number[],
): Promise<ScopeTarget[]> {
  if (table === 'review_request') {
    return db.selectFrom('review_request as request').innerJoin('task as task', 'task.id', 'request.task_id')
      .select(['request.id as sourceId', 'task.id as taskId', 'task.project_id as projectId', 'task.area_id as areaId'])
      .where('request.id', 'in', ids.map(String)).execute();
  }
  if (table === 'start_exception') {
    return db.selectFrom('start_exception as exception').innerJoin('task as task', 'task.id', 'exception.task_id')
      .select(['exception.id as sourceId', 'task.id as taskId', 'task.project_id as projectId', 'task.area_id as areaId'])
      .where('exception.id', 'in', ids.map(String)).execute();
  }
  if (table === 'inspection_request') {
    return db.selectFrom('inspection_request as request').innerJoin('task as task', 'task.id', 'request.task_id')
      .select(['request.id as sourceId', 'task.id as taskId', 'task.project_id as projectId', 'task.area_id as areaId'])
      .where('request.id', 'in', ids.map(String)).execute();
  }
  if (table === 'inspection') {
    return db.selectFrom('inspection as inspection').innerJoin('task as task', 'task.id', 'inspection.task_id')
      .select(['inspection.id as sourceId', 'task.id as taskId', 'task.project_id as projectId', 'task.area_id as areaId'])
      .where('inspection.id', 'in', ids.map(String)).execute();
  }
  return db.selectFrom('issue as issue').innerJoin('task as task', 'task.id', 'issue.task_id')
    .select(['issue.id as sourceId', 'task.id as taskId', 'task.project_id as projectId', 'task.area_id as areaId'])
    .where('issue.id', 'in', ids.map(String)).execute();
}

function addFileKeyTargetQuery(
  queries: Array<Promise<ScopeTarget[] | null>>,
  data: Record<string, unknown>,
): void {
  if (!Object.hasOwn(data, 'fileKey')) return;
  const fileKey = data.fileKey;
  if (typeof fileKey !== 'string' || fileKey.length === 0) {
    queries.push(Promise.resolve(null));
    return;
  }
  queries.push(db
    .selectFrom('inspection_photo as photo')
    .innerJoin('inspection as inspection', 'inspection.id', 'photo.inspection_id')
    .innerJoin('task as task', 'task.id', 'inspection.task_id')
    .select([
      'photo.file_key as sourceId',
      'task.id as taskId',
      'task.project_id as projectId',
      'task.area_id as areaId',
    ])
    .where('photo.file_key', '=', fileKey)
    .execute()
    .then((rows) => rows.length ? rows : null));
}

async function resolveTaskIds(data: Record<string, unknown>): Promise<number[] | null> {
  const direct = readIdGroup(data, 'taskId', 'taskIds');
  if (!direct.valid) return null;
  const targets = await resolveTargets(data);
  if (!targets) return null;
  const taskIds = [
    ...direct.ids,
    ...targets.flatMap((target) => target.taskId === undefined ? [] : [Number(target.taskId)]),
  ];
  return taskIds.length ? [...new Set(taskIds)] : null;
}

function selectedProjectId(data: Record<string, unknown>): { valid: boolean; id: number | null } {
  const values = ['projectId', 'excludeProjectId']
    .filter((key) => Object.hasOwn(data, key))
    .map((key) => readId(data[key]));
  if (values.some((id) => id === null) || new Set(values).size > 1) return { valid: false, id: null };
  return { valid: true, id: values[0] ?? null };
}

function addTargetQuery(
  queries: Array<Promise<ScopeTarget[] | null>>,
  data: Record<string, unknown>,
  singular: string,
  plural: string | undefined,
  load: (ids: number[]) => Promise<ScopeTarget[]>,
): void {
  const group = readIdGroup(data, singular, plural);
  if (!group.present) return;
  if (!group.valid) {
    queries.push(Promise.resolve(null));
    return;
  }
  if (group.ids.length === 0) return;
  queries.push(load(group.ids).then((rows) => {
    const resolvedIds = new Set(rows.map((row) => Number(row.sourceId)));
    return group.ids.every((id) => resolvedIds.has(id)) ? rows : null;
  }));
}

function readIdGroup(data: Record<string, unknown>, singular: string, plural?: string): IdGroup {
  const hasSingle = Object.hasOwn(data, singular);
  const hasPlural = plural !== undefined && Object.hasOwn(data, plural);
  if (!hasSingle && !hasPlural) return { present: false, valid: true, ids: [] };
  const values: unknown[] = [];
  if (hasSingle) values.push(data[singular]);
  if (hasPlural) {
    if (!Array.isArray(data[plural!])) return { present: true, valid: false, ids: [] };
    values.push(...data[plural!] as unknown[]);
  }
  const ids = values.map(readId);
  if (ids.some((id) => id === null)) return { present: true, valid: false, ids: [] };
  return { present: true, valid: true, ids: [...new Set(ids as number[])] };
}

function readId(value: unknown): number | null {
  const id = typeof value === 'number' ? value : typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : NaN;
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

async function activeCrewsLedBy(accountId: number): Promise<number[]> {
  const rows = await db
    .selectFrom('crew_member as leader')
    .innerJoin('crew as crew', 'crew.id', 'leader.crew_id')
    .select('crew.id as crewId')
    .where('leader.account_id', '=', String(accountId))
    .where('leader.role', '=', 'LEADER')
    .where('leader.valid_to', 'is', null)
    .where('crew.status', '=', 'ACTIVE')
    .execute();
  return rows.map((row) => Number(row.crewId));
}
