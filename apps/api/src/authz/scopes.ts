import type { Role, Scope } from '@vinacon/shared';
import { db } from '../db/kysely';
import type { RequestCtx } from './context';

type ScopeTarget = { sourceId: string | number; projectId: string | number; areaId?: string | number };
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

async function hasProjectScope(ctx: RequestCtx, role: Role, data: Record<string, unknown>): Promise<boolean> {
  const projectId = readId(data.projectId);
  if (Object.hasOwn(data, 'projectId') && projectId === null) return false;
  const targets = await resolveTargets(data);
  if (!targets || (!targets.length && projectId === null)) return false;
  const projectIds = new Set(targets.map((target) => Number(target.projectId)));
  if (projectId !== null) projectIds.add(projectId);
  if (targets.some((target) => projectId !== null && Number(target.projectId) !== projectId)) return false;
  return [...projectIds].every((id) => ctx.projects.get(id)?.roles.has(role) ?? false);
}

async function hasAreaScope(ctx: RequestCtx, role: Role, data: Record<string, unknown>): Promise<boolean> {
  if (role !== 'COORDINATOR') return false;
  const projectId = readId(data.projectId);
  if (Object.hasOwn(data, 'projectId') && projectId === null) return false;
  const targets = await resolveTargets(data);
  if (!targets?.length) return false;
  if (targets.some((target) => target.areaId === undefined)) return false;
  if (targets.some((target) => projectId !== null && Number(target.projectId) !== projectId)) return false;
  return targets.every((target) => {
    const project = ctx.projects.get(Number(target.projectId));
    return project?.roles.has(role) === true && project.areaIds.has(Number(target.areaId));
  });
}

async function hasOwnCrewScope(ctx: RequestCtx, role: Role, data: Record<string, unknown>): Promise<boolean> {
  if (role !== 'CREW_LEADER') return false;
  const crewId = readId(data.crewId);
  if (crewId !== null) {
    return [...ctx.projects.values()].some((project) => project.roles.has(role) && project.crewIds.has(crewId));
  }
  const crewMember = readId(data.crewMemberId);
  if (crewMember === null || Object.hasOwn(data, 'crewMemberId') === false) return false;
  const row = await db
    .selectFrom('crew_member')
    .select('crew_id as crewId')
    .where('id', '=', String(crewMember))
    .executeTakeFirst();
  return row !== undefined && [...ctx.projects.values()].some(
    (project) => project.roles.has(role) && project.crewIds.has(Number(row.crewId)),
  );
}

