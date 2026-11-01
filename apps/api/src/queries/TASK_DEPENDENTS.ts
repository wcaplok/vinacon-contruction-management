import { ApiError } from '../db/errors';
import { db } from '../db/kysely';
import type { QueryHandler } from './types';

export const TASK_DEPENDENTS: QueryHandler<'TASK_DEPENDENTS'> = async (_ctx, params) => {
  const taskId = String(params.taskId);
  const task = await db.selectFrom('task')
    .select('id')
    .where('id', '=', taskId)
    .executeTakeFirst();
  if (!task) throw new ApiError('NOT_FOUND', 'Không tìm thấy Công việc');

  const rows = await db.selectFrom('task_predecessor as predecessor')
    .innerJoin('task as dependent', 'dependent.id', 'predecessor.task_id')
    .innerJoin('area', 'area.id', 'dependent.area_id')
    .select([
      'dependent.id as id',
      'dependent.code as code',
      'dependent.name as name',
      'dependent.status as status',
      'area.code as areaCode',
    ])
    .where('predecessor.predecessor_id', '=', taskId)
    .orderBy('dependent.code')
    .execute();

  return rows.map((row) => ({ ...row, id: Number(row.id) }));
};
