import type { CommandResult } from '@vinacon/shared';
import { actionContext, requireContext } from '../authz/authorize';
import { ApiError, blockersForProjectClose } from '../db/errors';
import { withAction } from '../db/withAction';
import type { CommandHandler } from './types';

export const PROJECT_CLOSE: CommandHandler<'PROJECT_CLOSE'> = async (rawCtx, input) => {
  const ctx = requireContext(rawCtx);
  try {
    const project = await withAction(actionContext(ctx), 'PROJECT_CLOSE', async (trx) => {
      const current = await trx.selectFrom('project').select(['id', 'status']).where('id', '=', String(input.projectId)).forUpdate().executeTakeFirst();
      if (!current) throw new ApiError('NOT_FOUND', 'Không tìm thấy dự án');
      if (current.status !== 'ACTIVE' && current.status !== 'SUSPENDED') {
        throw new ApiError('RULE', 'Chỉ kết thúc được dự án Đang thực hiện hoặc Tạm dừng', { rule: 'FR-09' });
      }
      return trx.updateTable('project').set({ status: 'CLOSED' }).where('id', '=', current.id).returning('id').executeTakeFirstOrThrow();
    }, { reason: input.reason.trim() });
    return { ok: true, id: Number(project.id) } satisfies CommandResult;
  } catch (error) {
    if (error instanceof ApiError && error.rule === 'FR-09' && error.message.includes('Công việc mở')) {
      throw new ApiError('BLOCKED', error.message, {
        rule: 'FR-09',
        blockers: await blockersForProjectClose(input.projectId),
      });
    }
    throw error;
  }
};
