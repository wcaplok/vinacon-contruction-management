import type { QueryHandler } from './types';
import { db } from '../db/kysely';

export const PROJECTS: QueryHandler<'PROJECTS'> = async (ctx, params) => {
  const q = params.q?.trim();
  const allowedProjects = ctx.isAdmin ? undefined : [...ctx.projects.keys()];
  if (allowedProjects && allowedProjects.length === 0) return [];

  const rows = await db
    .selectFrom('project')
    .select(['id', 'code', 'name', 'status', 'investor', 'planned_start_date', 'planned_end_date', 'location', 'description'])
    .$if(Boolean(allowedProjects), (query) => query.where('id', 'in', allowedProjects?.map(String) ?? []))
    .$if(Boolean(q), (query) => query.where((eb) => eb.or([eb('code', 'ilike', `%${q}%`), eb('name', 'ilike', `%${q}%`)])))
    .$if(ctx.channel === 'WEB', (query) => query.orderBy('created_at', 'desc').orderBy('id', 'desc'))
    .$if(ctx.channel !== 'WEB', (query) => query.orderBy('code'))
    .execute();
  if (rows.length === 0) return [];

  const managers = await db
    .selectFrom('project_member as member')
    .innerJoin('account as account', 'account.id', 'member.account_id')
    .select(['member.project_id as projectId', 'member.id as memberId', 'member.account_id as accountId', 'account.full_name as fullName'])
    .where('member.project_id', 'in', rows.map((row) => row.id))
    .where('member.role', '=', 'PROJECT_MANAGER')
    .where('member.valid_to', 'is', null)
    .orderBy('member.project_id')
    .orderBy('member.valid_from')
    .orderBy('member.id')
    .execute();
  const firstManager = new Map<string, (typeof managers)[number]>();
  for (const manager of managers) {
    if (!firstManager.has(String(manager.projectId))) firstManager.set(String(manager.projectId), manager);
  }

  return rows.map((row) => {
    const id = Number(row.id);
    const currentManager = firstManager.get(String(row.id));
    const access = ctx.projects.get(id);
    return {
      id,
      code: row.code,
      name: row.name,
      status: row.status,
      roles: access ? [...access.roles] : [],
      crewIds: access ? [...access.crewIds] : [],
      areaIds: access ? [...access.areaIds] : [],
      investor: row.investor,
      plannedStartDate: formatDate(row.planned_start_date),
      plannedEndDate: formatDate(row.planned_end_date),
      location: row.location,
      description: row.description,
      managerName: currentManager?.fullName ?? null,
      managerAccountId: currentManager ? Number(currentManager.accountId) : null,
      managerMemberId: currentManager ? Number(currentManager.memberId) : null,
    };
  });
};

function formatDate(value: Date | string | null): string | null {
  if (value === null) return null;
  return value instanceof Date ? value.toISOString().slice(0, 10) : value.slice(0, 10);
}
