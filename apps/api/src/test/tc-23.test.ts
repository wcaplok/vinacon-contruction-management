import { mkdir, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { type TaskDetailDto } from '@vinacon/shared';
import { sql } from 'kysely';
import { describe, expect, it } from 'vitest';
import { config } from '../config';
import { db } from '../db/kysely';
import { withAction } from '../db/withAction';
import { cmd, expectError, login, q, request, useTestDatabase, type Session } from './helpers';

useTestDatabase();

interface ProjectMember {
  memberId: number;
  accountId: number;
  role: string;
}

interface WorkType {
  id: number;
  code: string;
}

interface Crew {
  id: number;
  name: string;
}

interface CreatedTask {
  ok: true;
  id: number;
}

interface CreatedRequest {
  ok: true;
  id: number;
}

interface InspectionDetail {
  inspection: {
    id: number;
    taskId: number;
    conclusion: 'PASS' | 'FAIL';
    applyStatus: string;
    recordedAt: string;
  };
  point: { name: string; timing: 'BEFORE' | 'AFTER' };
  criteria: Array<{ content: string; result: 'PASS' | 'FAIL'; defectDescription: string | null }>;
    photos: Array<{ url: string; fileKey: string; criterionId: number | null; takenAt: string }>;
  previousInspectionId: number | null;
}

describe('TC-23: Yêu cầu kiểm mốc trước thi công (FR-23)', () => {
  it('hiện đúng thao tác, thông báo QC, cho rút khi chờ và yêu cầu lại sau Không đạt mà không đổi trạng thái Công việc', async () => {
    const setup = await prepare();
    const taskId = await createTask(setup.coordinator, setup.areaId, setup.workType.id);
    await assign(setup.coordinator, taskId, setup.crew.id);

    await expectError(
      cmd(setup.leader, 'INSPECTION_REQUEST_BEFORE', { taskId, inspectionPointId: setup.beforePointIds[0] }),
      'RULE',
      'FR-23',
    );
    expect((await cmd(setup.leader, 'TASK_ACCEPT', { taskId })).response.status).toBe(200);

    const [detailBefore, crewTasksBefore] = await Promise.all([
      q<TaskDetailDto>(setup.leader, 'TASK', { taskId }),
      q<Array<{ id: number; actions: Array<{ action: string; label: string; screen: string | null }> }>>(
        setup.leader,
        'MY_CREW_TASKS',
        { projectId: setup.projectId },
      ),
    ]);
    expect(detailBefore.body.allowedActions).toEqual(expect.arrayContaining([
      expect.objectContaining({ action: 'REQUEST_INSPECTION', label: 'Yêu cầu kiểm mốc', screen: 'MH-M03' }),
    ]));
    const cardBefore = crewTasksBefore.body.find((card) => card.id === taskId);
    expect(cardBefore?.actions).toEqual(expect.arrayContaining([
      expect.objectContaining({ action: 'REQUEST_INSPECTION', label: 'Yêu cầu kiểm mốc', screen: 'MH-M03' }),
    ]));

    const pointId = setup.beforePointIds[0]!;
    const firstRequest = await cmd<CreatedRequest>(setup.leader, 'INSPECTION_REQUEST_BEFORE', {
      taskId,
      inspectionPointId: pointId,
      note: 'Đã chuẩn bị vị trí kiểm tra',
    });
    expect(firstRequest.response.status).toBe(200);
    await expectError(
      cmd(setup.leader, 'INSPECTION_REQUEST_BEFORE', { taskId, inspectionPointId: pointId }),
      'CONFLICT',
      'uq_ir_open',
    );

    const [taskAfterRequest, requestRow, notifications] = await Promise.all([
      db.selectFrom('task').select('status').where('id', '=', String(taskId)).executeTakeFirstOrThrow(),
      db.selectFrom('inspection_request').select(['status', 'note']).where('id', '=', String(firstRequest.body.id)).executeTakeFirstOrThrow(),
      db.selectFrom('notification')
        .select(['recipient_id as recipientId', 'event_code as eventCode', 'object_type as objectType', 'object_id as objectId', 'needs_push as needsPush'])
        .where('event_code', '=', 'INSPECTION_REQUESTED')
        .where('object_id', '=', String(firstRequest.body.id))
        .execute(),
    ]);
    expect(taskAfterRequest.status).toBe('ACCEPTED');
    expect(requestRow).toMatchObject({ status: 'WAITING', note: 'Đã chuẩn bị vị trí kiểm tra' });
    expect(notifications).toEqual(expect.arrayContaining([
      expect.objectContaining({ recipientId: String(setup.qc.accountId), eventCode: 'INSPECTION_REQUESTED', objectType: 'inspection_request', objectId: String(firstRequest.body.id), needsPush: true }),
      expect.objectContaining({ recipientId: String(setup.coordinator.accountId), eventCode: 'INSPECTION_REQUESTED', objectType: 'inspection_request', objectId: String(firstRequest.body.id), needsPush: false }),
    ]));

    const detailWaiting = await q<TaskDetailDto>(setup.leader, 'TASK', { taskId });
    expect(detailWaiting.body.points.find((point) => point.id === pointId)?.waitingRequest).toMatchObject({
      id: firstRequest.body.id,
      status: 'WAITING',
    });
    expect(detailWaiting.body.allowedActions).toEqual(expect.arrayContaining([
        expect.objectContaining({ action: 'WITHDRAW_INSPECTION_REQUEST', label: 'Rút yêu cầu kiểm', screen: null }),
    ]));

    expect((await cmd(setup.leader, 'INSPECTION_REQUEST_WITHDRAW', { requestId: firstRequest.body.id })).response.status).toBe(200);
    const withdrawn = await db.selectFrom('inspection_request')
      .select(['status', 'withdraw_reason as withdrawReason', 'closed_at as closedAt'])
      .where('id', '=', String(firstRequest.body.id))
      .executeTakeFirstOrThrow();
    expect(withdrawn).toMatchObject({ status: 'WITHDRAWN', withdrawReason: 'Tổ trưởng rút' });
    expect(withdrawn.closedAt).not.toBeNull();

    const failRequest = await cmd<CreatedRequest>(setup.leader, 'INSPECTION_REQUEST_BEFORE', { taskId, inspectionPointId: pointId });
    expect(failRequest.response.status).toBe(200);
    const failedInspectionId = await recordInspection(setup.qc, setup.crew.id, taskId, pointId, failRequest.body.id, 'FAIL');

    const [failedInspection, taskAfterFail] = await Promise.all([
      q<InspectionDetail>(setup.leader, 'INSPECTION', { inspectionId: failedInspectionId }),
      db.selectFrom('task').select('status').where('id', '=', String(taskId)).executeTakeFirstOrThrow(),
    ]);
    expect(failedInspection.response.status).toBe(200);
    expect(failedInspection.body).toMatchObject({
        inspection: { id: failedInspectionId, taskId, conclusion: 'FAIL' },
        point: { name: setup.beforePointName, timing: 'BEFORE' },
      criteria: expect.arrayContaining([expect.objectContaining({ result: 'FAIL', defectDescription: 'Còn đọng nước tại vị trí kiểm' })]),
    });
    expect(failedInspection.body.photos.length).toBeGreaterThan(0);
    expect(taskAfterFail.status).toBe('ACCEPTED');

      const photo = failedInspection.body.photos[0]!;
      const photoPath = resolve(config.STORAGE_DIR, photo.fileKey);
      await mkdir(dirname(photoPath), { recursive: true });
      await writeFile(photoPath, Buffer.from('TC-23 image response'));
      try {
        const photoResponse = await request(`/api/v1${photo.url}`, { session: setup.leader });
        expect(photoResponse.response.status).toBe(200);
        expect(photoResponse.response.headers.get('content-type')).toBe('image/jpeg');
        expect(photoResponse.response.headers.get('cache-control')).toBe('private, max-age=86400');
      } finally {
        await rm(photoPath, { force: true });
      }

    const detailAfterFail = await q<TaskDetailDto>(setup.leader, 'TASK', { taskId });
    expect(detailAfterFail.body.points.find((point) => point.id === pointId)?.latestConclusion).toBe('FAIL');
    expect(detailAfterFail.body.allowedActions).toEqual(expect.arrayContaining([
      expect.objectContaining({ action: 'REQUEST_INSPECTION', screen: 'MH-M03' }),
    ]));

    const retryRequest = await cmd<CreatedRequest>(setup.leader, 'INSPECTION_REQUEST_BEFORE', { taskId, inspectionPointId: pointId });
    expect(retryRequest.response.status).toBe(200);
    const passInspectionId = await recordInspection(setup.qc, setup.crew.id, taskId, pointId, retryRequest.body.id, 'PASS');
    const [taskAfterPass, detailAfterPass, crewTasksAfterPass] = await Promise.all([
      db.selectFrom('task').select('status').where('id', '=', String(taskId)).executeTakeFirstOrThrow(),
      q<TaskDetailDto>(setup.leader, 'TASK', { taskId }),
      q<Array<{ id: number; actions: Array<{ action: string }> }>>(setup.leader, 'MY_CREW_TASKS', { projectId: setup.projectId }),
    ]);
    expect(taskAfterPass.status).toBe('ACCEPTED');
    expect(passInspectionId).toBeGreaterThan(0);
    expect(detailAfterPass.body.points.find((point) => point.id === pointId)?.latestConclusion).toBe('PASS');
    expect(detailAfterPass.body.allowedActions.some((action) => action.action === 'REQUEST_INSPECTION')).toBe(false);
    expect(crewTasksAfterPass.body.find((card) => card.id === taskId)?.actions.some((action) => action.action === 'REQUEST_INSPECTION')).toBe(false);
    await expectError(
      cmd(setup.leader, 'INSPECTION_REQUEST_BEFORE', { taskId, inspectionPointId: pointId }),
      'RULE',
      'FR-23',
    );
  });

  it('chặn Tổ trưởng khác, Web, mốc sau thi công và không cho rút yêu cầu đã được QC ghi kết quả', async () => {
    const setup = await prepare();
    const taskId = await createTask(setup.coordinator, setup.areaId, setup.workType.id);
    await assign(setup.coordinator, taskId, setup.crew.id);
    await cmd(setup.leader, 'TASK_ACCEPT', { taskId });

    const beforePointId = setup.beforePointIds[0]!;
    const afterPointId = setup.afterPointId;
    await expectError(
      cmd(setup.otherLeader, 'INSPECTION_REQUEST_BEFORE', { taskId, inspectionPointId: beforePointId }),
      'FORBIDDEN',
    );
    await expectError(
      cmd(null, 'AUTH_LOGIN', { phone: '0900000011', password: 'Vinacon2026', channel: 'WEB' }),
      'WRONG_CHANNEL',
    );
    await expectError(
      cmd(setup.leader, 'INSPECTION_REQUEST_BEFORE', { taskId, inspectionPointId: afterPointId }),
      'RULE',
    );

    const request = await cmd<CreatedRequest>(setup.leader, 'INSPECTION_REQUEST_BEFORE', { taskId, inspectionPointId: beforePointId });
    expect(request.response.status).toBe(200);
    await recordInspection(setup.qc, setup.crew.id, taskId, beforePointId, request.body.id, 'PASS');
    await expectError(
      cmd(setup.leader, 'INSPECTION_REQUEST_WITHDRAW', { requestId: request.body.id }),
      'RULE',
      'FR-23',
    );
  });

  it('không cho tạo trùng hoặc rút mốc đang ON_HOLD', async () => {
    const setup = await prepare();
    const taskId = await createTask(setup.coordinator, setup.areaId, setup.workType.id);
    await assign(setup.coordinator, taskId, setup.crew.id);
    await cmd(setup.leader, 'TASK_ACCEPT', { taskId });
    const task = await db.selectFrom('task').select('catalog_version_id as versionId').where('id', '=', String(taskId)).executeTakeFirstOrThrow();
    const requestId = await withAction({ accountId: setup.leader.accountId, actingRole: 'CREW_LEADER' }, 'INSPECTION_REQUEST', async (trx) => {
      const row = await trx.insertInto('inspection_request').values({
        task_id: String(taskId),
        inspection_point_id: String(setup.beforePointIds[0]),
        version_id: String(task.versionId),
        request_type: 'BEFORE',
        created_by: String(setup.leader.accountId),
        status: 'ON_HOLD',
      }).returning('id').executeTakeFirstOrThrow();
      return Number(row.id);
    });

    await expectError(
      cmd(setup.leader, 'INSPECTION_REQUEST_BEFORE', { taskId, inspectionPointId: setup.beforePointIds[0] }),
      'CONFLICT',
      'uq_ir_open',
    );
    await expectError(
      cmd(setup.leader, 'INSPECTION_REQUEST_WITHDRAW', { requestId }),
      'RULE',
      'FR-23',
    );
  });
});

async function prepare() {
  const projectId = 1;
  const manager = await login('0900000002');
  const coordinator = await login('0900000003');
  const qc = await login('0900000005');
  const leader = await login('0900000011', 'Vinacon2026', 'MOBILE');
  const otherLeader = await login('0900000013', 'Vinacon2026', 'MOBILE');
  const area = await db.selectFrom('area').select('id').where('project_id', '=', String(projectId)).where('code', '=', 'K1').executeTakeFirstOrThrow();
  const members = await q<ProjectMember[]>(manager, 'PROJECT_MEMBERS', { projectId });
  const coordinatorMember = members.body.find((member) => member.accountId === coordinator.accountId && member.role === 'COORDINATOR');
  expect(coordinatorMember).toBeDefined();
  await cmd(manager, 'MEMBER_SET_AREAS', { memberId: coordinatorMember!.memberId, areaIds: [Number(area.id)] });

  const workTypeCode = `FR23-${Date.now()}`;
  const workTypeResult = await cmd<{ ok: true; id: number }>(qc, 'WORK_TYPE_CREATE', {
    projectId,
    code: workTypeCode,
    name: 'Loại công việc kiểm mốc trước thi công TC-23',
  });
  expect(workTypeResult.response.status).toBe(200);
  const draft = await cmd<{ ok: true; id: number }>(qc, 'CATALOG_DRAFT_CREATE', { workTypeId: workTypeResult.body.id });
  expect(draft.response.status).toBe(200);
  expect((await cmd(qc, 'CATALOG_DRAFT_SAVE', {
    versionId: draft.body.id,
    changeNote: 'Danh mục có mốc trước và sau thi công để kiểm chứng TC-23',
    checklistItems: [{ group: 'SITE', content: 'Mặt bằng đã bàn giao', isMandatory: true }],
    inspectionPoints: [
      { name: 'Kiểm trước khi đổ', timing: 'BEFORE', criteria: [{ content: 'Hố móng sạch, không đọng nước', methodTolerance: 'Quan sát trực tiếp' }] },
      { name: 'Kiểm sau thi công', timing: 'AFTER', criteria: [{ content: 'Bề mặt đạt yêu cầu', methodTolerance: 'Theo hồ sơ chất lượng' }] },
    ],
  })).response.status).toBe(200);
  expect((await cmd(qc, 'CATALOG_SUBMIT', { versionId: draft.body.id })).response.status).toBe(200);
  expect((await cmd(manager, 'CATALOG_ISSUE', { versionId: draft.body.id })).response.status).toBe(200);
  const workType = { id: workTypeResult.body.id, code: workTypeCode } satisfies WorkType;
  const versionId = await db.selectFrom('catalog_version')
    .select('id')
    .where('work_type_id', '=', String(workType!.id))
    .where('status', '=', 'EFFECTIVE')
    .executeTakeFirstOrThrow();
  const pointRows = await db.selectFrom('inspection_point').select(['id', 'name', 'timing']).where('version_id', '=', versionId.id).orderBy('sort_order').execute();
  const beforePoints = pointRows.filter((point) => point.timing === 'BEFORE');
  const afterPoint = pointRows.find((point) => point.timing === 'AFTER');
  expect(beforePoints.length).toBeGreaterThan(0);
  expect(afterPoint).toBeDefined();

  const crewRow = await db.selectFrom('project_crew as projectCrew')
    .innerJoin('crew', 'crew.id', 'projectCrew.crew_id')
    .innerJoin('crew_member as member', (join) => join.onRef('member.crew_id', '=', 'crew.id').on('member.role', '=', 'LEADER').on('member.valid_to', 'is', null))
    .select(['crew.id as id', 'crew.name as name'])
    .where('projectCrew.project_id', '=', String(projectId))
    .where('projectCrew.left_on', 'is', null)
    .where('crew.status', '=', 'ACTIVE')
    .where('member.account_id', '=', String(leader.accountId))
    .executeTakeFirstOrThrow();
  return {
    projectId,
    areaId: Number(area.id),
    manager,
    coordinator,
    qc,
    leader,
    otherLeader,
    workType: workType!,
    crew: { id: Number(crewRow.id), name: crewRow.name } satisfies Crew,
    beforePointIds: beforePoints.map((point) => Number(point.id)),
    beforePointName: beforePoints[0]!.name,
    afterPointId: Number(afterPoint!.id),
  };
}

async function createTask(coordinator: Session, areaId: number, workTypeId: number): Promise<number> {
  const result = await cmd<CreatedTask>(coordinator, 'TASK_CREATE', {
    projectId: 1,
    areaId,
    workTypeId,
    name: `Kiểm mốc TC-23 ${Date.now()}`,
    plannedStartDate: '2026-11-02',
    dueDate: '2026-11-06',
    predecessorIds: [],
  });
  expect(result.response.status).toBe(200);
  return result.body.id;
}

async function assign(coordinator: Session, taskId: number, crewId: number): Promise<void> {
  expect((await cmd(coordinator, 'TASK_ASSIGN', { taskIds: [taskId], crewId })).response.status).toBe(200);
}

async function recordInspection(
  qc: Session,
  crewId: number,
  taskId: number,
  pointId: number,
  requestId: number,
  conclusion: 'PASS' | 'FAIL',
): Promise<number> {
  const criteria = await db.selectFrom('inspection_criterion').select('id').where('point_id', '=', String(pointId)).orderBy('sort_order').execute();
  return withAction({ accountId: qc.accountId, actingRole: 'QC' }, 'INSPECTION_RECORD', async (trx) => {
    const inspection = await trx.insertInto('inspection').values({
      request_id: String(requestId),
      task_id: String(taskId),
      inspection_point_id: String(pointId),
      crew_id: String(crewId),
      inspector_id: String(qc.accountId),
      recorded_at: sql<Date>`now()`,
      conclusion,
    }).returning('id').executeTakeFirstOrThrow();
    await trx.insertInto('criterion_result').values(criteria.map((criterion, index) => ({
      inspection_id: inspection.id,
      criterion_id: criterion.id,
      result: conclusion === 'FAIL' && index === 0 ? 'FAIL' : 'PASS',
      ...(conclusion === 'FAIL' && index === 0 ? { defect_description: 'Còn đọng nước tại vị trí kiểm' } : {}),
    }))).execute();
    if (conclusion === 'FAIL') {
      await trx.insertInto('inspection_photo').values({
        inspection_id: inspection.id,
        file_key: `inspections/tc23/${inspection.id}.jpg`,
        file_sha256: 'a'.repeat(64),
        mime_type: 'image/jpeg',
        size_bytes: 16,
        taken_at: new Date(),
        taken_by: String(qc.accountId),
      }).execute();
    }
    return Number(inspection.id);
  });
}
