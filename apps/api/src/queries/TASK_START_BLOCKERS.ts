import { ApiError } from '../db/errors';
import { db } from '../db/kysely';
import { loadTaskStartBlockers } from '../services/task-start-blockers';
import type { QueryHandler } from './types';

export const TASK_START_BLOCKERS: QueryHandler<'TASK_START_BLOCKERS'> = async (_ctx, params) => {
  const task = await db.selectFrom('task')
    .select('id')
    .where('id', '=', String(params.taskId))
    .executeTakeFirst();
  if (!task) throw new ApiError('NOT_FOUND', 'Không tìm thấy Công việc');
  return loadTaskStartBlockers(db, Number(task.id));
};
