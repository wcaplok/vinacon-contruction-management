import { EXCEPTION_STATUSES, type CommandResult } from '@vinacon/shared';
import { sql } from 'kysely';
import { actionContext, requireContext } from '../authz/authorize';
import { ApiError } from '../db/errors';
import { withAction } from '../db/withAction';
import type { CommandHandler } from './types';

export const EXCEPTION_WITHDRAW: CommandHandler<'EXCEPTION_WITHDRAW'> = async (rawCtx, input) => {
  const ctx = requireContext(rawCtx);
  await withAction(actionContext(ctx), 'EXCEPTION_WITHDRAW', async (trx) => {
    const target = await trx.selectFrom('start_exception')
      .select(['id', 'task_id as taskId'])
      .where('id', '=', String(input.exceptionId))
      .executeTakeFirst();
    if (!target) throw new ApiError('NOT_FOUND', 'Không tìm thấy yêu cầu ngoại lệ');

    await trx.selectFrom('task')
      .select('id')
      .where('id', '=', String(target.taskId))
      .forUpdate()
      .executeTakeFirst();

    const exception = await trx.selectFrom('start_exception')
      .select(['id', 'status'])
      .where('id', '=', String(target.id))
      .forUpdate()
      .executeTakeFirst();
    if (!exception) throw new ApiError('NOT_FOUND', 'Không tìm thấy yêu cầu ngoại lệ');
    if (exception.status !== EXCEPTION_STATUSES[0]) {
      throw new ApiError('RULE', 'Chỉ rút được yêu cầu ngoại lệ đang Chờ duyệt', { rule: 'FR-24' });
    }

    await trx.updateTable('start_exception').set({
      status: EXCEPTION_STATUSES[3],
      closed_at: sql`now()`,
      close_reason: input.reason.trim(),
    }).where('id', '=', exception.id).execute();
  }, { reason: input.reason.trim() });

  return { ok: true, id: input.exceptionId } satisfies CommandResult;
};
