import type { TaskDetailDto } from '@vinacon/shared';
import { randomUUID } from 'node:crypto';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../app';
import { config } from '../config';
import { db } from '../db/kysely';
import { withAction } from '../db/withAction';
import { cmd, login, q, useTestDatabase, type Session } from './helpers';

useTestDatabase();

interface Created {
  ok: true;
  id: number;
}

interface Setup {
  projectId: number;
  areaId: number;
  crewId: number;
  manager: Session;
  coordinator: Session;
  qc: Session;
  qcMobile: Session;
  leader: Session;
  workTypeId: number;
  versionId: number;
  beforePointId: number;
  afterPointId: number;
}

let setup: Setup;
const app = createApp();
const pngBytes = Uint8Array.from(Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aN7sAAAAASUVORK5CYII=',
  'base64',
));

describe('TC-38: Thực hiện kiểm (FR-38)', () => {
  beforeAll(async () => {
    setup = await prepare(Date.now().toString().slice(-7));
  });

  it('tải đủ thông tin mốc và tiêu chí theo phiên bản danh mục của Công việc', async () => {
    const taskId = await createAcceptedTask('TC-38 Đọc mốc kiểm');
    const requestId = await createRequest(taskId, setup.beforePointId, 'BEFORE');

    const result = await q<Record<string, unknown>>(setup.qcMobile, 'INSPECTION_REQUEST', { requestId });

    expect(result.response.status).toBe(200);
    expect(result.body).toMatchObject({
      request: { id: requestId, taskId, requestType: 'BEFORE' },
      task: { id: taskId, status: 'ACCEPTED' },
      point: { id: setup.beforePointId, timing: 'BEFORE' },
    });
    expect(Array.isArray(result.body.criteria)).toBe(true);
    expect((result.body.criteria as unknown[]).length).toBeGreaterThan(0);
    expect(result.body.previousInspection).toBeNull();
  });

  it('ghi Đạt cho mốc trước thi công, giữ trạng thái Đã tiếp nhận và chống gửi trùng', async () => {
    const taskId = await createAcceptedTask('TC-38 Đạt mốc trước');
    const requestId = await createRequest(taskId, setup.beforePointId);
    const input = await recordInput(requestId, setup.beforePointId, 'PASS', '38000000-0000-4000-8000-000000000001');

    const recorded = await cmd<Record<string, unknown>>(setup.qcMobile, 'INSPECTION_RECORD', input);
    expect(recorded.response.status).toBe(200);
    expect(recorded.body).toMatchObject({ ok: true, applied: 'APPLIED' });
    expect((await db.selectFrom('task').select('status').where('id', '=', String(taskId)).executeTakeFirstOrThrow()).status)
      .toBe('ACCEPTED');
    expect((await db.selectFrom('inspection_request').select('status').where('id', '=', String(requestId)).executeTakeFirstOrThrow()).status)
      .toBe('INSPECTED');

    const duplicate = await cmd<Record<string, unknown>>(setup.qcMobile, 'INSPECTION_RECORD', input);
    expect(duplicate.body).toMatchObject({ ok: true, duplicate: true });
  });

  it('nạp ảnh theo yêu cầu, chống trùng theo clientUuid và từ chối tệp sai hoặc vai trò khác', async () => {
    const taskId = await createAcceptedTask('TC-38 Tải ảnh kiểm');
    const requestId = await createRequest(taskId, setup.beforePointId);
    const photoUuid = randomUUID();
    const takenAt = new Date().toISOString();
    const uploaded = await uploadPhoto(setup.qcMobile, requestId, photoUuid, takenAt);
    expect(uploaded.response.status).toBe(200);
    expect(uploaded.body.data).toMatchObject({ fileKey: expect.any(String), sha256: expect.any(String), mimeType: 'image/png' });
    expect(uploaded.body.data?.sizeBytes).toBe(pngBytes.byteLength);
    const duplicate = await uploadPhoto(setup.qcMobile, requestId, photoUuid, takenAt);
    expect(duplicate.body.duplicate).toBe(true);
    expect(duplicate.body.data?.fileKey).toBe(uploaded.body.data?.fileKey);

    const wrongRole = await uploadPhoto(setup.leader, requestId, '38000000-0000-4000-8000-000000000009', takenAt);
    expect(wrongRole.response.status).toBe(403);
    const invalidImage = await uploadPhoto(setup.qcMobile, requestId, '38000000-0000-4000-8000-000000000010', takenAt, Uint8Array.from([1, 2, 3]));
    expect(invalidImage.response.status).toBe(400);
    const oversized = await uploadPhoto(setup.qcMobile, requestId, '38000000-0000-4000-8000-000000000011', takenAt, new Uint8Array(1_000_001));
    expect(oversized.response.status).toBe(400);
  });

  it('ghi Không đạt có ảnh, rồi hiển thị lần trước và ghi chú khắc phục khi kiểm lại', async () => {
    const taskId = await createDoneTask('TC-38 Kiểm lại sau khắc phục');
    const requestId = await createRequest(taskId, setup.afterPointId, 'AFTER');
    const photoUuid = randomUUID();
    const photoTakenAt = new Date().toISOString();
    const uploaded = await uploadPhoto(setup.qcMobile, requestId, photoUuid, photoTakenAt);
    expect(uploaded.response.status).toBe(200);
    expect(uploaded.body.fileKey).toBeTruthy();

    const criteria = await criteriaFor(setup.afterPointId);
    const failedInput = {
      requestId,
      conclusion: 'FAIL',
      remark: 'Cần bổ sung con kê',
      criteria: criteria.map((criterion, index) => ({
        criterionId: criterion.criterionId,
        result: index === 0 ? 'FAIL' : 'PASS',
        ...(index === 0 ? { defectDescription: 'Thiếu con kê góc A1' } : {}),
      })),
      photos: [{ fileKey: uploaded.body.fileKey!, criterionId: criteria[0]!.criterionId, takenAt: photoTakenAt, clientUuid: photoUuid }],
      clientUuid: '38000000-0000-4000-8000-000000000003',
      deviceTime: new Date().toISOString(),
    };
    const failed = await cmd<Record<string, unknown>>(setup.qcMobile, 'INSPECTION_RECORD', failedInput);
    expect(failed.response.status).toBe(200);
    expect(failed.body).toMatchObject({ applied: 'APPLIED', status: 'REWORK_REQUIRED' });
    expect((await db.selectFrom('task').select('status').where('id', '=', String(taskId)).executeTakeFirstOrThrow()).status)
      .toBe('REWORK_REQUIRED');

    await withAction({ accountId: setup.leader.accountId, actingRole: 'CREW_LEADER' }, 'REPORT_FIXED', async (trx) => {
      await trx.updateTable('task').set({ status: 'CONSTRUCTION_DONE' }).where('id', '=', String(taskId)).execute();
    }, { reason: 'Đã bổ sung con kê tại góc A1' });
    const reinspectionId = await createRequest(taskId, setup.afterPointId, 'REINSPECT');
    const detail = await q<Record<string, unknown>>(setup.qcMobile, 'INSPECTION_REQUEST', { requestId: reinspectionId });
    expect(detail.response.status).toBe(200);
    expect(detail.body).toMatchObject({ fixNote: 'Đã bổ sung con kê tại góc A1', previousInspection: { conclusion: 'FAIL' } });
    const previous = detail.body.previousInspection as Record<string, unknown>;
    expect(previous.criteria).toEqual(expect.arrayContaining([
      expect.objectContaining({ result: 'FAIL', defectDescription: 'Thiếu con kê góc A1' }),
    ]));
    expect(previous.photos).toEqual(expect.arrayContaining([
      expect.objectContaining({ criterionId: criteria[0]!.criterionId, fileKey: uploaded.body.fileKey }),
    ]));
    const passInput = await recordInput(reinspectionId, setup.afterPointId, 'PASS', '38000000-0000-4000-8000-000000000005');
    const passed = await cmd<Record<string, unknown>>(setup.qcMobile, 'INSPECTION_RECORD', passInput);
    expect(passed.response.status).toBe(200);
    const appliedReinspection = await db.selectFrom('inspection').select('previous_inspection_id as previousId')
      .where('request_id', '=', String(reinspectionId)).where('apply_status', '=', 'APPLIED').executeTakeFirstOrThrow();
    expect(Number(appliedReinspection.previousId)).toBe(Number(failed.body.id));
    expect((await db.selectFrom('task').select('status').where('id', '=', String(taskId)).executeTakeFirstOrThrow()).status)
      .toBe('PASSED');
  });

  it('ghi và xem được ảnh QC qua API khi tệp chỉ nằm trên Cloudinary', async () => {
    const taskId = await createAcceptedTask('TC-38 Lưu ảnh kiểm trên Cloudinary');
    const requestId = await createRequest(taskId, setup.beforePointId);
    const photoUuid = randomUUID();
    const takenAt = new Date().toISOString();
    const previousConfig = config.CLOUDINARY_URL;
    config.CLOUDINARY_URL = { cloudName: 'vinacon-test', apiKey: 'khoa-kiem-thu', apiSecret: 'mat-khau-kiem-thu' };
    let encodedManifest: string | undefined;
    const cloudinary = vi.fn(async (url: string, options?: RequestInit) => {
      if (url.endsWith('/image/upload')) {
        const form = options?.body as FormData;
        encodedManifest = String(form.get('context')).split('=')[1];
        return Response.json({ public_id: `vinacon-anh-kiem-${photoUuid}`, type: 'authenticated' });
      }
      if (url.endsWith('?context=true')) return Response.json({ context: { custom: { vinacon_photo: encodedManifest } } });
      return new Response(Uint8Array.from(pngBytes));
    });
    vi.stubGlobal('fetch', cloudinary);

    try {
      const uploaded = await uploadPhoto(setup.qcMobile, requestId, photoUuid, takenAt);
      const fileKey = `inspections/cloudinary/${photoUuid}.png`;
      expect(uploaded.response.status).toBe(200);
      expect(uploaded.body.fileKey).toBe(fileKey);

      const input = await recordInput(requestId, setup.beforePointId, 'PASS', randomUUID());
      const recorded = await cmd<Created>(setup.qcMobile, 'INSPECTION_RECORD', {
        ...input, photos: [{ fileKey, clientUuid: photoUuid, takenAt }],
      });
      expect(recorded.response.status).toBe(200);

      const photoUrl = `/api/v1/photos/${fileKey}`;
      const response = await app.request(photoUrl, { headers: {
        Authorization: `Bearer ${setup.qcMobile.token}`, 'X-Channel': 'MOBILE',
      } });
      expect(response.status).toBe(200);
      expect(response.headers.get('Content-Type')).toBe('image/png');
      expect(new Uint8Array(await response.arrayBuffer())).toEqual(pngBytes);

      const authorizedCalls = cloudinary.mock.calls.length;
      const anonymous = await app.request(photoUrl, { headers: { 'X-Channel': 'MOBILE' } });
      expect(anonymous.status).toBe(401);
      expect(cloudinary).toHaveBeenCalledTimes(authorizedCalls);
    } finally {
      vi.unstubAllGlobals();
      config.CLOUDINARY_URL = previousConfig;
    }
  });

  it('từ chối tiêu chí Không đạt thiếu mô tả và kết luận Không đạt thiếu ảnh', async () => {
    const taskId = await createDoneTask('TC-38 Kiểm tra điều kiện Không đạt');
    const requestId = await createRequest(taskId, setup.afterPointId, 'AFTER');
    const criteria = await criteriaFor(setup.afterPointId);
    const missingDescription = await cmd(setup.qcMobile, 'INSPECTION_RECORD', {
      requestId,
      conclusion: 'FAIL',
      criteria: criteria.map((criterion, index) => ({ criterionId: criterion.criterionId, result: index === 0 ? 'FAIL' : 'PASS' })),
      photos: [],
      clientUuid: '38000000-0000-4000-8000-000000000006',
      deviceTime: new Date().toISOString(),
    });
    expect(missingDescription.response.status).toBe(400);

    const missingPhoto = await cmd(setup.qcMobile, 'INSPECTION_RECORD', {
      requestId,
      conclusion: 'FAIL',
      criteria: criteria.map((criterion, index) => ({
        criterionId: criterion.criterionId,
        result: index === 0 ? 'FAIL' : 'PASS',
        ...(index === 0 ? { defectDescription: 'Thiếu con kê' } : {}),
      })),
      photos: [],
      clientUuid: '38000000-0000-4000-8000-000000000007',
      deviceTime: new Date().toISOString(),
    });
    expect(missingPhoto.response.status).toBe(422);
    expect(missingPhoto.body).toMatchObject({ error: { code: 'RULE', rule: 'RL-11' } });
    expect(await db.selectFrom('inspection').select('id').where('request_id', '=', String(requestId)).execute()).toHaveLength(0);
  });

  it('lưu lần kiểm đến sau dưới dạng NOT_APPLIED và không đổi trạng thái Công việc', async () => {
    const taskId = await createDoneTask('TC-38 Gửi kiểm muộn');
    const requestId = await createRequest(taskId, setup.afterPointId, 'AFTER');
    const first = await recordInput(requestId, setup.afterPointId, 'PASS', '38000000-0000-4000-8000-000000000012');
    expect((await cmd(setup.qcMobile, 'INSPECTION_RECORD', first)).body).toMatchObject({ applied: 'APPLIED' });
    const late = { ...first, clientUuid: '38000000-0000-4000-8000-000000000013', deviceTime: new Date().toISOString() };
    const notApplied = await cmd<Record<string, unknown>>(setup.qcMobile, 'INSPECTION_RECORD', late);
    expect(notApplied.response.status).toBe(200);
    expect(notApplied.body.applied).toBe('NOT_APPLIED');
    expect((await db.selectFrom('inspection').select('apply_status').where('request_id', '=', String(requestId)).orderBy('id').execute())
      .map((row) => row.apply_status)).toEqual(['APPLIED', 'NOT_APPLIED']);
    expect((await db.selectFrom('task').select('status').where('id', '=', String(taskId)).executeTakeFirstOrThrow()).status).toBe('PASSED');
  });

  it('giữ lần kiểm HELD khi Công việc Tạm dừng rồi áp dụng khi Tiếp tục', async () => {
    const taskId = await createDoneTask('TC-38 Lần kiểm đang Tạm dừng');
    const requestId = await createRequest(taskId, setup.afterPointId, 'AFTER');
    const suspended = await cmd(setup.coordinator, 'TASK_SUSPEND', { taskId, reason: 'Tạm dừng để kiểm chứng TC-38' });
    expect(suspended.response.status).toBe(200);
    const input = await recordInput(requestId, setup.afterPointId, 'PASS', '38000000-0000-4000-8000-000000000014');
    const held = await cmd<Record<string, unknown>>(setup.qcMobile, 'INSPECTION_RECORD', input);
    expect(held.response.status).toBe(200);
    expect(held.body.applied).toBe('HELD');
    expect((await db.selectFrom('task').select('status').where('id', '=', String(taskId)).executeTakeFirstOrThrow()).status).toBe('SUSPENDED');
    const resumed = await cmd(setup.coordinator, 'TASK_RESUME', { taskId });
    expect(resumed.response.status).toBe(200);
    expect((await db.selectFrom('task').select('status').where('id', '=', String(taskId)).executeTakeFirstOrThrow()).status).toBe('PASSED');
  });
});

