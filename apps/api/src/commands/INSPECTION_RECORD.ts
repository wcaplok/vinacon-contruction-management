import { createHash } from 'node:crypto';
import { realpath, readFile } from 'node:fs/promises';
import { isAbsolute, resolve, sep } from 'node:path';
import { CONCLUSION_LABEL } from '@vinacon/shared';
import { sql } from 'kysely';
import { requireContext } from '../authz/authorize';
import type { RequestCtx } from '../authz/context';
import { ApiError } from '../db/errors';
import { db } from '../db/kysely';
import { setAction, withAction, type Trx } from '../db/withAction';
import { config } from '../config';
import { isCloudinaryPhotoKey, readCloudinaryManifest, readCloudinaryPhoto } from '../services/cloudinary-photos';
import { countTrailingInspectionFails } from '../services/inspection-fails';
import { notify } from '../services/notify';
import type { CommandHandler } from './types';

type InspectionInput = Parameters<CommandHandler<'INSPECTION_RECORD'>>[1];
type ApplyStatus = 'APPLIED' | 'HELD' | 'NOT_APPLIED';

export const INSPECTION_RECORD: CommandHandler<'INSPECTION_RECORD'> = async (rawCtx, input) => {
  const ctx = requireContext(rawCtx);
  const duplicate = await findDuplicate(db, input.clientUuid);
  if (duplicate !== null) return { ok: true, id: duplicate, duplicate: true };

  try {
    return await withAction({ accountId: ctx.accountId, actingRole: ctx.actingRole ?? 'QC' }, 'INSPECTION_RECORD', async (trx) => {
      const request = await trx.selectFrom('inspection_request as request')
        .innerJoin('task as task', 'task.id', 'request.task_id')
        .innerJoin('project as project', 'project.id', 'task.project_id')
        .innerJoin('inspection_point as point', 'point.id', 'request.inspection_point_id')
        .select([
          'request.id as requestId', 'request.status as requestStatus', 'request.request_type as requestType',
          'request.is_supplementary as isSupplementary', 'request.note as requestNote',
          'task.id as taskId', 'task.status as taskStatus', 'task.project_id as projectId',
          'task.catalog_version_id as versionId', 'project.status as projectStatus',
          'point.id as pointId', 'point.name as pointName', 'point.timing as timing',
        ])
        .where('request.id', '=', String(input.requestId))
        .forUpdate()
        .executeTakeFirst();
      if (!request) throw new ApiError('NOT_FOUND', 'Không tìm thấy yêu cầu kiểm');

      const task = await trx.selectFrom('task')
        .select(['id', 'status'])
        .where('id', '=', request.taskId)
        .forUpdate()
        .executeTakeFirstOrThrow();

      const criteria = await trx.selectFrom('inspection_criterion')
        .select('id')
        .where('point_id', '=', request.pointId)
        .orderBy('sort_order')
        .orderBy('id')
        .execute();
      validateCriteria(input, criteria.map((row) => String(row.id)));
      const expectedConclusion = input.criteria.some((item) => item.result === 'FAIL') ? 'FAIL' : 'PASS';
      if (expectedConclusion !== input.conclusion) {
        throw new ApiError('VALIDATION', 'Kết luận phải khớp kết quả các tiêu chí', { fields: { conclusion: 'Kết luận phải khớp kết quả các tiêu chí' } });
      }
      if (input.conclusion === 'FAIL' && input.photos.length === 0) {
        throw new ApiError('RULE', 'Lần kiểm Không đạt phải có ít nhất một ảnh', { rule: 'RL-11' });
      }
      validatePhotoReferences(input);
      const photoDetails = await Promise.all(input.photos.map((photo) => readPhotoMetadata(
        photo.fileKey, photo.clientUuid, input.requestId, ctx.accountId, photo.takenAt,
      )));

      const assignment = await trx.selectFrom('crew_assignment')
        .select('crew_id as crewId')
        .where('task_id', '=', request.taskId)
        .where('revoked_at', 'is', null)
        .orderBy('assigned_at', 'desc')
        .orderBy('id', 'desc')
        .executeTakeFirst()
        ?? await trx.selectFrom('crew_assignment')
          .select('crew_id as crewId')
          .where('task_id', '=', request.taskId)
          .orderBy('assigned_at', 'desc')
          .orderBy('id', 'desc')
          .executeTakeFirst();
      if (!assignment) throw new ApiError('RULE', 'Công việc chưa có Tổ thực hiện để kiểm');

      const currentQc = !ctx.lockedSync && request.projectStatus === 'ACTIVE'
        && await hasCurrentQcRole(trx, ctx.accountId, Number(request.projectId));
      const application = await chooseApplyStatus(trx, input, request, task.status, currentQc, ctx.lockedSync === true);
      const inspection = await trx.insertInto('inspection').values({
        request_id: request.requestId,
        task_id: request.taskId,
        inspection_point_id: request.pointId,
        crew_id: assignment.crewId,
        inspector_id: String(ctx.accountId),
        recorded_at: input.deviceTime,
        conclusion: input.conclusion,
        remark: input.remark?.trim() || null,
        apply_status: application.status,
        client_uuid: input.clientUuid,
      }).returning('id').executeTakeFirstOrThrow();
      const inspectionId = Number(inspection.id);

      const resultRows = await trx.insertInto('criterion_result').values(input.criteria.map((item) => ({
        inspection_id: inspection.id,
        criterion_id: String(item.criterionId),
        result: item.result,
        defect_description: item.result === 'FAIL' ? item.defectDescription!.trim() : null,
      }))).returning(['id', 'criterion_id']).execute();
      const resultIdByCriterion = new Map(resultRows.map((row) => [String(row.criterion_id), row.id]));

      for (const [index, photo] of input.photos.entries()) {
        const metadata = photoDetails[index];
        if (!metadata) throw new ApiError('VALIDATION', 'Không đọc được ảnh kiểm');
        const resultId = photo.criterionId === undefined ? null : resultIdByCriterion.get(String(photo.criterionId)) ?? null;
        await trx.insertInto('inspection_photo').values({
          inspection_id: inspection.id,
          criterion_result_id: resultId,
          file_key: photo.fileKey,
          file_sha256: metadata.sha256,
          size_bytes: metadata.sizeBytes,
          mime_type: metadata.mimeType,
          taken_at: photo.takenAt,
          taken_by: String(ctx.accountId),
          client_uuid: photo.clientUuid,
        }).execute();
      }

      let taskStatus = task.status;
      if (application.status === 'NOT_APPLIED') {
        await notify(trx, 'SYNC_NOT_APPLIED', {
          taskId: Number(request.taskId),
          actorAccountId: ctx.accountId,
          kindLabel: 'Kết quả kiểm',
          deviceTime: input.deviceTime,
          reason: application.reason,
        });
        return { ok: true, id: inspectionId, applied: 'NOT_APPLIED', notAppliedReason: application.reason };
      }

      if (application.status === 'APPLIED') {
        if (input.conclusion === 'FAIL') {
          const count = await countConsecutiveFails(trx, Number(request.taskId), String(request.pointId), inspectionId, new Date(input.deviceTime));
          const threshold = await trx.selectFrom('project_threshold')
            .select('consecutive_fail_limit as consecutiveFailLimit')
            .where('project_id', '=', request.projectId)
            .executeTakeFirstOrThrow();
          if (count >= Number(threshold.consecutiveFailLimit)) {
            await notify(trx, 'CONSECUTIVE_FAIL', { taskId: Number(request.taskId), pointName: request.pointName, count });
          }
        }

        if (request.timing === 'AFTER' && input.conclusion === 'FAIL'
          && (task.status === 'CONSTRUCTION_DONE' || (request.isSupplementary && ['PASSED', 'CREW_REPORTED'].includes(task.status)))) {
          await setAction(trx, 'INSPECT_FAIL', null, inspectionId);
          await trx.updateTable('task').set({ status: 'REWORK_REQUIRED' }).where('id', '=', request.taskId).execute();
          taskStatus = 'REWORK_REQUIRED';
        } else if (request.timing === 'AFTER' && input.conclusion === 'PASS' && task.status === 'CONSTRUCTION_DONE') {
          const blockers = await sql<{ count: number }>`SELECT count(*)::int AS count FROM pass_blockers(${request.taskId}::bigint)`.execute(trx);
          if (Number(blockers.rows[0]?.count ?? 0) === 0) {
            await setAction(trx, 'INSPECT_PASS', null, inspectionId);
            await trx.updateTable('task').set({ status: 'PASSED' }).where('id', '=', request.taskId).execute();
            taskStatus = 'PASSED';
            await notify(trx, 'TASK_PASSED', { taskId: Number(request.taskId) });
          }
        }
      }

      await notify(trx, 'INSPECTION_RECORDED', {
        taskId: Number(request.taskId),
        inspectionId,
        pointName: request.pointName,
        conclusionLabel: CONCLUSION_LABEL[input.conclusion],
      });
      return { ok: true, id: inspectionId, status: taskStatus, applied: application.status };
    }, { deviceTime: input.deviceTime, clientUuid: input.clientUuid });
  } catch (error) {
    if (error instanceof ApiError && error.code === 'CONFLICT' && error.rule === 'uq_insp_client') {
      const racedDuplicate = await findDuplicate(db, input.clientUuid);
      if (racedDuplicate !== null) return { ok: true, id: racedDuplicate, duplicate: true };
    }
    throw error;
  }
};

