import type { CommandResult } from '@vinacon/shared';
import { actionContext, requireContext } from '../authz/authorize';
import { ApiError } from '../db/errors';
import { withAction } from '../db/withAction';
import type { CommandHandler } from './types';

export const AREA_CREATE: CommandHandler<'AREA_CREATE'> = async (rawCtx, input) => {
  const ctx = requireContext(rawCtx);
  const areaId = await withAction(actionContext(ctx), 'AREA_CREATE', async (trx) => {
    const section = await trx
      .selectFrom('project_section as section')
      .innerJoin('project as project', 'project.id', 'section.project_id')
      .select(['section.id as sectionId', 'section.project_id as projectId', 'project.status as projectStatus'])
      .where('section.id', '=', String(input.sectionId))
      .forUpdate('section')
      .executeTakeFirst();
    if (!section) throw new ApiError('NOT_FOUND', 'Không tìm thấy hạng mục');
    if (section.projectStatus === 'CLOSED') {
      throw new ApiError('RULE', 'Dự án Đã kết thúc chỉ còn để xem và tra cứu; mở lại dự án trước', { rule: 'FR-09' });
    }

    const row = await trx
      .insertInto('area')
      .values({
        section_id: section.sectionId,
        project_id: section.projectId,
        code: input.code.trim(),
        name: input.name.trim(),
        location_desc: input.locationDesc?.trim() || null,
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    return Number(row.id);
  });
  return { ok: true, id: areaId } satisfies CommandResult;
};
