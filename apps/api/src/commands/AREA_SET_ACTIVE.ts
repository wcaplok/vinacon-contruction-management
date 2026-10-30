import type { CommandResult } from '@vinacon/shared';
import { actionContext, requireContext } from '../authz/authorize';
import { ApiError } from '../db/errors';
import { withAction } from '../db/withAction';
import type { CommandHandler } from './types';

export const AREA_SET_ACTIVE: CommandHandler<'AREA_SET_ACTIVE'> = async (rawCtx, input) => {
  const ctx = requireContext(rawCtx);
  await withAction(actionContext(ctx), 'AREA_SET_ACTIVE', async (trx) => {
    const current = await trx
      .selectFrom('area as area')
      .innerJoin('project as project', 'project.id', 'area.project_id')
      .select(['area.id as areaId', 'project.status as projectStatus'])
      .where('area.id', '=', String(input.areaId))
      .forUpdate('area')
      .executeTakeFirst();
    if (!current) throw new ApiError('NOT_FOUND', 'Không tìm thấy khu vực');
    if (current.projectStatus === 'CLOSED') {
      throw new ApiError('RULE', 'Dự án Đã kết thúc chỉ còn để xem và tra cứu; mở lại dự án trước', { rule: 'FR-09' });
    }

    await trx
      .updateTable('area')
      .set({ is_active: input.active })
      .where('id', '=', String(input.areaId))
      .execute();
  });
  return { ok: true, id: input.areaId } satisfies CommandResult;
};
