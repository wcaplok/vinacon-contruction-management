import type { CommandResult } from '@vinacon/shared';
import { actionContext, requireContext } from '../authz/authorize';
import { ApiError } from '../db/errors';
import { withAction } from '../db/withAction';
import type { CommandHandler } from './types';

export const SECTION_SET_ACTIVE: CommandHandler<'SECTION_SET_ACTIVE'> = async (rawCtx, input) => {
  const ctx = requireContext(rawCtx);
  await withAction(actionContext(ctx), 'SECTION_SET_ACTIVE', async (trx) => {
    const current = await trx
      .selectFrom('project_section as section')
      .innerJoin('project as project', 'project.id', 'section.project_id')
      .select(['section.id as sectionId', 'project.status as projectStatus'])
      .where('section.id', '=', String(input.sectionId))
      .forUpdate('section')
      .executeTakeFirst();
    if (!current) throw new ApiError('NOT_FOUND', 'Không tìm thấy hạng mục');
    if (current.projectStatus === 'CLOSED') {
      throw new ApiError('RULE', 'Dự án Đã kết thúc chỉ còn để xem và tra cứu; mở lại dự án trước', { rule: 'FR-09' });
    }

    await trx
      .updateTable('project_section')
      .set({ is_active: input.active })
      .where('id', '=', String(input.sectionId))
      .execute();
  });
  return { ok: true, id: input.sectionId } satisfies CommandResult;
};