async function chooseApplyStatus(
  trx: Trx,
  input: InspectionInput,
  request: { requestStatus: string; requestType: string; isSupplementary: boolean; requestNote: string | null; taskId: string },
  taskStatus: string,
  currentQc: boolean,
  lockedSync: boolean,
): Promise<{ status: ApplyStatus; reason?: string }> {
  if (lockedSync) {
    return { status: 'NOT_APPLIED', reason: 'Tài khoản đã khóa; dữ liệu ghi trước lúc khóa được lưu nhưng không áp dụng' };
  }
  if (!currentQc) return { status: 'NOT_APPLIED', reason: 'Bạn không còn quyền QC hiệu lực trên Công việc này' };
  if (request.requestStatus === 'INSPECTED') {
    const previous = await trx.selectFrom('inspection')
      .select('recorded_at as recordedAt')
      .where('request_id', '=', String(input.requestId))
      .where('apply_status', '!=', 'NOT_APPLIED')
      .orderBy('recorded_at', 'asc')
      .orderBy('id', 'asc')
      .executeTakeFirst();
    const when = previous ? formatLocalTime(previous.recordedAt) : 'không rõ thời điểm';
    return { status: 'NOT_APPLIED', reason: `Mốc này đã có kết quả do QC khác ghi lúc ${when}; lần kiểm của bạn được lưu nhưng không áp dụng` };
  }
  if (request.requestStatus === 'WITHDRAWN') {
    const reason = taskStatus === 'CANCELLED' ? 'Công việc đã bị hủy'
      : taskStatus === 'UNASSIGNED' ? 'Công việc đã được thu hồi khỏi Tổ'
        : request.requestNote ?? 'Yêu cầu kiểm đã được rút lại';
    return { status: 'NOT_APPLIED', reason };
  }
  if (request.requestStatus === 'ON_HOLD' && taskStatus === 'SUSPENDED') return { status: 'HELD' };
  if (request.requestStatus === 'WAITING' && validTaskStatus(request.requestType, request.isSupplementary, taskStatus)) {
    return { status: 'APPLIED' };
  }
  return { status: 'NOT_APPLIED', reason: `Công việc đã chuyển sang ${taskStatus}` };
}

