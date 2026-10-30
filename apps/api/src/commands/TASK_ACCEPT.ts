import type { CommandResult } from '@vinacon/shared';
import { sql } from 'kysely';
import { actionContext, requireContext } from '../authz/authorize';
import { ApiError } from '../db/errors';
import { db } from '../db/kysely';
import { withAction } from '../db/withAction';
import { notify } from '../services/notify';
import type { CommandHandler } from './types';

export const TASK_ACCEPT: CommandHandler<'TASK_ACCEPT'> = async (rawCtx, input) => {
  const ctx = requireContext(rawCtx);

  await withAction(actionContext(ctx), 'ACCEPT', async (trx) => {
    const task = await trx
      .selectFrom('task')
      .select(['id', 'status'])
      .where('id', '=', String(input.taskId))
      .forUpdate()
      .executeTakeFirst();
    if (!task) throw new ApiError('NOT_FOUND', 'Không tìm thấy Công việc');
    if (task.status !== 'AWAITING_ACCEPTANCE') {
      throw new ApiError('RULE', 'Chỉ tiếp nhận Công việc đang Chờ Tổ trưởng tổ chức thực hiện', { rule: 'FR-19' });
    }

    const assignment = await trx
      .selectFrom('crew_assignment')
      .select('id')
      .where('task_id', '=', String(input.taskId))
      .where('revoked_at', 'is', null)
      .forUpdate()
      .executeTakeFirst();
    if (!assignment) throw new ApiError('RULE', 'Công việc không còn được giao cho Tổ của bạn', { rule: 'FR-19' });

    await trx.updateTable('crew_assignment')
      .set({ accepted_by: String(ctx.accountId), accepted_at: sql`now()` })
      .where('id', '=', assignment.id)
      .where('accepted_at', 'is', null)
      .execute();
    await trx.updateTable('task')
      .set({ status: 'ACCEPTED' })
      .where('id', '=', String(input.taskId))
      .where('status', '=', 'AWAITING_ACCEPTANCE')
      .execute();

    await notify(trx, 'TASK_ACCEPTED', { taskId: Number(input.taskId), actorAccountId: ctx.accountId });
  });

  return { ok: true, id: input.taskId } satisfies CommandResult;
};
