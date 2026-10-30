import type { CommandResult } from '@vinacon/shared';
import { actionContext, requireContext } from '../authz/authorize';
import { ApiError } from '../db/errors';
import { withAction } from '../db/withAction';
import type { CommandHandler } from './types';

export const WORK_TYPE_UPDATE: CommandHandler<'WORK_TYPE_UPDATE'> = async (rawCtx, input) => {
  const ctx = requireContext(rawCtx);
    const values: { name?: string; trade_id?: number | null; description?: string | null } = {};
  if (input.name !== undefined) values.name = input.name.trim();
    if ('tradeId' in input) values.trade_id = input.tradeId ?? null;
  if ('description' in input) values.description = input.description?.trim() || null;
  if (Object.keys(values).length === 0) throw new ApiError('VALIDATION', 'Chưa có thông tin cần cập nhật');

  await withAction(actionContext(ctx), 'WORK_TYPE_UPDATE', async (trx) => {
    const current = await trx
      .selectFrom('work_type as workType')
      .innerJoin('project', 'project.id', 'workType.project_id')
      .select(['workType.id as workTypeId', 'project.status as projectStatus'])
      .where('workType.id', '=', String(input.workTypeId))
      .forUpdate('workType')
      .executeTakeFirst();
    if (!current) throw new ApiError('NOT_FOUND', 'Không tìm thấy Loại công việc');
    if (current.projectStatus === 'CLOSED') {
      throw new ApiError('RULE', 'Dự án Đã kết thúc chỉ còn để xem và tra cứu; mở lại dự án trước', { rule: 'FR-09' });
    }

    await trx.updateTable('work_type').set(values).where('id', '=', current.workTypeId).execute();
  });

  return { ok: true, id: input.workTypeId } satisfies CommandResult;
};