async function prepare(suffix: string): Promise<Setup> {
  const projectId = 1;
  const manager = await login('0900000002');
  const coordinator = await login('0900000003');
  const qc = await login('0900000005');
  const qcMobile = await login('0900000005', 'Vinacon2026', 'MOBILE');
  const leader = await login('0900000011', 'Vinacon2026', 'MOBILE');
  const area = await db.selectFrom('area').select('id')
    .where('project_id', '=', String(projectId)).where('code', '=', 'K1').executeTakeFirstOrThrow();

  const workType = await cmd<Created>(qc, 'WORK_TYPE_CREATE', {
    projectId,
    code: `TC38-${suffix}`,
    name: 'Loại công việc kiểm chứng FR-38',
  });
  expect(workType.response.status).toBe(200);
  const draft = await cmd<Created>(qc, 'CATALOG_DRAFT_CREATE', { workTypeId: workType.body.id });
  expect(draft.response.status).toBe(200);
  expect((await cmd(qc, 'CATALOG_DRAFT_SAVE', {
    versionId: draft.body.id,
    changeNote: 'Chuẩn bị tiêu chí có mục đích cho TC-38',
    checklistItems: [
      { group: 'SITE', content: 'Mặt bằng đã bàn giao', isMandatory: true },
      { group: 'MATERIAL', content: 'Vật liệu đúng quy cách', isMandatory: true },
      { group: 'LABOR', content: 'Tổ đã bố trí nhân lực', isMandatory: true },
      { group: 'DOCUMENT', content: 'Có bản vẽ thi công tại chỗ', isMandatory: true },
    ],
    inspectionPoints: [
      { name: 'Kiểm tra trước thi công', timing: 'BEFORE', criteria: [
        { content: 'Mặt bằng đúng thiết kế', methodTolerance: 'Đối chiếu bản vẽ hiệu lực' },
        { content: 'Cốt thép đúng vị trí', methodTolerance: 'Đo tại hiện trường' },
      ] },
      { name: 'Kiểm tra sau thi công', timing: 'AFTER', criteria: [
        { content: 'Đúng kích thước', methodTolerance: 'Đo ba vị trí' },
      ] },
    ],
  })).response.status).toBe(200);
  expect((await cmd(qc, 'CATALOG_SUBMIT', { versionId: draft.body.id })).response.status).toBe(200);
  expect((await cmd(manager, 'CATALOG_ISSUE', { versionId: draft.body.id })).response.status).toBe(200);

  const crew = await db.selectFrom('project_crew as projectCrew')
    .innerJoin('crew', 'crew.id', 'projectCrew.crew_id')
    .innerJoin('crew_member as member', (join) => join.onRef('member.crew_id', '=', 'crew.id')
      .on('member.role', '=', 'LEADER').on('member.valid_to', 'is', null))
    .select('crew.id as id')
    .where('projectCrew.project_id', '=', String(projectId))
    .where('projectCrew.left_on', 'is', null)
    .where('crew.status', '=', 'ACTIVE')
    .where('member.account_id', '=', String(leader.accountId))
    .executeTakeFirstOrThrow();
  const points = await db.selectFrom('inspection_point')
    .select(['id', 'timing'])
    .where('version_id', '=', String(draft.body.id))
    .execute();
  return {
    projectId,
    areaId: Number(area.id),
    crewId: Number(crew.id),
    manager,
    coordinator,
      qc,
    qcMobile,
    leader,
    workTypeId: workType.body.id,
    versionId: draft.body.id,
    beforePointId: Number(points.find((point) => point.timing === 'BEFORE')!.id),
    afterPointId: Number(points.find((point) => point.timing === 'AFTER')!.id),
  };
}

