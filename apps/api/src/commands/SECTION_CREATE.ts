import type { CommandResult } from '@vinacon/shared';
import { actionContext, requireContext } from '../authz/authorize';
import { ApiError } from '../db/errors';
import { withAction } from '../db/withAction';
import type { CommandHandler } from './types';

export const SECTION_CREATE: CommandHandler<'SECTION_CREATE'> = async (rawCtx, input) => {
  const ctx = requireContext(rawCtx);
  const sectionId = await withAction(actionContext(ctx), 'SECTION_CREATE', async (trx) => {
    const project = await trx
      .selectFrom('project')
      .select(['id', 'status'])
      .where('id', '=', String(input.projectId))
      .forUpdate()
      .executeTakeFirst();
    if (!project) throw new ApiError('NOT_FOUND', 'Không tìm thấy dự án');
    if (project.status === 'CLOSED') {
      throw new ApiError('RULE', 'Dự án Đã kết thúc chỉ còn để xem và tra cứu; mở lại dự án trước', { rule: 'FR-09' });
    }

    const row = await trx
      .insertInto('project_section')
      .values({
        project_id: project.id,
        code: input.code.trim(),
        name: input.name.trim(),
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    return Number(row.id);
  });
  return { ok: true, id: sectionId } satisfies CommandResult;
};