function validTaskStatus(requestType: string, isSupplementary: boolean, status: string): boolean {
  if (requestType === 'BEFORE') return status === 'ACCEPTED';
  if (isSupplementary) return status === 'CONSTRUCTION_DONE' || status === 'PASSED' || status === 'CREW_REPORTED';
  return status === 'CONSTRUCTION_DONE';
}

function validateCriteria(input: InspectionInput, expectedIds: string[]): void {
  const submittedIds = input.criteria.map((item) => String(item.criterionId));
  if (submittedIds.length !== expectedIds.length || new Set(submittedIds).size !== submittedIds.length
    || expectedIds.some((id) => !submittedIds.includes(id))) {
    throw new ApiError('RULE', 'Phải chấm đủ các tiêu chí của mốc kiểm', { rule: 'FR-38' });
  }
  for (const row of input.criteria) {
    if (row.result === 'FAIL' && !row.defectDescription?.trim()) {
      throw new ApiError('VALIDATION', 'Tiêu chí Không đạt phải có mô tả lỗi', { fields: { criteria: 'Tiêu chí Không đạt phải có mô tả lỗi' } });
    }
  }
}

function validatePhotoReferences(input: InspectionInput): void {
  const criterionIds = new Set(input.criteria.map((row) => row.criterionId));
  const photoIds = input.photos.map((row) => row.clientUuid);
  if (new Set(photoIds).size !== photoIds.length) throw new ApiError('VALIDATION', 'Ảnh bị lặp trong kết quả kiểm');
  if (input.photos.some((photo) => photo.criterionId !== undefined && !criterionIds.has(photo.criterionId))) {
    throw new ApiError('VALIDATION', 'Ảnh được gắn với tiêu chí không thuộc mốc kiểm');
  }
}

