import { sql } from 'kysely';
import type { ApplyStatus, Conclusion, PointTiming, TaskStatus } from '@vinacon/shared';
import { ApiError } from '../db/errors';
import { db } from '../db/kysely';
import { createInspectionPdf, type InspectionPdfInput } from '../services/pdf';
import { PHOTO } from './PHOTO';
import type { QueryHandler } from './types';

export const EXPORT_INSPECTION_PDF: QueryHandler<'EXPORT_INSPECTION_PDF'> = async (ctx, params) => {
  const row = await db.selectFrom('inspection as inspection')
    .innerJoin('inspection_request as request', 'request.id', 'inspection.request_id')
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
      'inspection.previous_inspection_id as previousInspectionId',
      'request.is_supplementary as isSupplementary',
      'task.status as taskStatus',
      'project.code as projectCode', 'project.name as projectName', 'project.location as projectLocation',
      'task.code as taskCode', 'task.name as taskName',
      'area.code as areaCode', 'area.name as areaName',
      'section.code as sectionCode', 'section.name as sectionName',
      'workType.code as workTypeCode', 'workType.name as workTypeName',
      'crew.code as crewCode', 'crew.name as crewName',
      'point.name as pointName', 'point.timing as timing',
      'inspector.full_name as inspectorName',
      // Bản ghi HELD đã được áp dụng khi có dòng lịch sử trạng thái trỏ tới nó; sau Tiếp tục thì
      // không còn là "chờ áp dụng" dù giá trị lưu trong CSDL vẫn là HELD (issue 64 mục 2).
      sql<boolean>`EXISTS (
        SELECT 1 FROM task_status_history history
        WHERE history.inspection_id = inspection.id
      )`.as('wasApplied'),
      sql<number>`(
        SELECT COUNT(*)::int FROM inspection AS earlier
        WHERE earlier.task_id = inspection.task_id
          AND earlier.inspection_point_id = inspection.inspection_point_id
          AND earlier.apply_status <> 'NOT_APPLIED'
          AND (earlier.recorded_at, earlier.id) <= (inspection.recorded_at, inspection.id)
      )`.as('attemptNo'),
    ])
    .where('inspection.id', '=', String(params.inspectionId))
    .executeTakeFirst();
  if (!row) throw new ApiError('NOT_FOUND', 'Không tìm thấy lần kiểm');

  const [criteriaRows, photoRows] = await Promise.all([
    db.selectFrom('criterion_result as result')
      .innerJoin('inspection_criterion as criterion', 'criterion.id', 'result.criterion_id')
      .select([
        'criterion.id as criterionId',
        'criterion.content as content',
        'criterion.method_tolerance as methodTolerance',
        'result.result as result',
        'result.defect_description as defectDescription',
      ])
      .where('result.inspection_id', '=', String(params.inspectionId))
      .orderBy('criterion.sort_order', 'asc')
      .execute(),
    db.selectFrom('inspection_photo as photo')
      .leftJoin('criterion_result as result', 'result.id', 'photo.criterion_result_id')
      .leftJoin('inspection_criterion as criterion', 'criterion.id', 'result.criterion_id')
      .select([
        'photo.file_key as fileKey',
        'photo.taken_at as takenAt',
        'photo.mime_type as mimeType',
        'result.criterion_id as criterionId',
        'criterion.content as criterionContent',
      ])
      .where('photo.inspection_id', '=', String(params.inspectionId))
      .orderBy('photo.taken_at', 'asc')
      .orderBy('photo.id', 'asc')
      .execute(),
  ]);

  // Một tệp ảnh mất trên đĩa (đổi máy chủ, khôi phục sao lưu thiếu thư mục storage) không được làm
  // hỏng cả phiếu: bản ghi inspection_photo vẫn còn nên phiếu vẫn phải xuất, chỗ ảnh mất ghi chú
  // "xem bản gốc trong hồ sơ điện tử" thay vì ném lỗi cho toàn bộ yêu cầu.
  const photos = await Promise.all(photoRows.map(async (photo) => {
    const file = await readPhotoBytes(ctx, photo.fileKey);
    return {
      bytes: file?.bytes ?? null,
      mimeType: file?.mimeType ?? photo.mimeType,
      caption: photo.criterionContent ?? 'Ảnh kiểm chung',
      takenAt: toDate(photo.takenAt),
      criterionId: photo.criterionId === null ? null : Number(photo.criterionId),
    };
  }));

  const applyStatus = effectiveApplyStatus(row.applyStatus, row.wasApplied);
  const input: InspectionPdfInput = {
    projectCode: row.projectCode,
    projectName: row.projectName,
    projectLocation: row.projectLocation,
    taskCode: row.taskCode,
    taskName: row.taskName,
    areaLabel: `${row.areaCode} · ${row.areaName}`,
    sectionLabel: `${row.sectionCode} · ${row.sectionName}`,
    workTypeLabel: `${row.workTypeCode} · ${row.workTypeName}`,
    crewLabel: row.crewCode && row.crewName ? `${row.crewCode} · ${row.crewName}` : 'Chưa có',
    inspectionId: Number(row.inspectionId),
    pointName: row.pointName,
    timing: row.timing as PointTiming,
    isSupplementary: row.isSupplementary,
    previousInspectionId: row.previousInspectionId === null ? null : Number(row.previousInspectionId),
    attemptNo: Number(row.attemptNo),
    conclusion: row.conclusion as Conclusion,
    applyStatus,
    taskStatus: row.taskStatus as TaskStatus,
    inspectorName: row.inspectorName,
    recordedAt: toDate(row.recordedAt),
    receivedAt: row.receivedAt === null ? null : toDate(row.receivedAt),
    remark: row.remark,
    criteria: criteriaRows.map((criterion) => ({
      criterionId: Number(criterion.criterionId),
      content: criterion.content,
      methodTolerance: criterion.methodTolerance,
      result: criterion.result as Conclusion,
      defectDescription: criterion.defectDescription,
    })),
    photos,
    exporterName: ctx.fullName,
    exportedAt: new Date(),
  };
  return createInspectionPdf(input);
};

/**
 * HELD chỉ còn là "chờ áp dụng" khi bản ghi chưa từng được áp dụng. Sau khi Tiếp tục, dòng lịch sử
 * trạng thái đã trỏ tới bản ghi nên giá trị HELD còn lại trong CSDL không còn ý nghĩa chờ.
 */
function effectiveApplyStatus(value: string, wasApplied: boolean): ApplyStatus {
  if (value === 'HELD' && wasApplied) return 'APPLIED';
  return value as ApplyStatus;
}

async function readPhotoBytes(
  ctx: Parameters<QueryHandler<'EXPORT_INSPECTION_PDF'>>[0],
  fileKey: string,
): Promise<{ bytes: Uint8Array; mimeType: string } | null> {
  try {
    const file = await PHOTO(ctx, { fileKey });
    if (typeof file !== 'object' || file === null) return null;
    const photo = file as { bytes?: unknown; mimeType?: unknown };
    if (!(photo.bytes instanceof Uint8Array) || typeof photo.mimeType !== 'string') return null;
    return { bytes: photo.bytes, mimeType: photo.mimeType };
  } catch {
    return null;
  }
}

function toDate(value: Date | string): Date {
  return value instanceof Date ? value : new Date(value);
}
