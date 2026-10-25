import type { CommandResult } from '@vinacon/shared';
import type { Updateable } from 'kysely';
import type { DB } from '../db/types';
import { actionContext, requireContext } from '../authz/authorize';
import { ApiError } from '../db/errors';
import { withAction } from '../db/withAction';
import type { CommandHandler } from './types';

export const PROJECT_UPDATE: CommandHandler<'PROJECT_UPDATE'> = async (rawCtx, input) => {
  const ctx = requireContext(rawCtx);
  const values: Updateable<DB['project']> = {};
  if (input.name !== undefined) values.name = input.name.trim();
  if (input.location !== undefined) values.location = input.location?.trim() || null;
  if (input.investor !== undefined) values.investor = input.investor?.trim() || null;
  if (input.plannedStartDate !== undefined) values.planned_start_date = input.plannedStartDate;
  if (input.plannedEndDate !== undefined) values.planned_end_date = input.plannedEndDate;
  if (input.description !== undefined) values.description = input.description?.trim() || null;
  if (Object.keys(values).length === 0) throw new ApiError('VALIDATION', 'Chưa có thông tin cần cập nhật');

  const project = await withAction(actionContext(ctx), 'PROJECT_UPDATE', async (trx) => {
    const current = await trx.selectFrom('project').select(['id', 'status']).where('id', '=', String(input.projectId)).forUpdate().executeTakeFirst();
    if (!current) throw new ApiError('NOT_FOUND', 'Không tìm thấy dự án');
    if (current.status === 'CLOSED') {
      throw new ApiError('RULE', 'Dự án Đã kết thúc chỉ còn để xem và tra cứu; mở lại dự án trước', { rule: 'FR-09' });
    }
    return trx.updateTable('project').set(values).where('id', '=', current.id).returning('id').executeTakeFirstOrThrow();
  });
  return { ok: true, id: Number(project.id) } satisfies CommandResult;
};
