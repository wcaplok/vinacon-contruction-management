import type { ProjectAccess } from '../authz/context';
import { db } from '../db/kysely';

export async function sessionProjects(access: ReadonlyMap<number, ProjectAccess>) {
  let ids = [...access.keys()];
  if (ids.length > 1) {
    const rows = await db.selectFrom('project')
      .select('id')
      .where('id', 'in', ids.map(String))
      .orderBy('created_at', 'desc')
      .orderBy('id', 'desc')
      .execute();
    ids = rows.map(row => Number(row.id));
  }
  return ids.map(id => {
    const project = access.get(id)!;
    return {
      id, code: project.code, name: project.name, status: project.status,
      roles: [...project.roles], crewIds: [...project.crewIds], areaIds: [...project.areaIds],
    };
  });
}
