// Cần xác thực khi khảo sát thực tế: GD-06 và PH-27 chỉ cho xóa khu vực khi chưa có Công việc và chưa từng có người phụ trách (area_assignment giữ lịch sử theo RL-19); SRS FR-10 (4) chỉ nêu điều kiện chưa có Công việc.
import type { CommandResult } from '@vinacon/shared';
import { actionContext, requireContext } from '../authz/authorize';
import { ApiError } from '../db/errors';
import { withAction } from '../db/withAction';
import type { CommandHandler } from './types';

export const AREA_DELETE: CommandHandler<'AREA_DELETE'> = async (rawCtx, input) => {
  const ctx = requireContext(rawCtx);
  await withAction(actionContext(ctx), 'AREA_DELETE', async (trx) => {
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
      .deleteFrom('area')
      .where('id', '=', String(input.areaId))
      .execute();
  });
  return { ok: true, id: input.areaId } satisfies CommandResult;
};
