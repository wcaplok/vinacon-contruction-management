import { sql } from 'kysely';
import { LIST_VIEWS, REVIEW_STATUSES } from '@vinacon/shared';
import { db } from '../db/kysely';
import { parseIdList } from './parse-id-list';
export const REVIEW_REQUESTS = async (ctx, params) => {
    const requestIds = parseIdList(params.ids);
    if (requestIds?.length === 0)
        return [];
    const project = ctx.projects.get(params.projectId);
    const role = ctx.actingRole;
    if (!project || (role !== 'COORDINATOR' && role !== 'CREW_LEADER'))
        return [];
    const areaIds = role === 'COORDINATOR' ? [...project.areaIds].map(String) : [];
    const crewIds = role === 'CREW_LEADER' ? [...project.crewIds].map(String) : [];
    if ((role === 'COORDINATOR' && areaIds.length === 0) || (role === 'CREW_LEADER' && crewIds.length === 0))
        return [];
    let query = db.selectFrom('review_request as request')
        .innerJoin('task as task', 'task.id', 'request.task_id')
        .innerJoin('crew_assignment as assignment', 'assignment.id', 'request.assignment_id')
        .innerJoin('crew as crew', 'crew.id', 'assignment.crew_id')
        .innerJoin('account as requester', 'requester.id', 'request.requested_by')
        .leftJoin('account as decider', 'decider.id', 'request.decided_by')
        .innerJoin('project_threshold as threshold', 'threshold.project_id', 'task.project_id')
        .select([
        'request.id as id',
        'task.id as taskId',
        'task.code as taskCode',
        'task.name as taskName',
        'crew.name as crewName',
        'requester.full_name as requestedByName',
        'request.reason_code as reasonCode',
        'request.proposal as proposal',
        'request.note as note',
        'request.status as status',
        'request.decision as decision',
        'request.response as response',
        'decider.full_name as decidedByName',
        'request.decided_at as decidedAt',
        'request.withdrawn_at as withdrawnAt',
        'request.withdraw_reason as withdrawReason',
        'request.requested_at as requestedAt',
        sql `request.status = ${sql.val(REVIEW_STATUSES[0])} AND request.requested_at < now() - make_interval(hours => threshold.review_wait_hours)`.as('overdue'),
    ])
        .where('task.project_id', '=', String(params.projectId));
    if (role === 'COORDINATOR')
        query = query.where('task.area_id', 'in', areaIds);
    else
        query = query.where('assignment.crew_id', 'in', crewIds);
    if (requestIds !== null)
        query = query.where('request.id', 'in', requestIds);
    if (params.status) {
        query = query.where('request.status', '=', params.status);
    }
    else if (params.view === LIST_VIEWS[0]) {
        query = query.where('request.status', '=', REVIEW_STATUSES[0]);
    }
    else if (params.view === LIST_VIEWS[1]) {
        query = query.where('request.status', 'in', REVIEW_STATUSES.slice(1));
    }
    const rows = await query
        .orderBy(sql `case when ${sql.ref('request.status')} = ${sql.val(REVIEW_STATUSES[0])} then 0 else 1 end`, 'asc')
        .orderBy(sql `case when ${sql.ref('request.status')} = ${sql.val(REVIEW_STATUSES[0])} then ${sql.ref('request.requested_at')} end`, 'asc')
        .orderBy(sql `case when ${sql.ref('request.status')} <> ${sql.val(REVIEW_STATUSES[0])} then coalesce(${sql.ref('request.decided_at')}, ${sql.ref('request.withdrawn_at')}, ${sql.ref('request.requested_at')}) end`, 'desc')
        .orderBy('request.id', 'desc')
        .execute();
    return rows.map((row) => ({
        id: Number(row.id),
        taskId: Number(row.taskId),
        taskCode: row.taskCode,
        taskName: row.taskName,
        crewName: row.crewName,
        requestedByName: row.requestedByName,
        reasonCode: row.reasonCode,
        proposal: row.proposal,
        note: row.note,
        status: row.status,
        decision: row.decision,
        response: row.response,
        decidedByName: row.decidedByName,
        decidedAt: row.decidedAt === null ? null : toIsoDateTime(row.decidedAt),
        withdrawnAt: row.withdrawnAt === null ? null : toIsoDateTime(row.withdrawnAt),
        withdrawReason: row.withdrawReason,
        requestedAt: row.requestedAt instanceof Date ? row.requestedAt.toISOString() : String(row.requestedAt),
        overdue: row.overdue,
    }));
};
function toIsoDateTime(value) {
    return value instanceof Date ? value.toISOString() : String(value);
}