async function readPhotoMetadata(
  fileKey: string,
  clientUuid: string,
  requestId: number,
  accountId: number,
  takenAt: string,
): Promise<{ sha256: string; sizeBytes: number; mimeType: string }> {
  if (!fileKey.startsWith('inspections/') || fileKey.includes('..') || isAbsolute(fileKey)) {
    throw new ApiError('VALIDATION', 'Ảnh kiểm chưa được tải lên hợp lệ');
  }
  try {
    const { bytes, manifest } = await readUploadedPhoto(fileKey);
    const mimeType = detectMime(bytes);
    if (bytes.byteLength === 0 || bytes.byteLength > 1_000_000 || mimeType === null) {
      throw new ApiError('VALIDATION', 'Ảnh kiểm phải là JPEG, PNG hoặc WebP không quá 1 MB');
    }
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    if (manifest.clientUuid !== clientUuid || manifest.requestId !== requestId || manifest.accountId !== accountId
      || manifest.deviceTime !== takenAt || manifest.sha256 !== sha256
      || manifest.sizeBytes !== bytes.byteLength || manifest.mimeType !== mimeType) {
      throw new ApiError('FORBIDDEN', 'Ảnh kiểm không thuộc người ghi hoặc yêu cầu này');
    }
    return { sha256, sizeBytes: bytes.byteLength, mimeType };
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError('VALIDATION', 'Không tìm thấy ảnh đã tải lên');
  }
}

async function readUploadedPhoto(fileKey: string) {
  if (isCloudinaryPhotoKey(fileKey)) {
    const [bytes, manifest] = await Promise.all([
      readCloudinaryPhoto(fileKey), readCloudinaryManifest(fileKey),
    ]);
    if (!bytes || !manifest) throw new ApiError('VALIDATION', 'Không tìm thấy ảnh đã tải lên');
    return { bytes, manifest };
  }

  const root = await realpath(resolve(config.STORAGE_DIR));
  const path = await realpath(resolve(root, fileKey));
  if (!path.startsWith(`${root}${sep}`)) throw new ApiError('VALIDATION', 'Ảnh kiểm chưa được tải lên hợp lệ');
  const bytes = await readFile(path);
  const manifest = JSON.parse(await readFile(`${path}.json`, 'utf8')) as {
    clientUuid?: string; requestId?: number; accountId?: number; deviceTime?: string;
    sha256?: string; sizeBytes?: number; mimeType?: string;
  };
  return { bytes, manifest };
}

function detectMime(bytes: Buffer): string | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (bytes.length >= 12 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

async function hasCurrentQcRole(trx: Trx, accountId: number, projectId: number): Promise<boolean> {
  const row = await trx.selectFrom('project_member as member')
    .innerJoin('account as account', 'account.id', 'member.account_id')
    .select('member.id')
    .where('member.project_id', '=', String(projectId))
    .where('member.account_id', '=', String(accountId))
    .where('member.role', '=', 'QC')
    .where('member.valid_to', 'is', null)
    .where('account.status', '=', 'ACTIVE')
    .executeTakeFirst();
  return Boolean(row);
}

async function findDuplicate(executor: Pick<Trx, 'selectFrom'>, clientUuid: string): Promise<number | null> {
  const row = await executor.selectFrom('inspection').select('id').where('client_uuid', '=', clientUuid).executeTakeFirst();
  return row ? Number(row.id) : null;
}

async function countConsecutiveFails(trx: Trx, taskId: number, pointId: string, inspectionId: number, recordedAt: Date): Promise<number> {
  const rows = await trx.selectFrom('inspection')
    .select(['id', 'conclusion'])
    .where('task_id', '=', String(taskId))
    .where('inspection_point_id', '=', pointId)
    .where('apply_status', '!=', 'NOT_APPLIED')
    .where((eb) => eb.or([
      eb('recorded_at', '<', recordedAt),
      eb.and([eb('recorded_at', '=', recordedAt), eb('id', '<=', String(inspectionId))]),
    ]))
    .orderBy('recorded_at')
    .orderBy('id')
    .execute();
    return countTrailingInspectionFails(rows.map((row) => row.conclusion));
}

function formatLocalTime(value: Date | string): string {
  const date = value instanceof Date ? value : new Date(value);
  return new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric', hourCycle: 'h23' }).format(date);
}
