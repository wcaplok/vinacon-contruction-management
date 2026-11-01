import { requireContext, actionContext } from '../authz/authorize';
import { ApiError } from '../db/errors';
import { withAction, setAction } from '../db/withAction';
import { notify } from '../services/notify';
export const CREW_REPORT_SUBMIT = async (rawCtx, input) => {
    const ctx = requireContext(rawCtx);
    if (ctx.actingRole !== 'CREW_LEADER' && ctx.actingRole !== 'COORDINATOR') {
        throw new ApiError('FORBIDDEN', 'Bạn không có quyền gửi báo cáo cấp tổ.');
    }
    const summary = input.summary.trim();
    if (!summary) {
        throw new ApiError('VALIDATION', 'Nhập tóm tắt kết quả.', { fields: { summary: 'Nhập tóm tắt kết quả.' } });
    }
    const backlogNote = input.hasBacklog ? input.backlogNote?.trim() : undefined;
    if (input.hasBacklog && !backlogNote) {
        throw new ApiError('VALIDATION', 'Ghi nội dung tồn đọng.', { fields: { backlogNote: 'Ghi nội dung tồn đọng.' } });
    }
    const proxyReason = ctx.actingRole === 'COORDINATOR' ? input.proxyReason?.trim() : undefined;
    if (ctx.actingRole === 'COORDINATOR' && !proxyReason) {
        throw new ApiError('VALIDATION', 'Ghi lý do gửi báo cáo thay.', { fields: { proxyReason: 'Ghi lý do gửi báo cáo thay.' } });
    }
    return withAction(actionContext(ctx), 'CREW_REPORT_SUBMIT', async (trx) => {
        const task = await trx.selectFrom('task')
            .select(['id', 'project_id as projectId', 'area_id as areaId', 'status'])
            .where('id', '=', String(input.taskId))
            .forUpdate()
            .executeTakeFirst();
        if (!task)
            throw new ApiError('NOT_FOUND', 'Không tìm thấy Công việc.');
        if (task.status !== 'PASSED') {
            throw new ApiError('RULE', 'Báo cáo cấp tổ chỉ gửi khi Công việc ở trạng thái Đạt.', { rule: 'RL-09' });
        }
        const assignment = await trx.selectFrom('crew_assignment as assignment')
            .innerJoin('task as task', 'task.id', 'assignment.task_id')
            .innerJoin('crew as crew', 'crew.id', 'assignment.crew_id')
            .leftJoin('crew_member as leader', (join) => join
            .onRef('leader.crew_id', '=', 'assignment.crew_id')
            .on('leader.role', '=', 'LEADER')
            .on('leader.valid_to', 'is', null)
            .on('leader.account_id', '=', String(ctx.accountId)))
            .select([
            'assignment.crew_id as crewId',
            'crew.status as crewStatus',
            'leader.account_id as leaderAccountId',
        ])
            .where('assignment.task_id', '=', String(input.taskId))
            .where('assignment.revoked_at', 'is', null)
            .orderBy('assignment.assigned_at', 'desc')
            .orderBy('assignment.id', 'desc')
            .forUpdate('assignment')
            .executeTakeFirst();
        if (!assignment) {
            throw new ApiError('RULE', 'Công việc chưa có Tổ thực hiện để gửi báo cáo cấp tổ.');
        }
        const projectCrew = await trx.selectFrom('project_crew')
            .select(['left_on as leftOn'])
            .where('project_id', '=', String(task.projectId))
            .where('crew_id', '=', assignment.crewId)
            .orderBy('joined_on', 'desc')
            .orderBy('id', 'desc')
            .forUpdate()
            .executeTakeFirst();
        const crewStillPresent = assignment.crewStatus === 'ACTIVE' && projectCrew?.leftOn === null;
        const reopenHistory = await trx.selectFrom('task_status_history')
            .select('id')
            .where('task_id', '=', String(input.taskId))
            .where('action', '=', 'REOPEN')
            .executeTakeFirst();
        const reopenedAndCrewGone = Boolean(reopenHistory) && !crewStillPresent;
        const isProxy = ctx.actingRole === 'COORDINATOR';
        if (!isProxy && (!crewStillPresent || assignment.leaderAccountId === null)) {
            throw new ApiError('RULE', 'Tổ không còn quyền gửi báo cáo cấp tổ; Điều phối viên phụ trách sẽ gửi thay.', { rule: 'RL-13' });
        }
        if (isProxy && !reopenedAndCrewGone) {
            throw new ApiError('RULE', 'Điều phối viên chỉ gửi báo cáo thay khi Công việc được mở lại và Tổ cũ không còn.', { rule: 'RL-13' });
        }
        const inserted = await trx.insertInto('crew_report').values({
            task_id: String(input.taskId),
            submission_no: 1,
            summary,
            has_backlog: input.hasBacklog,
            backlog_note: input.hasBacklog ? backlogNote : null,
            submitted_by: String(ctx.accountId),
            is_proxy: isProxy,
            proxy_reason: isProxy ? proxyReason : null,
        }).returning(['id', 'submission_no as submissionNo']).executeTakeFirstOrThrow();
        await setAction(trx, 'SUBMIT_REPORT');
        await trx.updateTable('task').set({ status: 'CREW_REPORTED' }).where('id', '=', String(input.taskId)).execute();
        await notify(trx, 'CREW_REPORT_SUBMITTED', { taskId: input.taskId, actorAccountId: ctx.accountId });
        return {
            ok: true,
            id: Number(inserted.id),
            submissionNo: Number(inserted.submissionNo),
            status: 'CREW_REPORTED',
        };
    });
};
