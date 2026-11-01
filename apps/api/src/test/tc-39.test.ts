import type { TaskCardDto, TaskDetailDto } from '@vinacon/shared';
import { randomUUID } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../app';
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

interface OfflineResult {
  ok: true;
  id: number;
  applied: 'APPLIED' | 'NOT_APPLIED';
  duplicate?: boolean;
}

let setup: Setup;
const app = createApp();
const pngBytes = Uint8Array.from(Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aN7sAAAAASUVORK5CYII=',
  'base64',
));

describe('TC-39: Khắc phục và kiểm lại (FR-39)', () => {
  beforeAll(async () => {
    setup = await prepare(Date.now().toString().slice(-7));
  });

  it('Tổ trưởng xem được lỗi, báo Đã khắc phục và QC kiểm lại thành bản ghi mới', async () => {
    const taskId = await createDoneTask('TC-39 Khắc phục sau thi công');
    const failed = await recordFailure(taskId, setup.afterPointId, 'AFTER');

    const defect = await q<Record<string, unknown>>(setup.leader, 'INSPECTION', { inspectionId: failed.inspectionId });
    expect(defect.response.status).toBe(200);
    expect(defect.body).toMatchObject({
      inspection: { id: failed.inspectionId, conclusion: 'FAIL' },
      task: { id: taskId, status: 'REWORK_REQUIRED' },
    });
      expect((defect.body.criteria as Array<Record<string, unknown>>).some((item) => item.defectDescription === 'Thiếu con kê góc A1')).toBe(true);
    expect((defect.body.photos as Array<Record<string, unknown>>).some((item) => item.fileKey === failed.fileKey)).toBe(true);

    const task = await q<TaskDetailDto>(setup.leader, 'TASK', { taskId });
      expect(task.body.allowedActions.map((action) => action.action)).toEqual(expect.arrayContaining([
        'REPORT_FIXED', 'VIEW_DEFECTS', 'UPDATE_PROGRESS', 'WRITE_LOG', 'CREATE_ISSUE',
      ]));
    const crewTasks = await q<TaskCardDto[]>(setup.leader, 'MY_CREW_TASKS', { projectId: setup.projectId });
    expect(crewTasks.body.find((item) => item.id === taskId)?.firstDefect).toMatchObject({
      inspectionId: failed.inspectionId,
      criterion: 'Đúng kích thước',
      description: 'Thiếu con kê góc A1',
    });
    expect(crewTasks.body.find((item) => item.id === taskId)?.actions?.map((action) => action.action))
      .toEqual(expect.arrayContaining(['REPORT_FIXED', 'VIEW_DEFECTS']));

    const note = 'Đã bổ sung con kê tại góc A1';
    const input = { taskId, note, clientUuid: randomUUID(), deviceTime: new Date().toISOString() };
    const fixed = await cmd<OfflineResult>(setup.leader, 'TASK_REPORT_FIXED', input);
    expect(fixed.response.status).toBe(200);
    expect(fixed.body).toMatchObject({ ok: true, applied: 'APPLIED' });

    const history = await db.selectFrom('task_status_history')
      .select(['action', 'from_status as fromStatus', 'to_status as toStatus', 'reason', 'client_uuid as clientUuid'])
      .where('client_uuid', '=', input.clientUuid)
      .executeTakeFirstOrThrow();
    expect(history).toMatchObject({
      action: 'REPORT_FIXED',
      fromStatus: 'REWORK_REQUIRED',
      toStatus: 'CONSTRUCTION_DONE',
      reason: note,
      clientUuid: input.clientUuid,
    });
    expect((await db.selectFrom('task').select('status').where('id', '=', String(taskId)).executeTakeFirstOrThrow()).status)
      .toBe('CONSTRUCTION_DONE');

    const request = await db.selectFrom('inspection_request')
      .select(['id', 'request_type as requestType', 'status', 'note'])
      .where('task_id', '=', String(taskId))
      .where('inspection_point_id', '=', String(setup.afterPointId))
      .where('request_type', '=', 'REINSPECT')
      .executeTakeFirstOrThrow();
    expect(request).toMatchObject({ requestType: 'REINSPECT', status: 'WAITING', note });
    const notices = await db.selectFrom('notification')
      .select(['recipient_id as recipientId', 'needs_push as needsPush'])
      .where('event_code', '=', 'INSPECTION_REQUESTED')
      .where('object_id', '=', String(request.id))
      .execute();
    expect(notices.some((item) => Number(item.recipientId) === setup.qc.accountId && item.needsPush)).toBe(true);

    const duplicate = await cmd<OfflineResult>(setup.leader, 'TASK_REPORT_FIXED', input);
    expect(duplicate.body).toMatchObject({ ok: true, duplicate: true });
    expect(await db.selectFrom('task_status_history').select('id').where('client_uuid', '=', input.clientUuid).execute())
      .toHaveLength(1);
    expect(await db.selectFrom('inspection_request').select('id')
      .where('task_id', '=', String(taskId)).where('request_type', '=', 'REINSPECT').execute()).toHaveLength(1);

    const reinspection = await q<Record<string, unknown>>(setup.qcMobile, 'INSPECTION_REQUEST', { requestId: Number(request.id) });
    expect(reinspection.body).toMatchObject({ fixNote: note, previousInspection: { id: failed.inspectionId, conclusion: 'FAIL' } });
    const previous = reinspection.body.previousInspection as Record<string, unknown>;
    expect(previous.criteria).toEqual(expect.arrayContaining([expect.objectContaining({ result: 'FAIL', defectDescription: 'Thiếu con kê góc A1' })]));
    expect(previous.photos).toEqual(expect.arrayContaining([expect.objectContaining({ fileKey: failed.fileKey })]));

    const pass = await cmd<OfflineResult>(setup.qcMobile, 'INSPECTION_RECORD', await passInput(Number(request.id), setup.afterPointId));
    expect(pass.response.status).toBe(200);
    const latest = await db.selectFrom('inspection')
      .select(['id', 'previous_inspection_id as previousId', 'conclusion', 'apply_status as applyStatus'])
      .where('request_id', '=', String(request.id))
      .where('apply_status', '=', 'APPLIED')
      .executeTakeFirstOrThrow();
    expect(latest).toMatchObject({ previousId: String(failed.inspectionId), conclusion: 'PASS', applyStatus: 'APPLIED' });
    const original = await db.selectFrom('inspection').select(['conclusion', 'previous_inspection_id as previousId'])
      .where('id', '=', String(failed.inspectionId)).executeTakeFirstOrThrow();
    expect(original).toMatchObject({ conclusion: 'FAIL', previousId: null });
  });

  it('mốc trước thi công giữ nguyên trạng thái và sau khắc phục gửi lại yêu cầu kiểm mốc', async () => {
    const taskId = await createAcceptedTask('TC-39 Khắc phục trước thi công');
    const failed = await recordFailure(taskId, setup.beforePointId, 'BEFORE');
    expect((await db.selectFrom('task').select('status').where('id', '=', String(taskId)).executeTakeFirstOrThrow()).status)
      .toBe('ACCEPTED');

    const notApplied = await cmd<OfflineResult>(setup.leader, 'TASK_REPORT_FIXED', {
      taskId,
      clientUuid: randomUUID(),
      deviceTime: new Date().toISOString(),
    });
    expect(notApplied.body.applied).toBe('NOT_APPLIED');
    expect((await db.selectFrom('task').select('status').where('id', '=', String(taskId)).executeTakeFirstOrThrow()).status)
      .toBe('ACCEPTED');

    const requested = await cmd<Created>(setup.leader, 'INSPECTION_REQUEST_BEFORE', {
      taskId,
      inspectionPointId: setup.beforePointId,
    });
    expect(requested.response.status).toBe(200);
    const request = await db.selectFrom('inspection_request').select(['request_type as requestType', 'status'])
      .where('id', '=', String(requested.body.id)).executeTakeFirstOrThrow();
      expect(request).toMatchObject({ requestType: 'BEFORE', status: 'WAITING' });
    expect(failed.inspectionId).toBeGreaterThan(0);
  });

  it('không áp dụng báo Đã khắc phục đã xếp hàng khi Công việc Tạm dừng', async () => {
    const taskId = await createDoneTask('TC-39 Gửi muộn khi Tạm dừng');
    await recordFailure(taskId, setup.afterPointId, 'AFTER');
    expect((await cmd(setup.coordinator, 'TASK_SUSPEND', { taskId, reason: 'Tạm dừng có mục đích cho TC-39' })).response.status)
      .toBe(200);

    const result = await cmd<OfflineResult>(setup.leader, 'TASK_REPORT_FIXED', {
      taskId,
      note: 'Bản ghi ngoại tuyến cũ',
      clientUuid: randomUUID(),
      deviceTime: new Date().toISOString(),
    });
    expect(result.response.status).toBe(200);
    expect(result.body).toMatchObject({ ok: true, applied: 'NOT_APPLIED' });
    expect((await db.selectFrom('task').select('status').where('id', '=', String(taskId)).executeTakeFirstOrThrow()).status)
      .toBe('SUSPENDED');
    expect(await db.selectFrom('task_status_history').select('id')
      .where('task_id', '=', String(taskId)).where('action', '=', 'REPORT_FIXED').execute()).toHaveLength(0);
      const notAppliedNotices = await db.selectFrom('notification').select('content')
        .where('event_code', '=', 'SYNC_NOT_APPLIED').where('object_id', '=', String(taskId)).execute();
      expect(notAppliedNotices.some((notice) => notice.content.includes('Báo Đã khắc phục'))).toBe(true);
  });

  it('cho phép đồng bộ theo quyền lịch sử nhưng không áp dụng khi Công việc đã bị thu hồi khỏi Tổ', async () => {
    const taskId = await createDoneTask('TC-39 Gửi muộn sau khi thu hồi');
    await recordFailure(taskId, setup.afterPointId, 'AFTER');
    const deviceTime = new Date(Date.now() - 10).toISOString();
    const revoked = await cmd(setup.coordinator, 'TASK_REVOKE', { taskId, reason: 'Thu hồi có mục đích cho TC-39' });
    expect(revoked.response.status).toBe(200);

    const result = await cmd<OfflineResult>(setup.leader, 'TASK_REPORT_FIXED', {
      taskId,
      clientUuid: randomUUID(),
      deviceTime,
    });
    expect(result.response.status).toBe(200);
    expect(result.body).toMatchObject({ ok: true, applied: 'NOT_APPLIED' });
    expect((await db.selectFrom('task').select('status').where('id', '=', String(taskId)).executeTakeFirstOrThrow()).status)
      .toBe('UNASSIGNED');
  });

  it('từ chối QC dùng lệnh Đã khắc phục', async () => {
    const taskId = await createDoneTask('TC-39 Sai vai trò');
    const result = await cmd(setup.qcMobile, 'TASK_REPORT_FIXED', {
      taskId,
      clientUuid: randomUUID(),
      deviceTime: new Date().toISOString(),
    });
    expect(result.response.status).toBe(403);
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
    code: `TC39-${suffix}`,
    name: 'Loại công việc kiểm chứng FR-39',
  });
  expect(workType.response.status).toBe(200);
  const draft = await cmd<Created>(qc, 'CATALOG_DRAFT_CREATE', { workTypeId: workType.body.id });
  expect(draft.response.status).toBe(200);
  expect((await cmd(qc, 'CATALOG_DRAFT_SAVE', {
    versionId: draft.body.id,
    changeNote: 'Chuẩn bị tiêu chí có mục đích cho TC-39',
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
  const points = await db.selectFrom('inspection_point').select(['id', 'timing'])
    .where('version_id', '=', String(draft.body.id)).execute();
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
  }, { reason: 'Ghi nhận Thi công xong có mục đích cho TC-39' });
  return taskId;
}

async function createRequest(taskId: number, pointId: number, requestType: 'BEFORE' | 'AFTER' | 'REINSPECT'): Promise<number> {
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

async function recordFailure(taskId: number, pointId: number, requestType: 'BEFORE' | 'AFTER') {
  const requestId = await createRequest(taskId, pointId, requestType);
  const photoUuid = randomUUID();
  const deviceTime = new Date().toISOString();
  const uploaded = await uploadPhoto(setup.qcMobile, requestId, photoUuid, deviceTime);
  expect(uploaded.response.status).toBe(200);
  expect(uploaded.body.fileKey).toBeTruthy();
  const criteria = await criteriaFor(pointId);
  const result = await cmd<Record<string, unknown>>(setup.qcMobile, 'INSPECTION_RECORD', {
    requestId,
    conclusion: 'FAIL',
    remark: 'Cần bổ sung con kê',
    criteria: criteria.map((criterion, index) => ({
      criterionId: criterion.criterionId,
      result: index === 0 ? 'FAIL' : 'PASS',
      ...(index === 0 ? { defectDescription: 'Thiếu con kê góc A1' } : {}),
    })),
    photos: [{ fileKey: uploaded.body.fileKey!, criterionId: criteria[0]!.criterionId, takenAt: deviceTime, clientUuid: photoUuid }],
    clientUuid: randomUUID(),
    deviceTime,
  });
  expect(result.response.status).toBe(200);
  expect(result.body).toMatchObject({ applied: 'APPLIED', status: requestType === 'AFTER' ? 'REWORK_REQUIRED' : 'ACCEPTED' });
  return { inspectionId: Number(result.body.id), fileKey: uploaded.body.fileKey! };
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

async function passInput(requestId: number, pointId: number): Promise<Record<string, unknown>> {
  const criteria = await criteriaFor(pointId);
  return {
    requestId,
    conclusion: 'PASS',
    criteria: criteria.map((criterion) => ({ criterionId: criterion.criterionId, result: 'PASS' })),
    photos: [],
    clientUuid: randomUUID(),
    deviceTime: new Date().toISOString(),
  };
}

async function criteriaFor(pointId: number): Promise<{ criterionId: number }[]> {
  const rows = await db.selectFrom('inspection_criterion').select('id')
    .where('point_id', '=', String(pointId)).orderBy('sort_order').execute();
  return rows.map((row) => ({ criterionId: Number(row.id) }));
}

async function uploadPhoto(session: Session, requestId: number, clientUuid: string, deviceTime: string) {
  const form = new FormData();
  form.append('clientUuid', clientUuid);
  form.append('requestId', String(requestId));
  form.append('deviceTime', deviceTime);
  const fileBuffer = new ArrayBuffer(pngBytes.byteLength);
  new Uint8Array(fileBuffer).set(pngBytes);
  form.append('file', new File([fileBuffer], 'tc-39.png', { type: 'image/png' }));
  const response = await app.request(new Request(new URL('/api/v1/photos', 'http://localhost'), {
    method: 'POST',
    headers: { Authorization: `Bearer ${session.token}`, 'X-Channel': 'MOBILE' },
    body: form,
  }));
  const body = await response.json() as { data?: { fileKey?: string }; fileKey?: string };
  return { response, body: { ...body, fileKey: body.data?.fileKey ?? body.fileKey } };
}
