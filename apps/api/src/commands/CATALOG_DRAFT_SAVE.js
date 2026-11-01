import { actionContext, requireContext } from '../authz/authorize';
import { ApiError } from '../db/errors';
import { withAction } from '../db/withAction';
export const CATALOG_DRAFT_SAVE = async (rawCtx, input) => {
    const ctx = requireContext(rawCtx);
    await withAction(actionContext(ctx), 'CATALOG_DRAFT_SAVE', async (trx) => {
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
            throw new ApiError('RULE', 'Chỉ sửa được danh mục ở phiên bản Nháp', { rule: 'FR-14' });
        const pointIds = trx.selectFrom('inspection_point').select('id').where('version_id', '=', version.id);
        await trx.deleteFrom('inspection_criterion').where('point_id', 'in', pointIds).execute();
        await trx.deleteFrom('inspection_point').where('version_id', '=', version.id).execute();
        await trx.deleteFrom('checklist_item').where('version_id', '=', version.id).execute();
        if (input.changeNote !== undefined) {
            await trx.updateTable('catalog_version')
                .set({ change_note: input.changeNote?.trim() || null })
                .where('id', '=', version.id)
                .execute();
        }
        if (input.checklistItems.length > 0) {
            await trx.insertInto('checklist_item').values(input.checklistItems.map((item, sortOrder) => ({
                version_id: version.id,
                item_group: item.group,
                content: item.content.trim(),
                is_mandatory: item.isMandatory,
                sort_order: sortOrder,
            }))).execute();
        }
        for (const [sortOrder, point] of input.inspectionPoints.entries()) {
            const created = await trx
                .insertInto('inspection_point')
                .values({
                version_id: version.id,
                name: point.name.trim(),
                timing: point.timing,
                sort_order: sortOrder,
            })
                .returning('id')
                .executeTakeFirstOrThrow();
            await trx.insertInto('inspection_criterion').values(point.criteria.map((criterion, criterionOrder) => ({
                point_id: created.id,
                content: criterion.content.trim(),
                method_tolerance: criterion.methodTolerance?.trim() || null,
                sort_order: criterionOrder,
            }))).execute();
        }
    });
    return { ok: true, id: null };
};
