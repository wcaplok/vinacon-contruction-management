import { sql } from 'kysely';
import { ApiError } from '../db/errors';
import { db } from '../db/kysely';
import { parseIdList } from './parse-id-list';
export const INSPECTION_QUEUE = async (_ctx, params) => {
    const project = await db.selectFrom('project')
        .select('id')
        .where('id', '=', String(params.projectId))
        .executeTakeFirst();
    if (!project)
        throw new ApiError('NOT_FOUND', 'Không tìm thấy dự án');
    const requestIds = parseIdList(params.requestIds);
    if (requestIds?.length === 0)
        return [];
    let query = db.selectFrom('v_inspection_queue as queue')
        .innerJoin('task as task', 'task.id', 'queue.task_id')
        .innerJoin('area as area', 'area.id', 'task.area_id')
        .leftJoin('crew as crew', 'crew.code', 'queue.crew_code')
        .innerJoin('project_threshold as threshold', 'threshold.project_id', 'queue.project_id')
        .select([
        'queue.request_id as requestId',
        'queue.task_id as taskId',
        'queue.task_code as taskCode',
        'queue.task_name as taskName',
        'queue.area_code as areaCode',
        'area.name as areaName',
        'queue.crew_code as crewCode',
        'crew.name as crewName',
        'queue.point_name as pointName',
        'queue.timing as timing',
        'queue.request_type as requestType',
        'queue.is_supplementary as isSupplementary',
        'queue.queued_at as queuedAt',
        'queue.waiting_hours as waitingHours',
        sql `queue.queued_at < now() - make_interval(hours => threshold.inspection_wait_hours)`.as('overdue'),
    ])
        .where('queue.project_id', '=', String(params.projectId));
    if (params.areaId !== undefined)
        query = query.where('task.area_id', '=', String(params.areaId));
    if (requestIds !== null)
        query = query.where('queue.request_id', 'in', requestIds);
    if (params.timing !== undefined)
        query = query.where('queue.timing', '=', params.timing);
    if (params.type !== undefined)
        query = query.where('queue.request_type', '=', params.type);
    const rows = await query
        .orderBy('queue.waiting_hours', 'desc')
        .orderBy('queue.queued_at', 'asc')
        .orderBy('queue.request_id', 'asc')
        .execute();
    return rows.map((row) => {
        if (row.queuedAt === null)
            throw new ApiError('INTERNAL', 'Yêu cầu kiểm trong hàng chờ thiếu thời điểm vào hàng');
        return {
            requestId: Number(row.requestId),
            taskId: Number(row.taskId),
            taskCode: row.taskCode,
            taskName: row.taskName,
            areaCode: row.areaCode,
            areaName: row.areaName,
            crewCode: row.crewCode,
            crewName: row.crewName,
            pointName: row.pointName,
            timing: row.timing,
            requestType: row.requestType,
            isSupplementary: Boolean(row.isSupplementary),
            queuedAt: toIso(row.queuedAt),
            waitingHours: Number(row.waitingHours),
            overdue: Boolean(row.overdue),
        };
    });
};
function toIso(value) {
    return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}