async function createAcceptedTask(name: string): Promise<number> {
  const created = await cmd<Created>(setup.coordinator, 'TASK_CREATE', {
    projectId: setup.projectId,
    areaId: setup.areaId,
    workTypeId: setup.workTypeId,
    name,
    plannedStartDate: '2026-11-02',
    dueDate: '2026-11-06',
    predecessorIds: [],
  });
  expect(created.response.status).toBe(200);
  expect((await cmd(setup.coordinator, 'TASK_ASSIGN', { taskIds: [created.body.id], crewId: setup.crewId })).response.status).toBe(200);
  expect((await cmd(setup.leader, 'TASK_ACCEPT', { taskId: created.body.id })).response.status).toBe(200);
  return created.body.id;
}

async function createRequest(taskId: number, pointId: number, requestType: 'BEFORE' | 'AFTER' | 'REINSPECT' = 'BEFORE'): Promise<number> {
  return withAction({ accountId: setup.leader.accountId, actingRole: 'CREW_LEADER' }, 'INSPECTION_REQUEST', async (trx) => {
    const request = await trx.insertInto('inspection_request').values({
      task_id: String(taskId),
      inspection_point_id: String(pointId),
      version_id: String(setup.versionId),
      request_type: requestType,
      created_by: String(setup.leader.accountId),
    }).returning('id').executeTakeFirstOrThrow();
    return Number(request.id);
  });
}

