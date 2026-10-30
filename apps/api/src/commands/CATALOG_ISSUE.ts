import type { CommandResult } from '@vinacon/shared';
import { sql } from 'kysely';
import { actionContext, requireContext } from '../authz/authorize';
import { ApiError } from '../db/errors';
import { withAction } from '../db/withAction';
import { notify } from '../services/notify';
import type { CommandHandler } from './types';

export const CATALOG_ISSUE: CommandHandler<'CATALOG_ISSUE'> = async (rawCtx, input) => {
  const ctx = requireContext(rawCtx);
  await withAction(actionContext(ctx), 'CATALOG_ISSUE', async (trx) => {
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
    if (version.status !== 'PENDING') throw new ApiError('RULE', 'Chỉ ban hành được phiên bản Chờ ban hành', { rule: 'FR-14' });

    await trx.updateTable('catalog_version')
      .set({ status: 'EFFECTIVE', issued_by: String(ctx.accountId), issued_at: sql<Date>`now()` })
      .where('id', '=', version.id)
      .execute();
    await notify(trx, 'CATALOG_ISSUED', { catalogVersionId: Number(version.id) });
  });
  return { ok: true, id: null } satisfies CommandResult;
};
