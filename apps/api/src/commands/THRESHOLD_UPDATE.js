import { sql } from 'kysely';
import { actionContext, requireContext } from '../authz/authorize';
import { ApiError } from '../db/errors';
import { withAction } from '../db/withAction';
export const THRESHOLD_UPDATE = async (rawCtx, input) => {
    const ctx = requireContext(rawCtx);
    const values = [
        input.acceptanceWaitHours,
        input.dueSoonDays,
        input.issueResolveHours,
        input.reviewWaitHours,
        input.inspectionWaitHours,
        input.consecutiveFailLimit,
    ];
    if (values.some((value) => value > 32767)) {
        throw new ApiError('VALIDATION', 'Giá trị ngưỡng vượt quá giới hạn lưu trữ');
    }
    await withAction(actionContext(ctx), 'THRESHOLD_UPDATE', async (trx) => {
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
        const updated = await trx
            .updateTable('project_threshold')
            .set({
            acceptance_wait_hours: input.acceptanceWaitHours,
            due_soon_days: input.dueSoonDays,
            issue_resolve_hours: input.issueResolveHours,
            review_wait_hours: input.reviewWaitHours,
            inspection_wait_hours: input.inspectionWaitHours,
            consecutive_fail_limit: input.consecutiveFailLimit,
            updated_at: sql `now()`,
        })
            .where('project_id', '=', project.id)
            .returning('project_id')
            .executeTakeFirst();
        if (!updated)
            throw new ApiError('NOT_FOUND', 'Không tìm thấy cấu hình ngưỡng của dự án');
    });
    return { ok: true, id: null };
};
