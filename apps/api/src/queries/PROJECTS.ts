import type { QueryHandler } from './types';
import { db } from '../db/kysely';

export const PROJECTS: QueryHandler<'PROJECTS'> = async (ctx, params) => {
  const q = params.q?.trim();
  if (ctx.isAdmin) {
    const rows = await db
      .selectFrom('project')
      .select(['id', 'code', 'name', 'status'])
      .$if(Boolean(q), (query) => query.where((eb) => eb.or([eb('code', 'ilike', `%${q}%`), eb('name', 'ilike', `%${q}%`)])))
      .orderBy('code')
      .execute();
    return rows.map((row) => ({ ...row, id: Number(row.id), roles: [], crewIds: [], areaIds: [] }));
  }
  return [...ctx.projects.entries()]
    .filter(([, project]) => !q || project.code.toLocaleLowerCase().includes(q.toLocaleLowerCase()) || project.name.toLocaleLowerCase().includes(q.toLocaleLowerCase()))
    .map(([id, project]) => ({
      id,
      code: project.code,
      name: project.name,
      status: project.status,
      roles: [...project.roles],
      crewIds: [...project.crewIds],
      areaIds: [...project.areaIds],
    }));
};
