import { TASK_STATUS_LABEL } from '@vinacon/shared';
import { sql } from 'kysely';
import { requireContext } from '../authz/authorize';
import { ApiError } from '../db/errors';
import { db } from '../db/kysely';
import { setAction } from '../db/withAction';
import { notify } from '../services/notify';
import { runOffline } from '../services/offline';
export const TASK_REPORT_FIXED = async (rawCtx, input) => {
    const ctx = requireContext(rawCtx);
    if (ctx.actingRole !== 'CREW_LEADER' || ctx.channel !== 'MOBILE') {
        throw new ApiError('FORBIDDEN', 'Chỉ Tổ trưởng được báo Đã khắc phục trên Mobile');
    }
    return runOffline(ctx, 'TASK_REPORT_FIXED', {
        input,
        action: 'REPORT_FIXED',
        duplicateConstraint: 'uq_tsh_client',
        isDuplicate: (trx) => findReport(trx, input.clientUuid),
        findDuplicate: () => findReport(db, input.clientUuid),
        canApply: async (trx) => {
            const task = await trx.selectFrom('task')
                .select(['id', 'status'])
                .where('id', '=', String(input.taskId))
                .forUpdate()
                .executeTakeFirst();
            if (!task)
                throw new ApiError('NOT_FOUND', 'Không tìm thấy Công việc');
            if (task.status === 'SUSPENDED')
                return { ok: false, reason: 'Công việc đang Tạm dừng' };
            if (task.status === 'CANCELLED')
                return { ok: false, reason: 'Công việc đã bị hủy' };
            if (task.status !== 'REWORK_REQUIRED') {
                const reason = task.status === 'ACCEPTED'
                    ? 'Mốc trước thi công cần gửi lại yêu cầu kiểm mốc'
                    : `Công việc đã chuyển sang ${TASK_STATUS_LABEL[task.status]}`;
                return { ok: false, reason };
            }
            const assignment = await trx.selectFrom('crew_assignment as assignment')
                .innerJoin('task as task', 'task.id', 'assignment.task_id')
                .innerJoin('crew as crew', 'crew.id', 'assignment.crew_id')
                .innerJoin('project_crew as projectCrew', (join) => join
                .onRef('projectCrew.crew_id', '=', 'assignment.crew_id')
                .onRef('projectCrew.project_id', '=', 'task.project_id'))
                .leftJoin('crew_member as leader', (join) => join
                .onRef('leader.crew_id', '=', 'assignment.crew_id')
                .on('leader.role', '=', 'LEADER')
                .on('leader.valid_to', 'is', null)
                .on('leader.account_id', '=', String(ctx.accountId)))
                .select(['assignment.id', 'leader.account_id as leaderAccountId'])
                .where('assignment.task_id', '=', String(input.taskId))
                .where('assignment.revoked_at', 'is', null)
                .where('crew.status', '=', 'ACTIVE')
                .where('projectCrew.left_on', 'is', null)
                .executeTakeFirst();
            if (!assignment) {
                const revokedAssignment = await trx.selectFrom('crew_assignment')
                    .select('id')
                    .where('task_id', '=', String(input.taskId))
                    .where('revoked_at', 'is not', null)
                    .executeTakeFirst();
                return revokedAssignment
                    ? { ok: false, reason: 'Công việc đã được thu hồi khỏi Tổ' }
                    : { ok: false, reason: 'Bạn không còn quyền trên Công việc này' };
            }
            if (assignment.leaderAccountId === null)
                return { ok: false, reason: 'Bạn không còn quyền trên Công việc này' };
            return { ok: true };
        },
        store: async (trx, applied) => {
            if (!applied)
                return input.taskId;
            await setAction(trx, 'REPORT_FIXED', input.note?.trim() || null);
            await trx.updateTable('task')
                .set({ status: 'CONSTRUCTION_DONE' })
                .where('id', '=', String(input.taskId))
                .execute();
            const history = await trx.selectFrom('task_status_history')
                .select('id')
                .where('client_uuid', '=', input.clientUuid)
                .executeTakeFirstOrThrow();
            return Number(history.id);
        },
        apply: async (trx) => {
            const task = await trx.selectFrom('task')
                .select('catalog_version_id as versionId')
                .where('id', '=', String(input.taskId))
                .executeTakeFirstOrThrow();
            const points = await trx.selectFrom('inspection_point as point')
                .select([
                'point.id as id',
                sql `latest_conclusion(${input.taskId}::bigint, "point"."id")`.as('conclusion'),
            ])
                .where('point.version_id', '=', task.versionId)
                .where('point.timing', '=', 'AFTER')
                .orderBy('point.sort_order')
                .execute();
            const failedPointIds = points.filter((point) => point.conclusion === 'FAIL').map((point) => String(point.id));
            if (failedPointIds.length === 0)
                return;
            const openRequests = await trx.selectFrom('inspection_request')
                .select('inspection_point_id as pointId')
                .where('task_id', '=', String(input.taskId))
                .where('status', 'in', ['WAITING', 'ON_HOLD'])
                .execute();
            const openPointIds = new Set(openRequests.map((request) => String(request.pointId)));
            for (const pointId of failedPointIds) {
                if (openPointIds.has(pointId))
                    continue;
                await setAction(trx, 'INSPECTION_REQUEST');
                const request = await trx.insertInto('inspection_request').values({
                    task_id: String(input.taskId),
                    inspection_point_id: pointId,
                    version_id: String(task.versionId),
                    request_type: 'REINSPECT',
                    created_by: String(ctx.accountId),
                    note: input.note?.trim() || null,
                }).returning('id').executeTakeFirstOrThrow();
                await notify(trx, 'INSPECTION_REQUESTED', { inspectionRequestId: Number(request.id) });
            }
        },
        notApplied: async (trx, _id, reason) => {
            await notify(trx, 'SYNC_NOT_APPLIED', {
                taskId: input.taskId,
                actorAccountId: ctx.accountId,
                kindLabel: 'Báo Đã khắc phục',
                deviceTime: input.deviceTime,
                reason,
            });
        },
    });
};
async function findReport(executor, clientUuid) {
    const row = await executor.selectFrom('task_status_history')
        .select('id')
        .where('client_uuid', '=', clientUuid)
        .executeTakeFirst();
    return row ? Number(row.id) : null;
}
