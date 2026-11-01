import { actionContext, requireContext } from '../authz/authorize';
import { ApiError } from '../db/errors';
import { withAction } from '../db/withAction';
import { notify } from '../services/notify';
export const CATALOG_SUBMIT = async (rawCtx, input) => {
    const ctx = requireContext(rawCtx);
    await withAction(actionContext(ctx), 'CATALOG_SUBMIT', async (trx) => {
        const version = await trx
            .selectFrom('catalog_version as version')
            .innerJoin('work_type as workType', 'workType.id', 'version.work_type_id')
            .innerJoin('project', 'project.id', 'workType.project_id')
            .select(['version.id', 'version.status', 'project.status as projectStatus'])
            .where('version.id', '=', String(input.versionId))
            .forUpdate()
            .executeTakeFirst();
        if (!version)
            throw new ApiError('NOT_FOUND', 'Không tìm thấy phiên bản danh mục');
        if (version.projectStatus === 'CLOSED') {
            throw new ApiError('RULE', 'Dự án Đã kết thúc chỉ còn để xem và tra cứu; mở lại dự án trước', { rule: 'FR-09' });
        }
        if (version.status !== 'DRAFT')
            throw new ApiError('RULE', 'Chỉ gửi đề xuất từ phiên bản Nháp', { rule: 'FR-14' });
        const points = await trx
            .selectFrom('inspection_point')
            .select(['id', 'timing'])
            .where('version_id', '=', version.id)
            .execute();
        if (!points.some((point) => point.timing === 'AFTER')) {
            throw new ApiError('RULE', 'Danh mục phải có ít nhất một mốc kiểm sau thi công', { rule: 'FR-14' });
        }
        for (const point of points) {
            const criterion = await trx
                .selectFrom('inspection_criterion')
                .select('id')
                .where('point_id', '=', point.id)
                .executeTakeFirst();
            if (!criterion)
                throw new ApiError('RULE', 'Mỗi mốc kiểm phải có ít nhất một tiêu chí', { rule: 'FR-14' });
        }
        await trx.updateTable('catalog_version')
            .set({ status: 'PENDING', return_reason: null })
            .where('id', '=', version.id)
            .execute();
        await notify(trx, 'CATALOG_SUBMITTED', { catalogVersionId: Number(version.id) });
    });
    return { ok: true, id: null };
};
