import type { Blocker, CommandResult } from '@vinacon/shared';
import { actionContext, requireContext } from '../authz/authorize';
import { ApiError } from '../db/errors';
import { withAction } from '../db/withAction';
import type { CommandHandler } from './types';

export const PROJECT_ACTIVATE: CommandHandler<'PROJECT_ACTIVATE'> = async (rawCtx, input) => {
  const ctx = requireContext(rawCtx);
  try {
    const project = await withAction(actionContext(ctx), 'PROJECT_ACTIVATE', async (trx) => {
      const current = await trx.selectFrom('project').select(['id', 'status']).where('id', '=', String(input.projectId)).forUpdate().executeTakeFirst();
      if (!current) throw new ApiError('NOT_FOUND', 'Không tìm thấy dự án');
      if (current.status !== 'PREPARING') throw new ApiError('RULE', 'Chỉ kích hoạt được dự án Đang chuẩn bị', { rule: 'FR-09' });
      return trx.updateTable('project').set({ status: 'ACTIVE' }).where('id', '=', current.id).returning('id').executeTakeFirstOrThrow();
    });
    return { ok: true, id: Number(project.id) } satisfies CommandResult;
  } catch (error) {
    if (error instanceof ApiError && error.rule === 'FR-09' && error.message === 'Dự án chưa có QC hiệu lực') {
      const blockers: Blocker[] = [{
        kind: 'MISSING_QC',
        refId: input.projectId,
        description: 'Thành viên vai trò QC: chưa có',
        todo: 'Thêm thành viên vai trò QC ở Thành viên dự án rồi Kích hoạt lại.',
        screen: 'MH-W08',
      }];
      throw new ApiError('RULE', error.message, { rule: 'FR-09', blockers });
    }
    throw error;
  }
};