async function createDoneTask(name: string): Promise<number> {
  const taskId = await createAcceptedTask(name);
  const beforeRequestId = await createRequest(taskId, setup.beforePointId, 'BEFORE');
  await recordPassDirect(taskId, setup.beforePointId, beforeRequestId);
  const task = await q<TaskDetailDto>(setup.leader, 'TASK', { taskId });
  expect(task.response.status).toBe(200);
  expect((await cmd(setup.leader, 'CHECKLIST_SAVE', {
    taskId,
    items: task.body.checklist.filter((item) => item.isMandatory)
      .map((item) => ({ checklistItemId: item.itemId, result: 'PASS' })),
  })).response.status).toBe(200);
  expect((await cmd(setup.leader, 'TASK_START', { taskId })).response.status).toBe(200);
  await withAction({ accountId: setup.leader.accountId, actingRole: 'CREW_LEADER' }, 'REPORT_DONE', async (trx) => {
    await trx.updateTable('task').set({ status: 'CONSTRUCTION_DONE' }).where('id', '=', String(taskId)).execute();
  }, { reason: 'Ghi nhận Thi công xong có mục đích cho TC-38' });
  return taskId;
}

async function recordPassDirect(taskId: number, pointId: number, requestId: number): Promise<void> {
  const criteria = await criteriaFor(pointId);
  await withAction({ accountId: setup.qc.accountId, actingRole: 'QC' }, 'INSPECTION_RECORD', async (trx) => {
    const inspection = await trx.insertInto('inspection').values({
      request_id: String(requestId),
      task_id: String(taskId),
      inspection_point_id: String(pointId),
      crew_id: String(setup.crewId),
      inspector_id: String(setup.qc.accountId),
      recorded_at: new Date(),
      conclusion: 'PASS',
    }).returning('id').executeTakeFirstOrThrow();
    await trx.insertInto('criterion_result').values(criteria.map((criterion) => ({
      inspection_id: inspection.id,
      criterion_id: String(criterion.criterionId),
      result: 'PASS',
    }))).execute();
  });
}

