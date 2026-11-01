import { sql } from 'kysely';
import { actionContext, requireContext } from '../authz/authorize';
import { ApiError } from '../db/errors';
import { setAction, withAction } from '../db/withAction';
export const TASK_CREATE = async (rawCtx, input) => {
    const ctx = requireContext(rawCtx);
    const task = await withAction(actionContext(ctx), 'CREATE', async (trx) => {
        const predecessorIds = [...new Set(input.predecessorIds.map(String))];
        if (predecessorIds.length > 0) {
            const sameProjectTasks = await trx
                .selectFrom('task')
                .select('id')
                .where('project_id', '=', String(input.projectId))
                .where('id', 'in', predecessorIds)
                .execute();
            if (sameProjectTasks.length !== predecessorIds.length) {
                throw new ApiError('RULE', 'Chỉ chọn được Công việc cùng dự án, khác chính nó, chưa Đã hủy', { rule: 'FR-17' });
            }
        }
        const version = await trx
            .selectFrom('catalog_version as version')
            .innerJoin('work_type as workType', 'workType.id', 'version.work_type_id')
            .select('version.id as versionId')
            .where('version.work_type_id', '=', String(input.workTypeId))
            .where('workType.project_id', '=', String(input.projectId))
            .where('version.status', '=', 'EFFECTIVE')
            .executeTakeFirst();
        if (!version) {
            throw new ApiError('RULE', 'Công việc phải gắn phiên bản danh mục đang Hiệu lực', { rule: 'RL-06' });
        }
        const created = await trx
            .insertInto('task')
            .values({
            project_id: String(input.projectId),
            area_id: String(input.areaId),
            work_type_id: String(input.workTypeId),
            catalog_version_id: version.versionId,
            code: sql `null`,
            name: input.name.trim(),
            description: input.description?.trim() || null,
            planned_start_date: input.plannedStartDate,
            due_date: input.dueDate,
            planned_quantity: input.plannedQuantity ?? null,
            unit: input.unit?.trim() || null,
            technical_requirements: input.technicalRequirements?.trim() || null,
            reference_documents: input.referenceDocuments?.trim() || null,
            created_by: String(ctx.accountId),
        })
            .returning(['id', 'code'])
            .executeTakeFirstOrThrow();
        if (predecessorIds.length > 0) {
            await setAction(trx, 'ADD_PREDECESSOR');
            await trx.insertInto('task_predecessor').values(predecessorIds.map((predecessorId) => ({
                task_id: created.id,
                predecessor_id: String(predecessorId),
                project_id: String(input.projectId),
                created_by: String(ctx.accountId),
            }))).execute();
        }
        return { id: Number(created.id), code: created.code };
    });
    return { ok: true, id: task.id, data: { code: task.code } };
};
