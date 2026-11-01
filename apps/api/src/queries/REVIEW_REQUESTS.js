import { sql } from 'kysely';
import { db } from '../db/kysely';
export const REVIEW_REQUESTS = async (ctx, params) => {
    const areaIds = ctx.projects.get(params.projectId)?.areaIds;
    if (!areaIds?.size)
        return [];
    const rows = await db.selectFrom('review_request as request')
        .innerJoin('task as task', 'task.id', 'request.task_id')
        .innerJoin('crew_assignment as assignment', 'assignment.id', 'request.assignment_id')
        .innerJoin('crew as crew', 'crew.id', 'assignment.crew_id')
        .innerJoin('project_threshold as threshold', 'threshold.project_id', 'task.project_id')
        .select([
        'request.id as id',
        'task.id as taskId',
        'task.code as taskCode',
        'task.name as taskName',
        'crew.name as crewName',
        'request.reason_code as reasonCode',
        'request.proposal as proposal',
        'request.note as note',
        'request.status as status',
        'request.requested_at as requestedAt',
        sql `request.status = 'PENDING' AND request.requested_at < now() - make_interval(hours => threshold.review_wait_hours)`.as('overdue'),
    ])
        .where('task.project_id', '=', String(params.projectId))
        .where('task.area_id', 'in', [...areaIds].map(String))
        .where('request.status', '=', params.status)
        .orderBy('request.requested_at', 'desc')
        .orderBy('request.id', 'desc')
        .execute();
    return rows.map((row) => ({
        id: Number(row.id),
        taskId: Number(row.taskId),
        taskCode: row.taskCode,
        taskName: row.taskName,
        crewName: row.crewName,
        reasonCode: row.reasonCode,
        proposal: row.proposal,
        note: row.note,
        status: row.status,
        requestedAt: row.requestedAt instanceof Date ? row.requestedAt.toISOString() : String(row.requestedAt),
        overdue: row.overdue,
    }));
};
