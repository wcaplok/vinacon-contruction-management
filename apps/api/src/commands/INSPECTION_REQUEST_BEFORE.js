import { sql } from 'kysely';
import { actionContext, requireContext } from '../authz/authorize';
import { ApiError } from '../db/errors';
import { withAction } from '../db/withAction';
import { notify } from '../services/notify';
export const INSPECTION_REQUEST_BEFORE = async (rawCtx, input) => {
    const ctx = requireContext(rawCtx);
    const id = await withAction(actionContext(ctx), 'INSPECTION_REQUEST', async (trx) => {
        const task = await trx.selectFrom('task')
            .select(['id', 'status', 'catalog_version_id as versionId'])
            .where('id', '=', String(input.taskId))
            .forUpdate()
            .executeTakeFirst();
        if (!task)
            throw new ApiError('NOT_FOUND', 'Không tìm thấy Công việc');
        if (task.status !== 'ACCEPTED') {
            throw new ApiError('RULE', 'Chỉ yêu cầu kiểm mốc trước thi công khi Công việc Đã tiếp nhận', { rule: 'FR-23' });
        }
        const point = await trx.selectFrom('inspection_point')
            .select(['id', 'name', 'timing'])
            .where('id', '=', String(input.inspectionPointId))
            .where('version_id', '=', task.versionId)
            .executeTakeFirst();
        if (!point)
            throw new ApiError('RULE', 'Mốc kiểm không thuộc danh mục của Công việc', { rule: 'FR-23' });
        if (point.timing !== 'BEFORE') {
            throw new ApiError('RULE', 'Chỉ yêu cầu kiểm mốc trước thi công tại màn hình này', { rule: 'FR-23' });
        }
        const latest = await trx.selectFrom('inspection_point as point')
            .select(sql `latest_conclusion(${task.id}::bigint, ${point.id}::bigint)`.as('conclusion'))
            .where('point.id', '=', point.id)
            .executeTakeFirstOrThrow();
        if (latest.conclusion === 'PASS') {
            throw new ApiError('RULE', 'Mốc trước thi công đã Đạt', { rule: 'FR-23' });
        }
        const existing = await trx.selectFrom('inspection_request')
            .select('id')
            .where('task_id', '=', task.id)
            .where('inspection_point_id', '=', point.id)
            .where('status', 'in', ['WAITING', 'ON_HOLD'])
            .forUpdate()
            .executeTakeFirst();
        if (existing) {
            throw new ApiError('CONFLICT', 'Mốc này đã có yêu cầu kiểm đang chờ', { rule: 'uq_ir_open' });
        }
        const request = await trx.insertInto('inspection_request').values({
            task_id: task.id,
            inspection_point_id: point.id,
            version_id: task.versionId,
            request_type: 'BEFORE',
            is_supplementary: false,
            created_by: String(ctx.accountId),
            note: input.note?.trim() || null,
        }).returning('id').executeTakeFirstOrThrow();
        await notify(trx, 'INSPECTION_REQUESTED', { inspectionRequestId: Number(request.id) });
        return Number(request.id);
    });
    return { ok: true, id };
};
