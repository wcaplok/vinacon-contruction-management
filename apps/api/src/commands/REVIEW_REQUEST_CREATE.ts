import type { CommandResult } from '@vinacon/shared';
import { actionContext, requireContext } from '../authz/authorize';
import { ApiError } from '../db/errors';
import { withAction } from '../db/withAction';
import { notify } from '../services/notify';
import type { CommandHandler } from './types';

export const REVIEW_REQUEST_CREATE: CommandHandler<'REVIEW_REQUEST_CREATE'> = async (rawCtx, input) => {
  const ctx = requireContext(rawCtx);
  const id = await withAction(actionContext(ctx), 'REVIEW_REQUEST_CREATE', async (trx) => {
    const task = await trx.selectFrom('task')
      .select(['id', 'status'])
      .where('id', '=', String(input.taskId))
      .forUpdate()
      .executeTakeFirst();
    if (!task) throw new ApiError('NOT_FOUND', 'Không tìm thấy Công việc');

    const assignment = await trx.selectFrom('crew_assignment')
      .select('id')
      .where('task_id', '=', String(input.taskId))
      .where('revoked_at', 'is', null)
      .forUpdate()
      .executeTakeFirst();
    if (!assignment) throw new ApiError('RULE', 'Công việc không còn được giao cho Tổ của bạn', { rule: 'FR-20' });

    const request = await trx.insertInto('review_request').values({
      task_id: String(input.taskId),
      assignment_id: assignment.id,
      requested_by: String(ctx.accountId),
      reason_code: input.reasonCode,
      proposal: input.proposal ?? null,
      note: input.note ?? null,
    }).returning('id').executeTakeFirstOrThrow();

    await notify(trx, 'REVIEW_REQUESTED', { reviewRequestId: Number(request.id) });
    return Number(request.id);
  });

  return { ok: true, id } satisfies CommandResult;
};
