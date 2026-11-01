import { TASK_STATUS_LABEL } from '@vinacon/shared';
import { sql } from 'kysely';
import { requireContext } from '../authz/authorize';
import { ApiError } from '../db/errors';
import { db } from '../db/kysely';
import { setAction } from '../db/withAction';
import { notify } from '../services/notify';
import { runOffline } from '../services/offline';
export const PROGRESS_UPDATE = async (rawCtx, input) => {
    const ctx = requireContext(rawCtx);
    if (ctx.actingRole !== 'CREW_LEADER' || ctx.channel !== 'MOBILE') {
        throw new ApiError('FORBIDDEN', 'Chỉ Tổ trưởng được cập nhật tiến độ trên Mobile');
    }
    return runOffline(ctx, 'PROGRESS_UPDATE', {
        input,
        action: 'PROGRESS',
        duplicateConstraint: 'uq_pu_client',
        isDuplicate: (trx) => findProgressUpdate(trx, input.clientUuid),
        findDuplicate: () => findProgressUpdate(db, input.clientUuid),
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
            if (task.status !== 'IN_PROGRESS' && task.status !== 'REWORK_REQUIRED') {
                return { ok: false, reason: `Công việc đã chuyển sang ${TASK_STATUS_LABEL[task.status]}` };
            }
            return { ok: true };
        },
        store: async (trx, applied) => {
            await setAction(trx, 'PROGRESS');
            const progress = await trx.insertInto('progress_update').values({
                task_id: String(input.taskId),
                step: input.step,
                quantity_today: input.quantityToday ?? null,
                recorded_by: String(ctx.accountId),
                recorded_at: input.deviceTime,
                is_applied: applied,
                client_uuid: input.clientUuid,
            }).returning('id').executeTakeFirstOrThrow();
            if (input.logContent) {
                await trx.insertInto('daily_log').values({
                    task_id: String(input.taskId),
                    log_date: sql `(${input.deviceTime}::timestamptz AT TIME ZONE 'Asia/Ho_Chi_Minh')::date`,
                    content: input.logContent,
                    worker_count: input.workerCount ?? null,
                    progress_update_id: progress.id,
                    recorded_by: String(ctx.accountId),
                    recorded_at: input.deviceTime,
                }).execute();
            }
            return Number(progress.id);
        },
        apply: async () => undefined,
        notApplied: async (trx, id, reason) => {
            await notify(trx, 'SYNC_NOT_APPLIED', {
                taskId: input.taskId,
                actorAccountId: ctx.accountId,
                kindLabel: 'Cập nhật tiến độ',
                deviceTime: input.deviceTime,
                reason,
            });
        },
    });
};
async function findProgressUpdate(executor, clientUuid) {
    const row = await executor.selectFrom('progress_update')
        .select('id')
        .where('client_uuid', '=', clientUuid)
        .executeTakeFirst();
    return row ? Number(row.id) : null;
}
