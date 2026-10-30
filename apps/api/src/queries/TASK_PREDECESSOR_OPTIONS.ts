import { ApiError } from '../db/errors';
import { db } from '../db/kysely';
import type { QueryHandler } from './types';

export const TASK_PREDECESSOR_OPTIONS: QueryHandler<'TASK_PREDECESSOR_OPTIONS'> = async (ctx, params) => {
  const current = await db
    .selectFrom('task')
    .select(['id', 'project_id as projectId', 'area_id as areaId'])
    .where('id', '=', String(params.taskId))
    .executeTakeFirst();
  if (!current) throw new ApiError('NOT_FOUND', 'Không tìm thấy Công việc');
  if (ctx.actingRole === 'COORDINATOR' && !ctx.projects.get(Number(current.projectId))?.areaIds.has(Number(current.areaId))) {
    throw new ApiError('NOT_FOUND', 'Không tìm thấy Công việc');
  }

  let query = db
    .selectFrom('task')
    .select(['id', 'code', 'name', 'status'])
    .where('project_id', '=', current.projectId)
    .where('id', '!=', current.id)
    .where('status', '!=', 'CANCELLED')
    .orderBy('code');
  if (params.q) query = query.where((eb) => eb.or([eb('code', 'ilike', `%${params.q}%`), eb('name', 'ilike', `%${params.q}%`)]));
  const tasks = await query.execute();
  return tasks.map((task) => ({ ...task, id: Number(task.id) }));
};
