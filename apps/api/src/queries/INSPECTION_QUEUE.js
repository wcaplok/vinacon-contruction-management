import { INSPECTION_QUEUE_PROCESSED_STATUSES, INSPECTION_QUEUE_STATUS, INSPECTION_QUEUE_STATUSES, POINT_TIMINGS, } from '@vinacon/shared';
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
    let query = db.selectFrom('inspection_request as request')
        .innerJoin('task as task', 'task.id', 'request.task_id')
        .innerJoin('area as area', 'area.id', 'task.area_id')
        .innerJoin('inspection_point as point', 'point.id', 'request.inspection_point_id')
        .leftJoin('crew_assignment as assignment', (join) => join
        .onRef('assignment.task_id', '=', 'task.id')
        .on('assignment.revoked_at', 'is', null))
        .leftJoin('crew as crew', 'crew.id', 'assignment.crew_id')
        .leftJoin('inspection as inspection', 'inspection.request_id', 'request.id')
        .leftJoin('account as inspector', 'inspector.id', 'inspection.inspector_id')
        .innerJoin('project_threshold as threshold', 'threshold.project_id', 'task.project_id')
        .select([
        'request.id as requestId',
        'task.id as taskId',
        'task.code as taskCode',
        'task.name as taskName',
        'area.code as areaCode',
        'area.name as areaName',
        'crew.code as crewCode',
        'crew.name as crewName',
        'point.name as pointName',
        'point.timing as timing',
        'request.request_type as requestType',
        'request.is_supplementary as isSupplementary',
        'request.queued_at as queuedAt',
        'request.closed_at as closedAt',
        'request.withdraw_reason as withdrawReason',
        'request.status as status',
        'inspection.id as inspectionId',
        'inspection.conclusion as conclusion',
        'inspection.recorded_at as recordedAt',
        'inspector.full_name as inspectorName',
        sql `round(extract(epoch from now() - ${sql.ref('request.queued_at')}) / 3600, 1)`.as('waitingHours'),
        sql `${sql.ref('request.queued_at')} < now() - make_interval(hours => ${sql.ref('threshold.inspection_wait_hours')})`.as('overdue'),
    ])
        .where('task.project_id', '=', String(params.projectId));
    if (params.view === 'OPEN')
        query = query.where('request.status', 'in', [...INSPECTION_QUEUE_STATUSES]);
    if (params.view === 'PROCESSED')
        query = query.where('request.status', 'in', [...INSPECTION_QUEUE_PROCESSED_STATUSES]);
    if (params.areaId !== undefined)
        query = query.where('task.area_id', '=', String(params.areaId));
    if (requestIds !== null)
        query = query.where('request.id', 'in', requestIds);
    if (params.timing !== undefined)
        query = query.where('point.timing', '=', params.timing);
    if (params.type !== undefined)
        query = query.where('request.request_type', '=', params.type);
    const rows = await query
        .orderBy(sql `case when ${sql.ref('request.status')} in ('WAITING', 'ON_HOLD') then 0 else 1 end`, 'asc')
        .orderBy(sql `case when ${sql.ref('request.status')} = ${sql.val(INSPECTION_QUEUE_STATUS.ON_HOLD)} then 1 else 0 end`, 'asc')
        .orderBy(sql `case when ${sql.ref('request.status')} in ('WAITING', 'ON_HOLD') and ${sql.ref('point.timing')} = ${sql.val(POINT_TIMINGS[0])} then 0 when ${sql.ref('request.status')} in ('WAITING', 'ON_HOLD') then 1 else 0 end`, 'asc')
        .orderBy(sql `case when ${sql.ref('request.status')} in ('WAITING', 'ON_HOLD') then ${sql.ref('request.queued_at')} end`, 'asc')
        .orderBy(sql `case when ${sql.ref('request.status')} in ('INSPECTED', 'WITHDRAWN') then coalesce(${sql.ref('inspection.recorded_at')}, ${sql.ref('request.closed_at')}) end`, 'desc')
        .orderBy('request.id', 'desc')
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
            closedAt: row.closedAt === null ? null : toIso(row.closedAt),
            waitingHours: Number(row.waitingHours),
            overdue: Boolean(row.overdue),
            status: row.status,
            inspectionId: row.inspectionId === null ? null : Number(row.inspectionId),
            conclusion: row.conclusion,
            inspectorName: row.inspectorName,
            recordedAt: row.recordedAt === null ? null : toIso(row.recordedAt),
            withdrawReason: row.withdrawReason,
        };
    });
};
function toIso(value) {
    return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}
