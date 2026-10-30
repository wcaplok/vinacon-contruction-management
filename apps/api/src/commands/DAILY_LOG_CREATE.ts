import { sql } from 'kysely';
import { TASK_STATUS_LABEL, type TaskStatus } from '@vinacon/shared';
import { actionContext, requireContext } from '../authz/authorize';
import { ApiError } from '../db/errors';
import { db } from '../db/kysely';
import { withAction } from '../db/withAction';
import type { CommandHandler } from './types';

export const DAILY_LOG_CREATE: CommandHandler<'DAILY_LOG_CREATE'> = async (rawCtx, input) => {
  const ctx = requireContext(rawCtx);

  return withAction(actionContext(ctx), 'DAILY_LOG', async (trx) => {
    const task = await trx.selectFrom('task')
      .select(['id', 'status'])
      .where('id', '=', String(input.taskId))
      .forUpdate()
      .executeTakeFirst();
    if (!task) throw new ApiError('NOT_FOUND', 'Không tìm thấy Công việc');
    if (task.status === 'COMPLETED' || task.status === 'CANCELLED') {
      throw new ApiError('RULE', `Không ghi nhật ký khi Công việc ${TASK_STATUS_LABEL[task.status as TaskStatus]}`, { rule: 'FR-27' });
    }

    const log = await trx.insertInto('daily_log').values({
      task_id: task.id,
      log_date: input.logDate ?? sql<Date>`vn_today()`,
      content: input.content,
      worker_count: input.workerCount ?? null,
      corrects_log_id: input.correctsLogId === undefined ? null : String(input.correctsLogId),
      recorded_by: String(ctx.accountId),
      recorded_at: sql<Date>`now()`,
    }).returning('id').executeTakeFirstOrThrow();

    return { ok: true, id: Number(log.id) };
  });
};
