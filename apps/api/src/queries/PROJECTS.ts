import { LIST_VIEWS, PROJECT_STATUSES } from '@vinacon/shared';
import { sql } from 'kysely';
import type { QueryHandler } from './types';
import { db } from '../db/kysely';

export const PROJECTS: QueryHandler<'PROJECTS'> = async (ctx, params) => {
  const q = params.q?.trim();
  const paged = params.view !== undefined || params.page !== undefined || params.pageSize !== undefined;
  const allowedProjects = ctx.isAdmin ? undefined : [...ctx.projects.keys()];
  if (allowedProjects && allowedProjects.length === 0) return paged ? { items: [], total: 0, viewCounts: { open: 0, processed: 0, total: 0 } } : [];
  const openStatuses = PROJECT_STATUSES.slice(0, 2);
  const closedStatuses = PROJECT_STATUSES.slice(2);

  const filteredQuery = db.selectFrom('project')
    .$if(Boolean(allowedProjects), (query) => query.where('id', 'in', allowedProjects?.map(String) ?? []))
    .$if(Boolean(q), (query) => query.where((eb) => eb.or([eb('code', 'ilike', `%${q}%`), eb('name', 'ilike', `%${q}%`)])));
  let rowsQuery = filteredQuery.select(['id', 'code', 'name', 'status', 'investor', 'planned_start_date', 'planned_end_date', 'location', 'description']);
  if (params.view === LIST_VIEWS[0]) rowsQuery = rowsQuery.where('status', 'in', [...openStatuses]);
  if (params.view === LIST_VIEWS[1]) rowsQuery = rowsQuery.where('status', 'in', [...closedStatuses]);
  if (params.view === LIST_VIEWS[2]) {
    rowsQuery = rowsQuery.orderBy(sql<number>`case when ${sql.ref('status')} in (${sql.val(openStatuses[0])}, ${sql.val(openStatuses[1])}) then 0 else 1 end`, 'asc');
  }
  if (paged) rowsQuery = rowsQuery.orderBy('code', 'asc').orderBy('id', 'asc');
  else if (ctx.channel === 'WEB') rowsQuery = rowsQuery.orderBy('created_at', 'desc').orderBy('id', 'desc');
  else rowsQuery = rowsQuery.orderBy('code', 'asc').orderBy('id', 'asc');
  if (paged) rowsQuery = rowsQuery.limit(params.pageSize ?? 50).offset(((params.page ?? 1) - 1) * (params.pageSize ?? 50));

  const countQuery = filteredQuery
    .$if(params.view === LIST_VIEWS[0], (query) => query.where('status', 'in', [...openStatuses]))
    .$if(params.view === LIST_VIEWS[1], (query) => query.where('status', 'in', [...closedStatuses]))
    .select((eb) => eb.fn.countAll<number>().as('total'));
  const statusCountsQuery = filteredQuery.select(['status'])
    .select((eb) => eb.fn.countAll<number>().as('count'))
    .groupBy('status');

  const [rows, count, statusCounts] = await Promise.all([
    rowsQuery.execute(),
    paged ? countQuery.executeTakeFirstOrThrow() : Promise.resolve(null),
    paged ? statusCountsQuery.execute() : Promise.resolve([]),
  ]);
  const statusCount = (status: string) => Number(statusCounts.find((row) => row.status === status)?.count ?? 0);
  const open = statusCount(openStatuses[0]!) + statusCount(openStatuses[1]!);
  const processed = statusCount(closedStatuses[0]!) + statusCount(closedStatuses[1]!);
  if (rows.length === 0) return paged ? { items: [], total: Number(count?.total ?? 0), viewCounts: { open, processed, total: open + processed } } : [];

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

  const items = rows.map((row) => {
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
  if (!paged) return items;

  return { items, total: Number(count?.total ?? 0), viewCounts: { open, processed, total: open + processed } };
};

function formatDate(value: Date | string | null): string | null {
  if (value === null) return null;
  return value instanceof Date ? value.toISOString().slice(0, 10) : value.slice(0, 10);
}