async function hasCrewOfTaskScope(ctx: RequestCtx, role: Role, data: Record<string, unknown>): Promise<boolean> {
  if (role !== 'CREW_LEADER') return false;
  const taskIds = readIdGroup(data, 'taskId', 'taskIds');
  if (!taskIds.present || !taskIds.valid || taskIds.ids.length === 0) return false;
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
    .where('task.id', 'in', taskIds.ids.map(String))
    .execute();
  const byTask = new Map(rows.map((row) => [Number(row.taskId), row]));
  if (taskIds.ids.some((id) => !byTask.has(id))) return false;
  return taskIds.ids.every((id) => {
    const row = byTask.get(id);
    const project = row ? ctx.projects.get(Number(row.projectId)) : undefined;
    return project?.roles.has(role) === true && project.crewIds.has(Number(row?.crewId));
  });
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
      'issue.reporter_id as reporterId',
      'issue.crew_id as crewId',
      'issue.task_id as taskId',
      'task.project_id as projectId',
      'task.area_id as areaId',
    ])
    .where('issue.id', '=', String(issueId))
    .executeTakeFirst();
  if (!issue) return false;

  const projectId = Number(issue.projectId);
  const areaId = Number(issue.areaId);
  const reporterId = Number(issue.reporterId);
  const rights = new Set<string>();
    // Cần xác thực khi khảo sát thực tế: Nếu người ghi có nhiều vai trò trong dự án, vai trò nào quyết định nhánh reporterRightsHolders? Bảng issue không lưu vai trò lúc ghi.
  const historicalRoles = await db
    .selectFrom('project_member')
    .select('role')
    .where('project_id', '=', String(projectId))
    .where('account_id', '=', String(reporterId))
    .execute();
  const reporterProjectRoles = new Set(historicalRoles.map((item) => item.role));

  if (issue.crewId !== null) {
    const reporterLedThatCrew = await db
      .selectFrom('crew_member')
      .select('id')
      .where('crew_id', '=', String(issue.crewId))
      .where('account_id', '=', String(reporterId))
      .where('role', '=', 'LEADER')
      .executeTakeFirst();
    if (reporterLedThatCrew) {
      const holdingLeader = await activeLeaderForTaskCrew(Number(issue.taskId), projectId, Number(issue.crewId));
      if (holdingLeader !== null) addRight(rights, holdingLeader, 'CREW_LEADER');
      else await addAreaOrProjectHandlers(rights, projectId, areaId);
    }
  }

  if (reporterProjectRoles.has('QC')) {
    const stillQc = await isActiveProjectMember(reporterId, projectId, 'QC');
    const holders = stillQc ? [reporterId] : await activeProjectMembers(projectId, 'QC');
    for (const holder of holders) addRight(rights, holder, 'QC');
  }

  if (reporterProjectRoles.has('COORDINATOR')) {
    const reporterAssigned = await isActiveAreaCoordinator(reporterId, projectId, areaId);
    const coordinators = reporterAssigned ? [reporterId] : await activeAreaCoordinators(projectId, areaId);
    if (coordinators.length) {
      for (const holder of coordinators) addRight(rights, holder, 'COORDINATOR');
    } else {
      for (const holder of await activeProjectMembers(projectId, 'PROJECT_MANAGER')) addRight(rights, holder, 'PROJECT_MANAGER');
    }
  }

  if (reporterProjectRoles.has('PROJECT_MANAGER')) {
    const reporterIsManager = await isActiveProjectMember(reporterId, projectId, 'PROJECT_MANAGER');
    const managers = reporterIsManager ? [reporterId] : await activeProjectMembers(projectId, 'PROJECT_MANAGER');
    for (const holder of managers) addRight(rights, holder, 'PROJECT_MANAGER');
  }

  return rights.has(`${ctx.accountId}:${role}`);
}

async function hasRequesterScope(ctx: RequestCtx, role: Role, data: Record<string, unknown>): Promise<boolean> {
  if (role !== 'CREW_LEADER') return false;
  const requestId = readId(data.reviewRequestId);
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
    .selectFrom('task').select(['id as sourceId', 'project_id as projectId', 'area_id as areaId'])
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
    .selectFrom('project_crew').select(['crew_id as sourceId', 'project_id as projectId'])
    .where('crew_id', 'in', ids.map(String)).execute());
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
      .select(['request.id as sourceId', 'task.project_id as projectId', 'task.area_id as areaId'])
      .where('request.id', 'in', ids.map(String)).execute();
  }
  if (table === 'start_exception') {
    return db.selectFrom('start_exception as exception').innerJoin('task as task', 'task.id', 'exception.task_id')
      .select(['exception.id as sourceId', 'task.project_id as projectId', 'task.area_id as areaId'])
      .where('exception.id', 'in', ids.map(String)).execute();
  }
  if (table === 'inspection_request') {
    return db.selectFrom('inspection_request as request').innerJoin('task as task', 'task.id', 'request.task_id')
      .select(['request.id as sourceId', 'task.project_id as projectId', 'task.area_id as areaId'])
      .where('request.id', 'in', ids.map(String)).execute();
  }
  if (table === 'inspection') {
    return db.selectFrom('inspection as inspection').innerJoin('task as task', 'task.id', 'inspection.task_id')
      .select(['inspection.id as sourceId', 'task.project_id as projectId', 'task.area_id as areaId'])
      .where('inspection.id', 'in', ids.map(String)).execute();
  }
  return db.selectFrom('issue as issue').innerJoin('task as task', 'task.id', 'issue.task_id')
    .select(['issue.id as sourceId', 'task.project_id as projectId', 'task.area_id as areaId'])
    .where('issue.id', 'in', ids.map(String)).execute();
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
  if (!group.valid || group.ids.length === 0) {
    queries.push(Promise.resolve(null));
    return;
  }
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

