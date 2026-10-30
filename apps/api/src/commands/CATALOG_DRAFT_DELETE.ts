import type { CommandResult } from '@vinacon/shared';
import { actionContext, requireContext } from '../authz/authorize';
import { ApiError } from '../db/errors';
import { withAction } from '../db/withAction';
import type { CommandHandler } from './types';

export const CATALOG_DRAFT_DELETE: CommandHandler<'CATALOG_DRAFT_DELETE'> = async (rawCtx, input) => {
  const ctx = requireContext(rawCtx);
  await withAction(actionContext(ctx), 'CATALOG_DRAFT_DELETE', async (trx) => {
    const version = await trx
      .selectFrom('catalog_version as version')
      .innerJoin('work_type as workType', 'workType.id', 'version.work_type_id')
      .innerJoin('project', 'project.id', 'workType.project_id')
      .select(['version.id', 'version.status', 'project.status as projectStatus'])
      .where('version.id', '=', String(input.versionId))
      .forUpdate()
      .executeTakeFirst();
    if (!version) throw new ApiError('NOT_FOUND', 'Không tìm thấy phiên bản danh mục');
    if (version.projectStatus === 'CLOSED') {
      throw new ApiError('RULE', 'Dự án Đã kết thúc chỉ còn để xem và tra cứu; mở lại dự án trước', { rule: 'FR-09' });
    }
    if (version.status !== 'DRAFT') throw new ApiError('RULE', 'Chỉ xóa được phiên bản Nháp', { rule: 'FR-14' });
    await trx.deleteFrom('catalog_version').where('id', '=', version.id).execute();
  });
  return { ok: true, id: null } satisfies CommandResult;
};
