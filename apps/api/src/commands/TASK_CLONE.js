import { sql } from 'kysely';
import { actionContext, requireContext } from '../authz/authorize';
import { ApiError } from '../db/errors';
import { withAction } from '../db/withAction';
export const TASK_CLONE = async (rawCtx, input) => {
    const ctx = requireContext(rawCtx);
    const ids = await withAction(actionContext(ctx), 'CREATE', async (trx) => {
        const source = await trx
            .selectFrom('task')
            .selectAll()
            .where('id', '=', String(input.taskId))
            .forUpdate()
            .executeTakeFirst();
        if (!source)
            throw new ApiError('NOT_FOUND', 'Không tìm thấy Công việc');
        const version = await trx
            .selectFrom('catalog_version as version')
            .innerJoin('work_type as workType', 'workType.id', 'version.work_type_id')
            .select('version.id')
            .where('version.work_type_id', '=', source.work_type_id)
            .where('workType.project_id', '=', source.project_id)
            .where('version.status', '=', 'EFFECTIVE')
            .executeTakeFirst();
        if (!version) {
            throw new ApiError('RULE', 'Công việc phải gắn phiên bản danh mục đang Hiệu lực', { rule: 'RL-06' });
        }
        const cloneIds = [];
        for (const areaId of [...new Set(input.areaIds)]) {
            if (String(areaId) === String(source.area_id))
                continue;
            const clone = await trx
                .insertInto('task')
                .values({
                project_id: source.project_id,
                area_id: String(areaId),
                work_type_id: source.work_type_id,
                catalog_version_id: version.id,
                code: sql `null`,
                name: source.name,
                description: source.description,
                planned_start_date: source.planned_start_date,
                due_date: source.due_date,
                planned_quantity: source.planned_quantity,
                unit: source.unit,
                technical_requirements: source.technical_requirements,
                reference_documents: source.reference_documents,
                created_by: String(ctx.accountId),
            })
                .returning('id')
                .executeTakeFirstOrThrow();
            cloneIds.push(Number(clone.id));
        }
        if (cloneIds.length === 0)
            throw new ApiError('VALIDATION', 'Chọn ít nhất một khu vực khác khu vực của Công việc nguồn');
        return cloneIds;
    });
    return { ok: true, id: ids[0] ?? null, data: { ids } };
};