async function activeLeaderForTaskCrew(taskId: number, projectId: number, crewId: number): Promise<number | null> {
  const row = await db
    .selectFrom('crew_assignment as assignment')
    .innerJoin('project_crew as projectCrew', (join) => join
      .onRef('projectCrew.crew_id', '=', 'assignment.crew_id')
      .on('projectCrew.left_on', 'is', null))
    .innerJoin('crew as crew', (join) => join.onRef('crew.id', '=', 'assignment.crew_id').on('crew.status', '=', 'ACTIVE'))
    .innerJoin('crew_member as member', (join) => join
      .onRef('member.crew_id', '=', 'crew.id')
      .on('member.role', '=', 'LEADER')
      .on('member.valid_to', 'is', null))
    .innerJoin('account as account', (join) => join
      .onRef('account.id', '=', 'member.account_id')
      .on('account.status', '=', 'ACTIVE'))
    .select('member.account_id as accountId')
    .where('assignment.task_id', '=', String(taskId))
    .where('assignment.crew_id', '=', String(crewId))
    .where('assignment.revoked_at', 'is', null)
    .where('projectCrew.project_id', '=', String(projectId))
    .executeTakeFirst();
  return row?.accountId === null || row === undefined ? null : Number(row.accountId);
}

async function addAreaOrProjectHandlers(rights: Set<string>, projectId: number, areaId: number): Promise<void> {
  const coordinators = await activeAreaCoordinators(projectId, areaId);
  if (coordinators.length) {
    for (const accountId of coordinators) addRight(rights, accountId, 'COORDINATOR');
  } else {
    for (const accountId of await activeProjectMembers(projectId, 'PROJECT_MANAGER')) addRight(rights, accountId, 'PROJECT_MANAGER');
  }
}

async function activeAreaCoordinators(projectId: number, areaId: number): Promise<number[]> {
  const rows = await db
    .selectFrom('area_assignment as assignment')
    .innerJoin('project_member as member', 'member.id', 'assignment.member_id')
    .innerJoin('account as account', 'account.id', 'member.account_id')
    .select('member.account_id as accountId')
    .where('assignment.project_id', '=', String(projectId))
    .where('assignment.area_id', '=', String(areaId))
    .where('assignment.valid_to', 'is', null)
    .where('member.project_id', '=', String(projectId))
    .where('member.role', '=', 'COORDINATOR')
    .where('member.valid_to', 'is', null)
    .where('account.status', '=', 'ACTIVE')
    .execute();
  return rows.map((row) => Number(row.accountId));
}

async function activeProjectMembers(projectId: number, role: string): Promise<number[]> {
  const rows = await db
    .selectFrom('project_member as member')
    .innerJoin('account as account', 'account.id', 'member.account_id')
    .select('member.account_id as accountId')
    .where('member.project_id', '=', String(projectId))
    .where('member.role', '=', role)
    .where('member.valid_to', 'is', null)
    .where('account.status', '=', 'ACTIVE')
    .execute();
  return rows.map((row) => Number(row.accountId));
}

async function isActiveAreaCoordinator(accountId: number, projectId: number, areaId: number): Promise<boolean> {
  const row = await db
    .selectFrom('area_assignment as assignment')
    .innerJoin('project_member as member', 'member.id', 'assignment.member_id')
    .innerJoin('account as account', 'account.id', 'member.account_id')
    .select('member.id')
    .where('assignment.project_id', '=', String(projectId))
    .where('assignment.area_id', '=', String(areaId))
    .where('assignment.valid_to', 'is', null)
    .where('member.account_id', '=', String(accountId))
    .where('member.role', '=', 'COORDINATOR')
    .where('member.valid_to', 'is', null)
    .where('account.status', '=', 'ACTIVE')
    .executeTakeFirst();
  return row !== undefined;
}

async function isActiveProjectMember(accountId: number, projectId: number, role: string): Promise<boolean> {
  const row = await db
    .selectFrom('project_member as member')
    .innerJoin('account as account', 'account.id', 'member.account_id')
    .select('member.id')
    .where('member.project_id', '=', String(projectId))
    .where('member.account_id', '=', String(accountId))
    .where('member.role', '=', role)
    .where('member.valid_to', 'is', null)
    .where('account.status', '=', 'ACTIVE')
    .executeTakeFirst();
  return row !== undefined;
}

function addRight(rights: Set<string>, accountId: number, role: Role): void {
  rights.add(`${accountId}:${role}`);
}