async function recordInput(
  requestId: number,
  pointId: number,
  conclusion: 'PASS' | 'FAIL',
  clientUuid: string,
): Promise<Record<string, unknown>> {
  const criteria = await criteriaFor(pointId);
  return {
    requestId,
    conclusion,
    criteria: criteria.map((criterion) => ({ criterionId: criterion.criterionId, result: conclusion })),
    photos: [],
    clientUuid,
    deviceTime: new Date().toISOString(),
  };
}

async function criteriaFor(pointId: number): Promise<{ criterionId: number }[]> {
  const rows = await db.selectFrom('inspection_criterion').select('id')
    .where('point_id', '=', String(pointId)).orderBy('sort_order').execute();
  return rows.map((row) => ({ criterionId: Number(row.id) }));
}

async function uploadPhoto(session: Session, requestId: number, clientUuid: string, deviceTime: string, bytes: Uint8Array = pngBytes) {
  const form = new FormData();
  form.append('clientUuid', clientUuid);
  form.append('requestId', String(requestId));
  form.append('deviceTime', deviceTime);
  const fileBuffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(fileBuffer).set(bytes);
  form.append('file', new File([fileBuffer], 'tc-38.png', { type: 'image/png' }));
  const response = await app.request(new Request(new URL('/api/v1/photos', 'http://localhost'), {
    method: 'POST',
    headers: { Authorization: `Bearer ${session.token}`, 'X-Channel': 'MOBILE' },
    body: form,
  }));
  const responseBody = await response.json() as {
    ok?: boolean;
    duplicate?: boolean;
    data?: { fileKey?: string; sha256?: string; sizeBytes?: number; mimeType?: string };
    fileKey?: string;
  };
  return { response, body: { ...responseBody, fileKey: responseBody.data?.fileKey ?? responseBody.fileKey } };
}
