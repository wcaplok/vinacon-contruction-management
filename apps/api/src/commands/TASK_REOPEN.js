import { REOPEN_REASON_LABEL } from '@vinacon/shared';
import { actionContext, requireContext } from '../authz/authorize';
import { ApiError } from '../db/errors';
import { setAction, withAction } from '../db/withAction';
import { notify } from '../services/notify';
export const TASK_REOPEN = async (rawCtx, input) => {
    const ctx = requireContext(rawCtx);
    const description = input.description.trim();
    if (!description) {
        throw new ApiError('VALIDATION', 'Nhập mô tả lý do mở lại Công việc.', {
            fields: { description: 'Nhập mô tả lý do mở lại Công việc.' },
        });
    }
    const reason = `${REOPEN_REASON_LABEL[input.reasonType]}: ${description}`;
    return withAction(actionContext(ctx), 'REOPEN', async (trx) => {
        const task = await trx.selectFrom('task')
            .select(['id', 'project_id as projectId', 'area_id as areaId', 'catalog_version_id as versionId', 'status'])
            .where('id', '=', String(input.taskId))
            .forUpdate()
            .executeTakeFirst();
        if (!task)
            throw new ApiError('NOT_FOUND', 'Không tìm thấy Công việc');
        if (task.status !== 'COMPLETED') {
            throw new ApiError('RULE', 'Chỉ mở lại được Công việc đã Hoàn tất.', { rule: 'FR-43' });
        }
        const project = await trx.selectFrom('project')
            .select('status')
            .where('id', '=', task.projectId)
            .forShare()
            .executeTakeFirst();
        if (!project || project.status === 'CLOSED') {
            throw new ApiError('RULE', 'Dự án Đã kết thúc; mở lại dự án trước', { rule: 'FR-43' });
        }
        const areaCoordinator = await trx.selectFrom('area_assignment as assignment')
            .innerJoin('project_member as member', 'member.id', 'assignment.member_id')
            .innerJoin('account as account', 'account.id', 'member.account_id')
            .select('assignment.id')
            .where('assignment.project_id', '=', task.projectId)
            .where('assignment.area_id', '=', task.areaId)
            .where('assignment.valid_to', 'is', null)
            .where('member.role', '=', 'COORDINATOR')
            .where('member.valid_to', 'is', null)
            .where('account.status', '=', 'ACTIVE')
            .executeTakeFirst();
        if (!areaCoordinator) {
            throw new ApiError('RULE', 'Khu vực của Công việc không còn Điều phối viên phụ trách.', { rule: 'FR-43' });
        }
        await setAction(trx, 'REOPEN', reason);
        await trx.updateTable('task')
            .set({ status: 'CONSTRUCTION_DONE' })
            .where('id', '=', String(task.id))
            .executeTakeFirstOrThrow();
        const points = await trx.selectFrom('inspection_point')
            .select('id')
            .where('version_id', '=', task.versionId)
            .where('timing', '=', 'AFTER')
            .orderBy('sort_order')
            .orderBy('id')
            .execute();
        await setAction(trx, 'INSPECTION_REQUEST');
        const requests = [];
        for (const point of points) {
            const request = await trx.insertInto('inspection_request').values({
                task_id: String(task.id),
                inspection_point_id: String(point.id),
                version_id: String(task.versionId),
                request_type: 'REINSPECT',
                is_supplementary: false,
                status: 'WAITING',
                created_by: String(ctx.accountId),
                note: reason.slice(0, 255),
            }).returning('id').executeTakeFirstOrThrow();
            requests.push(Number(request.id));
        }
        await notify(trx, 'TASK_REOPENED', { taskId: input.taskId, reason, actorAccountId: ctx.accountId });
        for (const inspectionRequestId of requests) {
            await notify(trx, 'INSPECTION_REQUESTED', { inspectionRequestId });
        }
        return { ok: true, id: input.taskId, status: 'CONSTRUCTION_DONE' };
    });
};
