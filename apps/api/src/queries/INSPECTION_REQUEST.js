import { ApiError } from '../db/errors';
import { db } from '../db/kysely';
export const INSPECTION_REQUEST = async (_ctx, params) => {
    const request = await db.selectFrom('inspection_request as request')
        .innerJoin('task as task', 'task.id', 'request.task_id')
        .innerJoin('project as project', 'project.id', 'task.project_id')
        .innerJoin('area as area', 'area.id', 'task.area_id')
        .innerJoin('inspection_point as point', 'point.id', 'request.inspection_point_id')
        .innerJoin('catalog_version as version', 'version.id', 'request.version_id')
        .innerJoin('work_type as workType', 'workType.id', 'version.work_type_id')
        .leftJoin('crew_assignment as assignment', (join) => join
        .onRef('assignment.task_id', '=', 'task.id')
        .on('assignment.revoked_at', 'is', null))
        .leftJoin('crew as crew', 'crew.id', 'assignment.crew_id')
        .select([
        'request.id as requestId',
        'request.request_type as requestType',
        'request.is_supplementary as isSupplementary',
        'request.status as requestStatus',
        'request.queued_at as queuedAt',
        'request.note as requestNote',
        'task.id as taskId',
        'task.code as taskCode',
        'task.name as taskName',
        'task.status as taskStatus',
        'task.project_id as projectId',
        'task.area_id as areaId',
        'project.name as projectName',
        'area.code as areaCode',
        'area.name as areaName',
        'crew.code as crewCode',
        'crew.name as crewName',
        'point.id as pointId',
        'point.name as pointName',
        'point.timing as timing',
        'version.id as versionId',
        'version.version_no as versionNo',
        'workType.code as workTypeCode',
        'workType.name as workTypeName',
    ])
        .where('request.id', '=', String(params.requestId))
        .executeTakeFirst();
    if (!request)
        throw new ApiError('NOT_FOUND', 'Không tìm thấy yêu cầu kiểm');
    const criteria = await db.selectFrom('inspection_criterion')
        .select(['id as criterionId', 'content', 'method_tolerance as methodTolerance'])
        .where('point_id', '=', request.pointId)
        .orderBy('sort_order')
        .orderBy('id')
        .execute();
    const previousRow = await db.selectFrom('inspection as inspection')
        .innerJoin('account as inspector', 'inspector.id', 'inspection.inspector_id')
        .select([
        'inspection.id as id',
        'inspection.conclusion as conclusion',
        'inspection.recorded_at as recordedAt',
        'inspection.remark as remark',
        'inspector.full_name as inspectorName',
    ])
        .where('inspection.task_id', '=', request.taskId)
        .where('inspection.inspection_point_id', '=', request.pointId)
        .where('inspection.apply_status', '!=', 'NOT_APPLIED')
        .orderBy('inspection.recorded_at', 'desc')
        .orderBy('inspection.id', 'desc')
        .executeTakeFirst();
    let previousInspection = null;
    if (previousRow) {
        const [previousCriteria, photos] = await Promise.all([
            db.selectFrom('criterion_result as result')
                .innerJoin('inspection_criterion as criterion', 'criterion.id', 'result.criterion_id')
                .select([
                'criterion.id as criterionId',
                'criterion.content as content',
                'result.result as result',
                'result.defect_description as defectDescription',
            ])
                .where('result.inspection_id', '=', previousRow.id)
                .orderBy('criterion.sort_order')
                .orderBy('criterion.id')
                .execute(),
            db.selectFrom('inspection_photo as photo')
                .leftJoin('criterion_result as result', 'result.id', 'photo.criterion_result_id')
                .select([
                'photo.file_key as fileKey',
                'result.criterion_id as criterionId',
                'photo.taken_at as takenAt',
            ])
                .where('photo.inspection_id', '=', previousRow.id)
                .orderBy('photo.taken_at')
                .orderBy('photo.id')
                .execute(),
        ]);
        previousInspection = {
            id: Number(previousRow.id),
            conclusion: previousRow.conclusion,
            inspectorName: previousRow.inspectorName,
            recordedAt: iso(previousRow.recordedAt),
            remark: previousRow.remark,
            criteria: previousCriteria.map((row) => ({
                criterionId: Number(row.criterionId),
                content: row.content,
                result: row.result,
                defectDescription: row.defectDescription,
            })),
            photos: photos.map((photo) => ({
                fileKey: photo.fileKey,
                url: `/photos/${photo.fileKey.split('/').map((segment) => encodeURIComponent(segment)).join('/')}`,
                criterionId: photo.criterionId === null ? null : Number(photo.criterionId),
                takenAt: iso(photo.takenAt),
            })),
        };
    }
    const fixed = request.requestType === 'REINSPECT'
        ? await db.selectFrom('task_status_history')
            .select('reason')
            .where('task_id', '=', request.taskId)
            .where('action', '=', 'REPORT_FIXED')
            .orderBy('changed_at', 'desc')
            .orderBy('id', 'desc')
            .executeTakeFirst()
        : undefined;
    return {
        request: {
            id: Number(request.requestId),
            taskId: Number(request.taskId),
            requestType: request.requestType,
            isSupplementary: request.isSupplementary,
            status: request.requestStatus,
            queuedAt: iso(request.queuedAt),
            note: request.requestNote,
        },
        task: {
            id: Number(request.taskId),
            code: request.taskCode,
            name: request.taskName,
            status: request.taskStatus,
            projectId: Number(request.projectId),
            projectName: request.projectName,
            areaId: Number(request.areaId),
            areaCode: request.areaCode,
            areaName: request.areaName,
            crewCode: request.crewCode,
            crewName: request.crewName,
            catalogVersionId: Number(request.versionId),
            catalogVersionNo: request.versionNo,
            workTypeCode: request.workTypeCode,
            workTypeName: request.workTypeName,
        },
        point: {
            id: Number(request.pointId),
            name: request.pointName,
            timing: request.timing,
        },
        criteria: criteria.map((row) => ({
            criterionId: Number(row.criterionId),
            content: row.content,
            methodTolerance: row.methodTolerance,
        })),
        previousInspection,
        fixNote: fixed?.reason ?? request.requestNote ?? null,
    };
};
function iso(value) {
    return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}
