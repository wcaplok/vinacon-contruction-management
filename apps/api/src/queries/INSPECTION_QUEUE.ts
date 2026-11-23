import { INSPECTION_QUEUE_STATUS, INSPECTION_QUEUE_STATUSES, POINT_TIMINGS, type InspectionRequestType, type PointTiming } from '@vinacon/shared';
import { sql } from 'kysely';
import { ApiError } from '../db/errors';
import { db } from '../db/kysely';
import { parseIdList } from './parse-id-list';
import type { QueryHandler } from './types';

export const INSPECTION_QUEUE: QueryHandler<'INSPECTION_QUEUE'> = async (_ctx, params) => {
  const project = await db.selectFrom('project')
    .select('id')
    .where('id', '=', String(params.projectId))
    .executeTakeFirst();
  if (!project) throw new ApiError('NOT_FOUND', 'Không tìm thấy dự án');
  const requestIds = parseIdList(params.requestIds);
  if (requestIds?.length === 0) return [];

  let query = db.selectFrom('inspection_request as request')
    .innerJoin('task as task', 'task.id', 'request.task_id')
    .innerJoin('area as area', 'area.id', 'task.area_id')
    .innerJoin('inspection_point as point', 'point.id', 'request.inspection_point_id')
    .leftJoin('crew_assignment as assignment', (join) => join
      .onRef('assignment.task_id', '=', 'task.id')
      .on('assignment.revoked_at', 'is', null))
    .leftJoin('crew as crew', 'crew.id', 'assignment.crew_id')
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
      'request.status as status',
      sql<number>`round(extract(epoch from now() - ${sql.ref('request.queued_at')}) / 3600, 1)`.as('waitingHours'),
      sql<boolean>`${sql.ref('request.queued_at')} < now() - make_interval(hours => ${sql.ref('threshold.inspection_wait_hours')})`.as('overdue'),
    ])
    .where('task.project_id', '=', String(params.projectId))
    .where('request.status', 'in', [...INSPECTION_QUEUE_STATUSES]);

  if (params.areaId !== undefined) query = query.where('task.area_id', '=', String(params.areaId));
  if (requestIds !== null) query = query.where('request.id', 'in', requestIds);
  if (params.timing !== undefined) query = query.where('point.timing', '=', params.timing);
  if (params.type !== undefined) query = query.where('request.request_type', '=', params.type);

  const rows = await query
    .orderBy(sql<number>`case when ${sql.ref('request.status')} = ${sql.val(INSPECTION_QUEUE_STATUS.ON_HOLD)} then 1 else 0 end`, 'asc')
    .orderBy(sql<number>`case when ${sql.ref('point.timing')} = ${sql.val(POINT_TIMINGS[0])} then 0 else 1 end`, 'asc')
    .orderBy('request.queued_at', 'asc')
    .orderBy('request.id', 'asc')
    .execute();

  return rows.map((row) => {
    if (row.queuedAt === null) throw new ApiError('INTERNAL', 'Yêu cầu kiểm trong hàng chờ thiếu thời điểm vào hàng');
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
      timing: row.timing as PointTiming,
      requestType: row.requestType as InspectionRequestType,
      isSupplementary: Boolean(row.isSupplementary),
      queuedAt: toIso(row.queuedAt),
      waitingHours: Number(row.waitingHours),
      overdue: Boolean(row.overdue),
      status: row.status as typeof INSPECTION_QUEUE_STATUSES[number],
    };
  });
};

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}
