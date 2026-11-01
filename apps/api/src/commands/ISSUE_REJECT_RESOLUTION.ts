import type { CommandResult } from '@vinacon/shared';
import { actionContext, requireContext } from '../authz/authorize';
import { ApiError } from '../db/errors';
import { withAction } from '../db/withAction';
import { notify } from '../services/notify';
import type { CommandHandler } from './types';

export const ISSUE_REJECT_RESOLUTION: CommandHandler<'ISSUE_REJECT_RESOLUTION'> = async (rawCtx, input) => {
  const ctx = requireContext(rawCtx);
  const reason = input.reason.trim();
  await withAction(actionContext(ctx), 'ISSUE_REJECT', async (trx) => {
    const issue = await trx.selectFrom('issue')
      .select('id')
      .where('id', '=', String(input.issueId))
      .forUpdate()
      .executeTakeFirst();
    if (!issue) throw new ApiError('NOT_FOUND', 'Không tìm thấy vướng mắc');

    await trx.updateTable('issue')
      .set({ status: 'IN_PROGRESS' })
      .where('id', '=', issue.id)
      .execute();
    await notify(trx, 'ISSUE_REJECTED', { issueId: Number(issue.id), reason });
  }, { reason });
  return { ok: true, id: input.issueId } satisfies CommandResult;
};
