import { actionContext, requireContext } from '../authz/authorize';
import { ApiError } from '../db/errors';
import { withAction } from '../db/withAction';
import { notify } from '../services/notify';
export const INSPECTION_REQUEST_SUPPLEMENTARY = async (rawCtx, input) => {
    const ctx = requireContext(rawCtx);
    const id = await withAction(actionContext(ctx), 'INSPECTION_REQUEST', async (trx) => {
        const task = await trx.selectFrom('task')
            .select(['id', 'status', 'catalog_version_id as versionId'])
            .where('id', '=', String(input.taskId))
            .forUpdate()
            .executeTakeFirst();
        if (!task)
            throw new ApiError('NOT_FOUND', 'Không tìm thấy Công việc');
        if (task.status !== 'CREW_REPORTED') {
            throw new ApiError('RULE', 'Chỉ yêu cầu kiểm bổ sung khi Công việc ở trạng thái Đã báo cáo cấp tổ', { rule: 'FR-42' });
        }
        const point = await trx.selectFrom('inspection_point')
            .select(['id', 'timing'])
            .where('id', '=', String(input.inspectionPointId))
            .where('version_id', '=', task.versionId)
            .executeTakeFirst();
        if (!point || point.timing !== 'AFTER') {
            throw new ApiError('RULE', 'Chỉ yêu cầu kiểm bổ sung cho mốc kiểm sau thi công của Công việc', { rule: 'FR-42' });
        }
        const existing = await trx.selectFrom('inspection_request')
            .select('id')
            .where('task_id', '=', String(task.id))
            .where('inspection_point_id', '=', String(point.id))
            .where('status', 'in', ['WAITING', 'ON_HOLD'])
            .forUpdate()
            .executeTakeFirst();
        if (existing) {
            throw new ApiError('RULE', 'Mốc kiểm này đang có yêu cầu kiểm chờ QC xử lý', { rule: 'FR-42' });
        }
        const request = await trx.insertInto('inspection_request').values({
            task_id: String(task.id),
            inspection_point_id: String(point.id),
            version_id: String(task.versionId),
            request_type: 'AFTER',
            is_supplementary: true,
            status: 'WAITING',
            created_by: String(ctx.accountId),
            note: input.note?.trim() || null,
        }).returning('id').executeTakeFirstOrThrow();
        await notify(trx, 'INSPECTION_REQUESTED', { inspectionRequestId: Number(request.id) });
        return Number(request.id);
    });
    return { ok: true, id };
};
