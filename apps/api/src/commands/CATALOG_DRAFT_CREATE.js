import { actionContext, requireContext } from '../authz/authorize';
import { ApiError } from '../db/errors';
import { withAction } from '../db/withAction';
export const CATALOG_DRAFT_CREATE = async (rawCtx, input) => {
    const ctx = requireContext(rawCtx);
    const versionId = await withAction(actionContext(ctx), 'CATALOG_DRAFT_CREATE', async (trx) => {
        const workType = await trx
            .selectFrom('work_type as workType')
            .innerJoin('project', 'project.id', 'workType.project_id')
            .select(['workType.id', 'project.status as projectStatus'])
            .where('workType.id', '=', String(input.workTypeId))
            .forUpdate()
            .executeTakeFirst();
        if (!workType)
            throw new ApiError('NOT_FOUND', 'Không tìm thấy Loại công việc');
        if (workType.projectStatus === 'CLOSED') {
            throw new ApiError('RULE', 'Dự án Đã kết thúc chỉ còn để xem và tra cứu; mở lại dự án trước', { rule: 'FR-09' });
        }
        let sourceVersionId;
        if (input.fromVersionId !== undefined) {
            const source = await trx
                .selectFrom('catalog_version')
                .select('id')
                .where('id', '=', String(input.fromVersionId))
                .where('work_type_id', '=', workType.id)
                .where('status', '=', 'EFFECTIVE')
                .forUpdate()
                .executeTakeFirst();
            if (!source)
                throw new ApiError('RULE', 'Chỉ tạo bản Nháp từ phiên bản Hiệu lực của cùng Loại công việc', { rule: 'FR-14' });
            sourceVersionId = String(source.id);
        }
        const latest = await trx
            .selectFrom('catalog_version')
            .select((eb) => eb.fn.max('version_no').as('versionNo'))
            .where('work_type_id', '=', workType.id)
            .executeTakeFirstOrThrow();
        const nextVersionNo = Number(latest.versionNo ?? 0) + 1;
        const created = await trx
            .insertInto('catalog_version')
            .values({
            work_type_id: workType.id,
            version_no: nextVersionNo,
            status: 'DRAFT',
            drafted_by: String(ctx.accountId),
        })
            .returning('id')
            .executeTakeFirstOrThrow();
        if (sourceVersionId)
            await copyContent(trx, sourceVersionId, String(created.id));
        return Number(created.id);
    });
    return { ok: true, id: versionId };
};
async function copyContent(trx, sourceVersionId, targetVersionId) {
    const checklist = await trx
        .selectFrom('checklist_item')
        .select(['item_group', 'content', 'is_mandatory', 'sort_order'])
        .where('version_id', '=', sourceVersionId)
        .orderBy('sort_order')
        .execute();
    if (checklist.length > 0) {
        await trx.insertInto('checklist_item').values(checklist.map((item) => ({ version_id: targetVersionId, ...item }))).execute();
    }
    const sourcePoints = await trx
        .selectFrom('inspection_point')
        .select(['id', 'name', 'timing', 'sort_order'])
        .where('version_id', '=', sourceVersionId)
        .orderBy('sort_order')
        .execute();
    const targetPointIds = new Map();
    for (const point of sourcePoints) {
        const created = await trx
            .insertInto('inspection_point')
            .values({ version_id: targetVersionId, name: point.name, timing: point.timing, sort_order: point.sort_order })
            .returning('id')
            .executeTakeFirstOrThrow();
        targetPointIds.set(String(point.id), String(created.id));
    }
    if (sourcePoints.length === 0)
        return;
    const criteria = await trx
        .selectFrom('inspection_criterion as criterion')
        .innerJoin('inspection_point as point', 'point.id', 'criterion.point_id')
        .select(['criterion.point_id as sourcePointId', 'criterion.content', 'criterion.method_tolerance', 'criterion.sort_order'])
        .where('point.version_id', '=', sourceVersionId)
        .orderBy('point.sort_order')
        .orderBy('criterion.sort_order')
        .execute();
    if (criteria.length > 0) {
        await trx.insertInto('inspection_criterion').values(criteria.map((criterion) => ({
            point_id: targetPointIds.get(String(criterion.sourcePointId)),
            content: criterion.content,
            method_tolerance: criterion.method_tolerance,
            sort_order: criterion.sort_order,
        }))).execute();
    }
}
