import type { CommandResult } from '@vinacon/shared';
import { actionContext, requireContext } from '../authz/authorize';
import { ApiError } from '../db/errors';
import { withAction } from '../db/withAction';
import type { CommandHandler } from './types';

export const PROJECT_SUSPEND: CommandHandler<'PROJECT_SUSPEND'> = async (rawCtx, input) => {
  const ctx = requireContext(rawCtx);
  const project = await withAction(actionContext(ctx), 'PROJECT_SUSPEND', async (trx) => {
    const current = await trx.selectFrom('project').select(['id', 'status']).where('id', '=', String(input.projectId)).forUpdate().executeTakeFirst();
    if (!current) throw new ApiError('NOT_FOUND', 'Không tìm thấy dự án');
    if (current.status !== 'ACTIVE') throw new ApiError('RULE', 'Chỉ tạm dừng được dự án Đang thực hiện', { rule: 'FR-09' });
    return trx.updateTable('project').set({ status: 'SUSPENDED' }).where('id', '=', current.id).returning('id').executeTakeFirstOrThrow();
  }, { reason: input.reason.trim() });
  return { ok: true, id: Number(project.id) } satisfies CommandResult;
};
