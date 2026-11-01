import type { CommandResult } from '@vinacon/shared';
import { actionContext, requireContext } from '../authz/authorize';
import { ApiError } from '../db/errors';
import { withAction } from '../db/withAction';
import { notify } from '../services/notify';
import type { CommandHandler } from './types';

export const ISSUE_CONFIRM_CLOSE: CommandHandler<'ISSUE_CONFIRM_CLOSE'> = async (rawCtx, input) => {
  const ctx = requireContext(rawCtx);
  await withAction(actionContext(ctx), 'ISSUE_CLOSE', async (trx) => {
    const issue = await trx.selectFrom('issue')
      .select(['id', 'is_blocking as isBlocking'])
      .where('id', '=', String(input.issueId))
      .forUpdate()
      .executeTakeFirst();
    if (!issue) throw new ApiError('NOT_FOUND', 'Không tìm thấy vướng mắc');

    await trx.updateTable('issue')
      .set({ status: 'CLOSED' })
      .where('id', '=', issue.id)
      .execute();
    if (issue.isBlocking) await notify(trx, 'BLOCKING_ISSUE_CLOSED', { issueId: Number(issue.id) });
  });
  return { ok: true, id: input.issueId } satisfies CommandResult;
};
