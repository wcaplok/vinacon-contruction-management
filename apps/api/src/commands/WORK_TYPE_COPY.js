import { actionContext, requireContext } from '../authz/authorize';
import { ApiError } from '../db/errors';
import { withAction } from '../db/withAction';
export const WORK_TYPE_COPY = async (rawCtx, input) => {
    const ctx = requireContext(rawCtx);
    const workTypeId = await withAction(actionContext(ctx), 'WORK_TYPE_COPY', async (trx) => {
        const project = await trx
            .selectFrom('project')
            .select(['id', 'status'])
            .where('id', '=', String(input.projectId))
            .forUpdate()
            .executeTakeFirst();
        if (!project)
            throw new ApiError('NOT_FOUND', 'Không tìm thấy dự án');
        if (project.status === 'CLOSED') {
            throw new ApiError('RULE', 'Dự án Đã kết thúc chỉ còn để xem và tra cứu; mở lại dự án trước', { rule: 'FR-09' });
        }
        const source = await trx
            .selectFrom('work_type')
            .select(['id', 'project_id', 'code', 'name', 'trade_id', 'description'])
            .where('id', '=', String(input.sourceWorkTypeId))
            .forUpdate()
            .executeTakeFirst();
        if (!source)
            throw new ApiError('NOT_FOUND', 'Không tìm thấy Loại công việc nguồn');
        if (String(source.project_id) === String(project.id)) {
            throw new ApiError('RULE', 'Chỉ sao chép Loại công việc từ dự án khác', { rule: 'FR-13' });
        }
        const sourceVersion = await trx
            .selectFrom('catalog_version')
            .select(['id', 'version_no'])
            .where('work_type_id', '=', source.id)
            .where('status', '=', 'EFFECTIVE')
            .forUpdate()
            .executeTakeFirst();
        if (!sourceVersion) {
            throw new ApiError('RULE', 'Chỉ sao chép Loại công việc có danh mục chất lượng Hiệu lực', { rule: 'FR-13' });
        }
        const created = await trx
            .insertInto('work_type')
            .values({
            project_id: project.id,
            code: source.code,
            name: source.name,
            trade_id: source.trade_id,
            description: source.description,
        })
            .returning('id')
            .executeTakeFirstOrThrow();
        const draft = await trx
            .insertInto('catalog_version')
            .values({
            work_type_id: created.id,
            version_no: 1,
            status: 'DRAFT',
            drafted_by: String(ctx.accountId),
        })
            .returning('id')
            .executeTakeFirstOrThrow();
        const sourceChecklist = await trx
            .selectFrom('checklist_item')
            .select(['item_group', 'content', 'is_mandatory', 'sort_order'])
            .where('version_id', '=', sourceVersion.id)
            .orderBy('sort_order')
            .execute();
        if (sourceChecklist.length) {
            await trx
                .insertInto('checklist_item')
                .values(sourceChecklist.map((item) => ({ version_id: draft.id, ...item })))
                .execute();
        }
        const sourcePoints = await trx
            .selectFrom('inspection_point')
            .select(['id', 'name', 'timing', 'sort_order'])
            .where('version_id', '=', sourceVersion.id)
            .orderBy('sort_order')
            .execute();
        const pointIds = new Map();
        for (const point of sourcePoints) {
            const copiedPoint = await trx
                .insertInto('inspection_point')
                .values({ version_id: draft.id, name: point.name, timing: point.timing, sort_order: point.sort_order })
                .returning('id')
                .executeTakeFirstOrThrow();
            pointIds.set(String(point.id), String(copiedPoint.id));
        }
        if (sourcePoints.length) {
            const sourceCriteria = await trx
                .selectFrom('inspection_criterion')
                .select(['point_id', 'content', 'method_tolerance', 'sort_order'])
                .where('point_id', 'in', sourcePoints.map((point) => point.id))
                .orderBy('sort_order')
                .execute();
            if (sourceCriteria.length) {
                await trx
                    .insertInto('inspection_criterion')
                    .values(sourceCriteria.map((criterion) => ({
                    point_id: pointIds.get(String(criterion.point_id)),
                    content: criterion.content,
                    method_tolerance: criterion.method_tolerance,
                    sort_order: criterion.sort_order,
                })))
                    .execute();
            }
        }
        return Number(created.id);
    });
    return { ok: true, id: workTypeId };
};
