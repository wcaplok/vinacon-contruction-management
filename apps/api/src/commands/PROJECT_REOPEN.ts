import type { CommandResult } from '@vinacon/shared';
import { actionContext, requireContext } from '../authz/authorize';
import { ApiError } from '../db/errors';
import { withAction } from '../db/withAction';
import type { CommandHandler } from './types';

export const PROJECT_REOPEN: CommandHandler<'PROJECT_REOPEN'> = async (rawCtx, input) => {
  const ctx = requireContext(rawCtx);
  const project = await withAction(actionContext(ctx), 'PROJECT_REOPEN', async (trx) => {
    const current = await trx.selectFrom('project').select(['id', 'status']).where('id', '=', String(input.projectId)).forUpdate().executeTakeFirst();
    if (!current) throw new ApiError('NOT_FOUND', 'Không tìm thấy dự án');
    if (current.status !== 'CLOSED') throw new ApiError('RULE', 'Chỉ mở lại được dự án Đã kết thúc', { rule: 'FR-09' });
    return trx.updateTable('project').set({ status: 'ACTIVE' }).where('id', '=', current.id).returning('id').executeTakeFirstOrThrow();
  }, { reason: input.reason.trim() });
  return { ok: true, id: Number(project.id) } satisfies CommandResult;
};
