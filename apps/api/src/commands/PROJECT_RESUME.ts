import type { CommandResult } from '@vinacon/shared';
import { actionContext, requireContext } from '../authz/authorize';
import { ApiError } from '../db/errors';
import { withAction } from '../db/withAction';
import type { CommandHandler } from './types';

export const PROJECT_RESUME: CommandHandler<'PROJECT_RESUME'> = async (rawCtx, input) => {
  const ctx = requireContext(rawCtx);
  const project = await withAction(actionContext(ctx), 'PROJECT_RESUME', async (trx) => {
    const current = await trx.selectFrom('project').select(['id', 'status']).where('id', '=', String(input.projectId)).forUpdate().executeTakeFirst();
    if (!current) throw new ApiError('NOT_FOUND', 'Không tìm thấy dự án');
    if (current.status !== 'SUSPENDED') throw new ApiError('RULE', 'Chỉ tiếp tục được dự án đang Tạm dừng', { rule: 'FR-09' });
    return trx.updateTable('project').set({ status: 'ACTIVE' }).where('id', '=', current.id).returning('id').executeTakeFirstOrThrow();
  });
  return { ok: true, id: Number(project.id) } satisfies CommandResult;
};
