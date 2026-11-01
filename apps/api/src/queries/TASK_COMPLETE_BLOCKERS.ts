import { ApiError } from '../db/errors';
import { db } from '../db/kysely';
import { loadTaskCompleteBlockers } from '../services/task-complete-blockers';
import type { QueryHandler } from './types';

export const TASK_COMPLETE_BLOCKERS: QueryHandler<'TASK_COMPLETE_BLOCKERS'> = async (ctx, params) => {
  const task = await db.selectFrom('task')
    .select('id')
    .where('id', '=', String(params.taskId))
    .executeTakeFirst();
  if (!task) throw new ApiError('NOT_FOUND', 'Không tìm thấy Công việc');
  return loadTaskCompleteBlockers(db, Number(task.id), ctx.accountId, ctx.channel);
};
