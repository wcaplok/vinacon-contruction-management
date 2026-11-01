import { TASK_ACTION_RULES } from '@vinacon/shared';
import { sql } from 'kysely';
import { ApiError } from '../db/errors';
import { db } from '../db/kysely';
export const INSPECTION = async (ctx, params) => {
    const row = await db.selectFrom('inspection as inspection')
        .innerJoin('task as task', 'task.id', 'inspection.task_id')
        .innerJoin('project as project', 'project.id', 'task.project_id')
        .innerJoin('area as area', 'area.id', 'task.area_id')
        .innerJoin('inspection_point as point', 'point.id', 'inspection.inspection_point_id')
        .innerJoin('account as inspector', 'inspector.id', 'inspection.inspector_id')
        .select([
        'inspection.id as id',
        'inspection.task_id as taskId',
        'inspection.inspection_point_id as pointId',
        'inspection.conclusion as conclusion',
        'inspection.apply_status as applyStatus',
        'inspection.recorded_at as recordedAt',
        'inspection.received_at as receivedAt',
        'inspection.remark as remark',
        'inspection.previous_inspection_id as previousInspectionId',
        'inspector.full_name as inspectorName',
        'task.project_id as projectId',
        'project.name as projectName',
        'project.status as projectStatus',
        'task.area_id as areaId',
        'area.code as areaCode',
        'area.name as areaName',
        'task.code as taskCode',
        'task.name as taskName',
        'task.status as taskStatus',
        'point.name as pointName',
        'point.timing as timing',
    ])
        .where('inspection.id', '=', String(params.inspectionId))
        .executeTakeFirst();
    if (!row)
        throw new ApiError('NOT_FOUND', 'Không tìm thấy lần kiểm');
    const [latest, waitingRequest, criteria, photos, linkedIssues] = await Promise.all([
        db.selectFrom('inspection_point as point')
            .select(sql `latest_conclusion(${row.taskId}::bigint, ${row.pointId}::bigint)`.as('conclusion'))
            .where('point.id', '=', String(row.pointId))
            .executeTakeFirstOrThrow(),
        db.selectFrom('inspection_request')
            .select(['id', 'status', 'queued_at as queuedAt', 'note'])
            .where('task_id', '=', String(row.taskId))
            .where('inspection_point_id', '=', String(row.pointId))
            .where('status', 'in', ['WAITING', 'ON_HOLD'])
            .orderBy('queued_at', 'desc')
            .executeTakeFirst(),
        db.selectFrom('criterion_result as result')
            .innerJoin('inspection_criterion as criterion', 'criterion.id', 'result.criterion_id')
            .select([
            'criterion.id as criterionId',
            'criterion.content as content',
            'result.result as result',
            'result.defect_description as defectDescription',
        ])
            .where('result.inspection_id', '=', String(row.id))
            .orderBy('criterion.sort_order', 'asc')
            .execute(),
        db.selectFrom('inspection_photo as photo')
            .leftJoin('criterion_result as result', 'result.id', 'photo.criterion_result_id')
            .select([
            'photo.file_key as fileKey',
            'result.criterion_id as criterionId',
            'photo.taken_at as takenAt',
        ])
            .where('photo.inspection_id', '=', String(row.id))
            .orderBy('photo.taken_at', 'asc')
            .execute(),
        db.selectFrom('issue')
            .select(['id', 'content', 'status'])
            .where('inspection_id', '=', String(row.id))
            .orderBy('recorded_at', 'asc')
            .execute(),
    ]);
    const requestRule = TASK_ACTION_RULES.find((rule) => rule.action === 'REQUEST_INSPECTION');
    const canRequestBefore = Boolean(requestRule
        && ctx.actingRole === 'CREW_LEADER'
        && ctx.channel === 'MOBILE'
        && row.timing === 'BEFORE'
        && row.taskStatus === 'ACCEPTED'
        && latest.conclusion !== 'PASS'
        && !waitingRequest);
    return {
        inspection: {
            id: Number(row.id),
            taskId: Number(row.taskId),
            taskCode: row.taskCode,
            taskName: row.taskName,
            taskStatus: row.taskStatus,
            conclusion: row.conclusion,
            applyStatus: row.applyStatus,
            inspectorName: row.inspectorName,
            recordedAt: formatDateTime(row.recordedAt),
            receivedAt: row.receivedAt === null ? null : formatDateTime(row.receivedAt),
            remark: row.remark,
        },
        task: {
            id: Number(row.taskId),
            code: row.taskCode,
            name: row.taskName,
            status: row.taskStatus,
            projectId: Number(row.projectId),
            projectName: row.projectName,
            areaId: Number(row.areaId),
            areaCode: row.areaCode,
            areaName: row.areaName,
        },
        requestAction: canRequestBefore && requestRule ? {
            action: requestRule.action,
            label: requestRule.label,
            command: requestRule.command,
            screen: requestRule.screen ?? null,
            primary: Boolean(requestRule.primary),
            enabled: row.projectStatus === 'ACTIVE',
            disabledReason: row.projectStatus === 'ACTIVE' ? null : 'Chỉ thao tác khi dự án Đang thực hiện.',
            blockers: [],
        } : null,
        point: {
            id: Number(row.pointId),
            name: row.pointName,
            timing: row.timing,
            latestConclusion: latest.conclusion,
            waitingRequest: waitingRequest ? {
                id: Number(waitingRequest.id),
                status: waitingRequest.status,
                queuedAt: formatDateTime(waitingRequest.queuedAt),
                note: waitingRequest.note,
            } : null,
        },
        criteria: criteria.map((criterion) => ({
            criterionId: Number(criterion.criterionId),
            content: criterion.content,
            result: criterion.result,
            defectDescription: criterion.defectDescription,
        })),
        photos: photos.map((photo) => ({
            url: `/photos/${photo.fileKey.split('/').map((segment) => encodeURIComponent(segment)).join('/')}`,
            fileKey: photo.fileKey,
            criterionId: photo.criterionId === null ? null : Number(photo.criterionId),
            takenAt: formatDateTime(photo.takenAt),
        })),
        previousInspectionId: row.previousInspectionId === null ? null : Number(row.previousInspectionId),
        linkedIssues: linkedIssues.map((issue) => ({ id: Number(issue.id), content: issue.content, status: issue.status })),
    };
};
function formatDateTime(value) {
    return value instanceof Date ? value.toISOString() : value;
}
