import { sql } from 'kysely';
import { ApiError } from '../db/errors';
import { setAction } from '../db/withAction';
import { handlerForTaskLevel, reassignForTask } from './issue-handler';
import { notify } from './notify';
const revokeStatuses = ['AWAITING_ACCEPTANCE', 'ACCEPTED', 'IN_PROGRESS', 'REWORK_REQUIRED'];
export async function revokeTask(trx, input) {
    const task = await trx.selectFrom('task as task')
        .leftJoin('crew_assignment as assignment', (join) => join
        .onRef('assignment.task_id', '=', 'task.id')
        .on('assignment.revoked_at', 'is', null))
        .leftJoin('crew as crew', 'crew.id', 'assignment.crew_id')
        .leftJoin('crew_member as leader', (join) => join
        .onRef('leader.crew_id', '=', 'crew.id')
        .on('leader.role', '=', 'LEADER')
        .on('leader.valid_to', 'is', null))
        .leftJoin('account as leaderAccount', (join) => join
        .onRef('leaderAccount.id', '=', 'leader.account_id')
        .on('leaderAccount.status', '=', 'ACTIVE'))
        .select([
        'task.id as taskId',
        'task.project_id as projectId',
        'task.area_id as areaId',
        'task.status as status',
        'assignment.id as assignmentId',
        'assignment.crew_id as crewId',
        'crew.name as crewName',
        'leaderAccount.id as oldLeaderAccountId',
    ])
        .where('task.id', '=', String(input.taskId))
        .forUpdate('task')
        .executeTakeFirst();
    if (!task)
        throw new ApiError('NOT_FOUND', 'Không tìm thấy Công việc');
    if (!revokeStatuses.includes(task.status)) {
        throw new ApiError('RULE', 'Chỉ thu hồi được Công việc đang chờ tiếp nhận, đã tiếp nhận, đang thực hiện hoặc yêu cầu làm lại', { rule: 'FR-21' });
    }
    if (task.assignmentId === null || task.crewId === null) {
        throw new ApiError('RULE', 'Công việc không còn được giao cho Tổ', { rule: 'FR-21' });
    }
    if (input.newCrewId !== undefined) {
        const replacementCrew = await trx.selectFrom('project_crew as projectCrew')
            .innerJoin('crew', 'crew.id', 'projectCrew.crew_id')
            .select('crew.id')
            .where('projectCrew.project_id', '=', task.projectId)
            .where('projectCrew.crew_id', '=', String(input.newCrewId))
            .where('projectCrew.left_on', 'is', null)
            .where('crew.status', '=', 'ACTIVE')
            .executeTakeFirst();
        if (!replacementCrew)
            throw new ApiError('RULE', 'Chỉ giao được cho Tổ đang hoạt động trong dự án', { rule: 'FR-18' });
    }
    await setAction(trx, 'REVOKE', input.reason);
    await trx.updateTable('crew_assignment').set({
        revoked_by: String(input.actorAccountId),
        revoked_at: sql `now()`,
        revoke_reason: input.reason,
    }).where('id', '=', task.assignmentId).where('revoked_at', 'is', null).execute();
    await trx.updateTable('task').set({ status: 'UNASSIGNED' }).where('id', '=', task.taskId).execute();
    const cleanupReason = `Thu hồi Công việc: ${input.reason}`;
    await setAction(trx, 'REVOKE_CLEANUP', input.reason);
    await trx.updateTable('review_request').set({
        status: 'WITHDRAWN',
        withdrawn_at: sql `now()`,
        withdraw_reason: cleanupReason,
    }).where('task_id', '=', task.taskId).where('status', '=', 'PENDING').execute();
    await trx.updateTable('start_exception').set({
        status: 'WITHDRAWN',
        closed_at: sql `now()`,
        close_reason: cleanupReason,
    }).where('task_id', '=', task.taskId).where('status', '=', 'PENDING').execute();
    await trx.updateTable('start_exception').set({
        status: 'EXPIRED',
        closed_at: sql `now()`,
        close_reason: cleanupReason,
    }).where('task_id', '=', task.taskId).where('status', '=', 'APPROVED').execute();
    await trx.updateTable('inspection_request').set({
        status: 'WITHDRAWN',
        closed_at: sql `now()`,
        withdraw_reason: cleanupReason,
    }).where('task_id', '=', task.taskId).where('status', 'in', ['WAITING', 'ON_HOLD']).execute();
    await trx.updateTable('checklist_result').set({
        result: 'NOT_PASS',
        waived_by_exception_id: null,
        recorded_by: String(input.actorAccountId),
        recorded_at: sql `now()`,
    }).where('task_id', '=', task.taskId).execute();
    await setAction(trx, 'ISSUE_ESCALATE', 'Thu hồi Công việc khỏi Tổ');
    const crewIssues = await trx.selectFrom('issue')
        .select(['id', 'handler_id as previousHandlerId'])
        .where('task_id', '=', task.taskId)
        .where('status', '<>', 'CLOSED')
        .where('level', '=', 'CREW')
        .forUpdate()
        .execute();
    for (const issue of crewIssues) {
        const handlerId = await handlerForTaskLevel(trx, 'COORDINATION', Number(task.projectId), Number(task.areaId), null);
        if (handlerId === null)
            throw new ApiError('RULE', 'Không tìm thấy người xử lý vướng mắc ở cấp Điều phối hoặc Quản lý dự án', { rule: 'FR-21' });
        await trx.updateTable('issue').set({ level: 'COORDINATION', handler_id: String(handlerId), handler_since: sql `now()` })
            .where('id', '=', issue.id).execute();
        await notify(trx, 'ISSUE_ESCALATED', {
            issueId: Number(issue.id),
            previousHandlerId: Number(issue.previousHandlerId),
            reason: 'Thu hồi Công việc khỏi Tổ',
        });
    }
    await reassignForTask(trx, input.taskId);
    await notify(trx, 'TASK_REVOKED', {
        taskId: input.taskId,
        crewName: task.crewName ?? '',
        oldLeaderAccountId: task.oldLeaderAccountId === null ? undefined : Number(task.oldLeaderAccountId),
        reason: input.reason,
    });
    if (input.newCrewId !== undefined) {
        await setAction(trx, 'ASSIGN');
        await trx.insertInto('crew_assignment').values({
            task_id: task.taskId,
            crew_id: String(input.newCrewId),
            assigned_by: String(input.actorAccountId),
        }).execute();
        await trx.updateTable('task').set({ status: 'AWAITING_ACCEPTANCE' }).where('id', '=', task.taskId).execute();
        await notify(trx, 'TASK_ASSIGNED', { taskId: input.taskId });
    }
}
