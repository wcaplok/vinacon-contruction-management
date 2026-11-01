import { sql } from 'kysely';
import { ApiError } from '../db/errors';
import { db } from '../db/kysely';
import { createInspectionPdf } from '../services/pdf';
import { PHOTO } from './PHOTO';
export const EXPORT_INSPECTION_PDF = async (ctx, params) => {
    const row = await db.selectFrom('inspection as inspection')
        .innerJoin('task as task', 'task.id', 'inspection.task_id')
        .innerJoin('project as project', 'project.id', 'task.project_id')
        .innerJoin('area as area', 'area.id', 'task.area_id')
        .innerJoin('project_section as section', 'section.id', 'area.section_id')
        .innerJoin('work_type as workType', 'workType.id', 'task.work_type_id')
        .innerJoin('inspection_point as point', 'point.id', 'inspection.inspection_point_id')
        .innerJoin('account as inspector', 'inspector.id', 'inspection.inspector_id')
        .leftJoin('crew as crew', 'crew.id', 'inspection.crew_id')
        .select([
        'inspection.id as inspectionId', 'inspection.conclusion as conclusion', 'inspection.apply_status as applyStatus',
        'inspection.recorded_at as recordedAt', 'inspection.received_at as receivedAt', 'inspection.remark as remark',
        'project.code as projectCode', 'project.name as projectName',
        'task.code as taskCode', 'task.name as taskName',
        'area.code as areaCode', 'area.name as areaName',
        'section.code as sectionCode', 'section.name as sectionName',
        'workType.code as workTypeCode', 'workType.name as workTypeName',
        'crew.code as crewCode', 'crew.name as crewName',
        'point.name as pointName', 'point.timing as timing',
        'inspector.full_name as inspectorName',
        sql `(
        SELECT COUNT(*)::int FROM inspection AS earlier
        WHERE earlier.task_id = inspection.task_id
          AND earlier.inspection_point_id = inspection.inspection_point_id
          AND earlier.apply_status <> 'NOT_APPLIED'
          AND (earlier.recorded_at, earlier.id) <= (inspection.recorded_at, inspection.id)
      )`.as('attemptNo'),
    ])
        .where('inspection.id', '=', String(params.inspectionId))
        .executeTakeFirst();
    if (!row)
        throw new ApiError('NOT_FOUND', 'Không tìm thấy lần kiểm');
    const [criteriaRows, photoRows] = await Promise.all([
        db.selectFrom('criterion_result as result')
            .innerJoin('inspection_criterion as criterion', 'criterion.id', 'result.criterion_id')
            .select([
            'criterion.content as content', 'result.result as result', 'result.defect_description as defectDescription',
        ])
            .where('result.inspection_id', '=', String(params.inspectionId))
            .orderBy('criterion.sort_order', 'asc')
            .execute(),
        db.selectFrom('inspection_photo as photo')
            .leftJoin('criterion_result as result', 'result.id', 'photo.criterion_result_id')
            .leftJoin('inspection_criterion as criterion', 'criterion.id', 'result.criterion_id')
            .select([
            'photo.file_key as fileKey', 'photo.taken_at as takenAt', 'criterion.content as criterionContent',
        ])
            .where('photo.inspection_id', '=', String(params.inspectionId))
            .orderBy('photo.taken_at', 'asc')
            .orderBy('photo.id', 'asc')
            .execute(),
    ]);
    const photos = await Promise.all(photoRows.map(async (photo) => {
        const file = await PHOTO(ctx, { fileKey: photo.fileKey });
        if (!isPhotoContent(file))
            throw new ApiError('NOT_FOUND', 'Không tìm thấy tệp ảnh kiểm');
        return {
            bytes: file.bytes,
            mimeType: file.mimeType,
            caption: photo.criterionContent ?? 'Ảnh kiểm',
            takenAt: toDate(photo.takenAt),
        };
    }));
    const input = {
        projectCode: row.projectCode,
        projectName: row.projectName,
        taskCode: row.taskCode,
        taskName: row.taskName,
        areaLabel: `${row.areaCode} · ${row.areaName}`,
        sectionLabel: `${row.sectionCode} · ${row.sectionName}`,
        workTypeLabel: `${row.workTypeCode} · ${row.workTypeName}`,
        crewLabel: row.crewCode && row.crewName ? `${row.crewCode} · ${row.crewName}` : 'Chưa gán Tổ',
        inspectionId: Number(row.inspectionId),
        pointName: row.pointName,
        timing: row.timing,
        attemptNo: Number(row.attemptNo),
        conclusion: row.conclusion,
        applyStatus: row.applyStatus,
        inspectorName: row.inspectorName,
        recordedAt: toDate(row.recordedAt),
        receivedAt: row.receivedAt === null ? null : toDate(row.receivedAt),
        remark: row.remark,
        criteria: criteriaRows.map((criterion) => ({
            content: criterion.content,
            result: criterion.result,
            defectDescription: criterion.defectDescription,
        })),
        photos,
        exporterName: ctx.fullName,
        exportedAt: new Date(),
    };
    return createInspectionPdf(input);
};
function isPhotoContent(value) {
    if (typeof value !== 'object' || value === null)
        return false;
    const photo = value;
    return photo.bytes instanceof Uint8Array && typeof photo.mimeType === 'string';
}
function toDate(value) {
    return value instanceof Date ? value : new Date(value);
}
