import type { TaskDetailDto } from '@vinacon/shared';
import { sql } from 'kysely';
import { randomUUID } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import { countTrailingInspectionFails } from '../services/inspection-fails';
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
  coordinatorMobile: Session;
  qc: Session;
  qcMobile: Session;
  leader: Session;
  workTypeId: number;
  versionId: number;
  beforePointIds: number[];
  afterPointId: number;
}

interface InspectionResult {
  ok: true;
  id: number;
  applied: 'APPLIED' | 'HELD' | 'NOT_APPLIED';
  status?: string;
}

interface NotificationItem {
  content: string;
  objectType: 'task' | 'issue';
  objectId: number;
  target: { screen: string; params: Record<string, number> } | null;
}

interface NotificationFeed {
  items: NotificationItem[];
  total: number;
  unreadCount: number;
}

const app = createApp();
const pngBytes = Uint8Array.from(Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aN7sAAAAASUVORK5CYII=',
  'base64',
));

let setup: Setup;

describe('TC-40: Cảnh báo Không đạt lặp lại (FR-40)', () => {
  beforeAll(async () => {
    setup = await prepare(Date.now().toString().slice(-7));
  });

  it('cảnh báo ở lần Không đạt thứ ba, bỏ qua lần chưa áp dụng và báo lại từ lần thứ tư', async () => {
    const taskName = 'TC-40 Cảnh báo liên tiếp';
    const taskId = await createAcceptedTask(taskName);
    const firstRequestId = await createRequest(taskId, setup.beforePointIds[0]!, 'BEFORE');

    const first = await recordOutcome(taskId, setup.beforePointIds[0]!, 'BEFORE', 'FAIL', firstRequestId);
    expect(first.applied).toBe('APPLIED');
    const late = await recordOutcome(taskId, setup.beforePointIds[0]!, 'BEFORE', 'FAIL', firstRequestId);
    expect(late.applied).toBe('NOT_APPLIED');
    expect(await consecutiveFailNotices(taskId)).toHaveLength(0);

    const second = await recordOutcome(taskId, setup.beforePointIds[0]!, 'BEFORE', 'FAIL');
    expect(second.applied).toBe('APPLIED');
    expect(await consecutiveFailNotices(taskId)).toHaveLength(0);

    const third = await recordOutcome(taskId, setup.beforePointIds[0]!, 'BEFORE', 'FAIL');
    expect(third.applied).toBe('APPLIED');
    const point = await db.selectFrom('inspection_point').select('name')
      .where('id', '=', String(setup.beforePointIds[0])).executeTakeFirstOrThrow();
    const task = await db.selectFrom('task').select(['code', 'name'])
      .where('id', '=', String(taskId)).executeTakeFirstOrThrow();
    const expectedContent = `Cảnh báo Không đạt lặp lại: ${task.code} ${task.name} Không đạt 3 lần liên tiếp ở mốc ${point.name}. Xem lại phương án: thu hồi đổi Tổ hoặc đổi nội dung.`;
    const alerts = await consecutiveFailNotices(taskId);
    expect(alerts).toHaveLength(2);
    expect(alerts.map((item) => Number(item.recipientId))).toEqual(expect.arrayContaining([
      setup.coordinator.accountId,
      setup.manager.accountId,
    ]));
    expect(alerts.every((item) => item.content === expectedContent && item.needsPush)).toBe(true);
    expect((await db.selectFrom('task').select('status').where('id', '=', String(taskId)).executeTakeFirstOrThrow()).status)
      .toBe('ACCEPTED');

    const managerFeed = await q<NotificationFeed>(setup.manager, 'NOTIFICATIONS', { page: 1, pageSize: 20 });
    expect(managerFeed.body.items.find((item) => item.objectId === taskId && item.content === expectedContent)?.target)
      .toEqual({ screen: 'MH-W16', params: { projectId: setup.projectId, taskId } });
    const mobileCoordinatorFeed = await q<NotificationFeed>(setup.coordinatorMobile, 'NOTIFICATIONS', { page: 1, pageSize: 20 });
    expect(mobileCoordinatorFeed.body.items.find((item) => item.objectId === taskId && item.content === expectedContent)?.target)
      .toEqual({ screen: 'MH-M02', params: { taskId } });

    const fourth = await recordOutcome(taskId, setup.beforePointIds[0]!, 'BEFORE', 'FAIL');
    expect(fourth.applied).toBe('APPLIED');
    const alertsAfterFourth = await consecutiveFailNotices(taskId);
    expect(alertsAfterFourth).toHaveLength(4);
    expect(alertsAfterFourth.some((item) => item.content.includes('Không đạt 4 lần liên tiếp'))).toBe(true);
  });

  it('đặt lại bộ đếm khi Đạt và không cộng dồn giữa các mốc kiểm', async () => {
    expect(countTrailingInspectionFails(['FAIL', 'FAIL', 'PASS', 'FAIL'])).toBe(1);
    const taskId = await createAcceptedTask('TC-40 Đặt lại bộ đếm');
    const [firstPointId, secondPointId] = setup.beforePointIds;
    if (firstPointId === undefined || secondPointId === undefined) throw new Error('TC-40 cần hai mốc trước thi công.');

    await recordOutcome(taskId, firstPointId, 'BEFORE', 'FAIL');
    await recordOutcome(taskId, firstPointId, 'BEFORE', 'FAIL');
    await recordOutcome(taskId, secondPointId, 'BEFORE', 'FAIL');
    expect(await consecutiveFailNotices(taskId)).toHaveLength(0);

    await recordOutcome(taskId, firstPointId, 'BEFORE', 'FAIL');
    const alerts = await consecutiveFailNotices(taskId);
    expect(alerts).toHaveLength(2);
    expect(alerts.every((item) => item.content.includes('Không đạt 3 lần liên tiếp'))).toBe(true);
  });

  it('dùng ngưỡng riêng của dự án mà vẫn đếm độc lập theo mốc', async () => {
    const original = await db.selectFrom('project_threshold')
      .select([
        'acceptance_wait_hours as acceptanceWaitHours',
        'due_soon_days as dueSoonDays',
        'issue_resolve_hours as issueResolveHours',
        'review_wait_hours as reviewWaitHours',
        'inspection_wait_hours as inspectionWaitHours',
        'consecutive_fail_limit as consecutiveFailLimit',
        sql<number>`stale_progress_days`.as('staleProgressDays'),
      ])
      .where('project_id', '=', String(setup.projectId))
      .executeTakeFirstOrThrow();

    try {
      const updated = await cmd(setup.manager, 'THRESHOLD_UPDATE', {
        projectId: setup.projectId,
        ...Object.fromEntries(Object.entries(original).map(([key, value]) => [key, Number(value)])),
        consecutiveFailLimit: 2,
      });
      expect(updated.response.status).toBe(200);

      const taskId = await createAcceptedTask('TC-40 Ngưỡng riêng theo mốc');
      const [firstPointId, secondPointId] = setup.beforePointIds;
      if (firstPointId === undefined || secondPointId === undefined) throw new Error('TC-40 cần hai mốc trước thi công.');
      await recordOutcome(taskId, firstPointId, 'BEFORE', 'FAIL');
      await recordOutcome(taskId, secondPointId, 'BEFORE', 'FAIL');
      expect(await consecutiveFailNotices(taskId)).toHaveLength(0);

      await recordOutcome(taskId, firstPointId, 'BEFORE', 'FAIL');
      const alerts = await consecutiveFailNotices(taskId);
      expect(alerts).toHaveLength(2);
      expect(alerts.every((item) => item.content.includes('Không đạt 2 lần liên tiếp'))).toBe(true);
    } finally {
      const restored = await cmd(setup.manager, 'THRESHOLD_UPDATE', {
        projectId: setup.projectId,
        ...Object.fromEntries(Object.entries(original).map(([key, value]) => [key, Number(value)])),
      });
      expect(restored.response.status).toBe(200);
    }
  });

  it('phát cảnh báo khi kết quả Không đạt đang chờ được áp dụng lúc Tiếp tục', async () => {
    const taskId = await createDoneTask('TC-40 Kết quả chờ áp dụng');
    const first = await recordOutcome(taskId, setup.afterPointId, 'AFTER', 'FAIL');
    expect(first.applied).toBe('APPLIED');
    expect(await consecutiveFailNotices(taskId)).toHaveLength(0);

    await reportFixed(taskId, 'Sửa sau lần Không đạt thứ nhất');
    const secondRequestId = await waitingReinspectionId(taskId);
    const second = await recordOutcome(taskId, setup.afterPointId, 'REINSPECT', 'FAIL', secondRequestId);
    expect(second.applied).toBe('APPLIED');
    expect(await consecutiveFailNotices(taskId)).toHaveLength(0);

    await reportFixed(taskId, 'Sửa sau lần Không đạt thứ hai');
    const heldRequestId = await waitingReinspectionId(taskId);
    const suspended = await cmd(setup.coordinator, 'TASK_SUSPEND', { taskId, reason: 'Chờ xác nhận hiện trường cho TC-40' });
    expect(suspended.response.status).toBe(200);
    const held = await recordOutcome(taskId, setup.afterPointId, 'REINSPECT', 'FAIL', heldRequestId);
    expect(held.applied).toBe('HELD');
    expect(await consecutiveFailNotices(taskId)).toHaveLength(0);

    const resumed = await cmd(setup.coordinator, 'TASK_RESUME', { taskId });
    expect(resumed.response.status).toBe(200);
    const task = await q<TaskDetailDto>(setup.coordinator, 'TASK', { taskId });
    expect(task.body.status).toBe('REWORK_REQUIRED');
    expect(task.body.points.flatMap((point) => point.inspections).find((inspection) => inspection.id === held.id)?.applyStatus)
      .toBe('APPLIED');
    const alerts = await consecutiveFailNotices(taskId);
    expect(alerts).toHaveLength(2);
    expect(alerts.every((item) => item.content.includes('Không đạt 3 lần liên tiếp'))).toBe(true);
  });
});

async function prepare(suffix: string): Promise<Setup> {
  const projectId = 1;
  const manager = await login('0900000002');
  const coordinator = await login('0900000003');
  const coordinatorMobile = await login('0900000003', 'Vinacon2026', 'MOBILE');
  const qc = await login('0900000005');
  const qcMobile = await login('0900000005', 'Vinacon2026', 'MOBILE');
  const leader = await login('0900000011', 'Vinacon2026', 'MOBILE');
  const area = await db.selectFrom('area').select('id')
    .where('project_id', '=', String(projectId)).where('code', '=', 'K1').executeTakeFirstOrThrow();

  const workType = await cmd<Created>(qc, 'WORK_TYPE_CREATE', {
    projectId,
    code: `TC40-${suffix}`,
    name: 'Loại công việc kiểm chứng FR-40',
  });
  expect(workType.response.status).toBe(200);
  const draft = await cmd<Created>(qc, 'CATALOG_DRAFT_CREATE', { workTypeId: workType.body.id });
  expect(draft.response.status).toBe(200);
  expect((await cmd(qc, 'CATALOG_DRAFT_SAVE', {
    versionId: draft.body.id,
    changeNote: 'Chuẩn bị tiêu chí có mục đích cho TC-40',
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
      { name: 'Kiểm tra bu lông neo trước thi công', timing: 'BEFORE', criteria: [
        { content: 'Bu lông đúng vị trí', methodTolerance: 'Đối chiếu bản vẽ hiệu lực' },
        { content: 'Cao độ bu lông phù hợp', methodTolerance: 'Đo tại hiện trường' },
      ] },
      { name: 'Kiểm tra sau thi công', timing: 'AFTER', criteria: [
        { content: 'Đúng kích thước', methodTolerance: 'Đo ba vị trí' },
        { content: 'Bề mặt đạt yêu cầu', methodTolerance: 'Quan sát trực tiếp' },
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
    .where('version_id', '=', String(draft.body.id)).orderBy('id').execute();
  return {
    projectId,
    areaId: Number(area.id),
    crewId: Number(crew.id),
    manager,
    coordinator,
    coordinatorMobile,
    qc,
    qcMobile,
    leader,
    workTypeId: workType.body.id,
    versionId: draft.body.id,
    beforePointIds: points.filter((point) => point.timing === 'BEFORE').map((point) => Number(point.id)),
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
  if (setup.beforePointIds.length === 0) throw new Error('Thiếu mốc trước thi công trong kịch bản TC-40.');
  for (const pointId of setup.beforePointIds) {
    const requestId = await createRequest(taskId, pointId, 'BEFORE');
    await recordDirectPass(taskId, pointId, requestId);
  }
  const task = await q<TaskDetailDto>(setup.leader, 'TASK', { taskId });
  expect((await cmd(setup.leader, 'CHECKLIST_SAVE', {
    taskId,
    items: task.body.checklist.filter((item) => item.isMandatory)
      .map((item) => ({ checklistItemId: item.itemId, result: 'PASS' })),
  })).response.status).toBe(200);
  expect((await cmd(setup.leader, 'TASK_START', { taskId })).response.status).toBe(200);
  await withAction({ accountId: setup.leader.accountId, actingRole: 'CREW_LEADER' }, 'REPORT_DONE', async (trx) => {
    await trx.updateTable('task').set({ status: 'CONSTRUCTION_DONE' }).where('id', '=', String(taskId)).execute();
  }, { reason: 'Ghi nhận Thi công xong có mục đích cho TC-40' });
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

async function recordOutcome(
  taskId: number,
  pointId: number,
  requestType: 'BEFORE' | 'AFTER' | 'REINSPECT',
  conclusion: 'PASS' | 'FAIL',
  existingRequestId?: number,
): Promise<InspectionResult> {
  const requestId = existingRequestId ?? await createRequest(taskId, pointId, requestType);
  const criteria = await db.selectFrom('inspection_criterion').select('id')
    .where('point_id', '=', String(pointId)).orderBy('sort_order').execute();
  const deviceTime = new Date().toISOString();
  let photos: { fileKey: string; criterionId: number; takenAt: string; clientUuid: string }[] = [];

  if (conclusion === 'FAIL') {
    const photoUuid = randomUUID();
    const uploaded = await uploadPhoto(setup.qcMobile, requestId, photoUuid, deviceTime);
    expect(uploaded.response.status).toBe(200);
    expect(uploaded.body.fileKey).toBeTruthy();
    const failedCriterion = criteria[0];
    if (!failedCriterion) throw new Error('Thiếu tiêu chí kiểm có mục đích cho TC-40.');
    photos = [{ fileKey: uploaded.body.fileKey!, criterionId: Number(failedCriterion.id), takenAt: deviceTime, clientUuid: photoUuid }];
  }

  const failedCriterionId = criteria[0]?.id;
  const result = await cmd<InspectionResult>(setup.qcMobile, 'INSPECTION_RECORD', {
    requestId,
    conclusion,
    criteria: criteria.map((criterion, index) => ({
      criterionId: Number(criterion.id),
      result: conclusion === 'FAIL' && index === 0 ? 'FAIL' : 'PASS',
      ...(conclusion === 'FAIL' && index === 0 ? { defectDescription: 'Thiếu con kê góc A1' } : {}),
    })),
    photos,
    clientUuid: randomUUID(),
    deviceTime,
  });
  expect(result.response.status).toBe(200);
  if (conclusion === 'FAIL' && failedCriterionId === undefined) throw new Error('Thiếu tiêu chí Không đạt có mục đích cho TC-40.');
  return result.body;
}

async function recordDirectPass(taskId: number, pointId: number, requestId: number): Promise<void> {
  const criteria = await db.selectFrom('inspection_criterion').select('id')
    .where('point_id', '=', String(pointId)).orderBy('sort_order').execute();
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
      criterion_id: String(criterion.id),
      result: 'PASS' as const,
    }))).execute();
  });
}

async function recordFixed(taskId: number, note: string): Promise<void> {
  const result = await cmd(setup.leader, 'TASK_REPORT_FIXED', {
    taskId,
    note,
    clientUuid: randomUUID(),
    deviceTime: new Date().toISOString(),
  });
  expect(result.response.status).toBe(200);
}

async function reportFixed(taskId: number, note: string): Promise<void> {
  await recordFixed(taskId, note);
}

async function waitingReinspectionId(taskId: number): Promise<number> {
  const request = await db.selectFrom('inspection_request').select('id')
    .where('task_id', '=', String(taskId))
    .where('request_type', '=', 'REINSPECT')
    .where('status', '=', 'WAITING')
    .orderBy('id', 'desc')
    .executeTakeFirstOrThrow();
  return Number(request.id);
}

async function consecutiveFailNotices(taskId: number) {
  return db.selectFrom('notification')
    .select(['recipient_id as recipientId', 'content', 'needs_push as needsPush'])
    .where('event_code', '=', 'CONSECUTIVE_FAIL')
    .where('object_id', '=', String(taskId))
    .orderBy('created_at')
    .orderBy('id')
    .execute();
}

async function uploadPhoto(session: Session, requestId: number, clientUuid: string, deviceTime: string) {
  const form = new FormData();
  form.append('clientUuid', clientUuid);
  form.append('requestId', String(requestId));
  form.append('deviceTime', deviceTime);
  const fileBuffer = new ArrayBuffer(pngBytes.byteLength);
  new Uint8Array(fileBuffer).set(pngBytes);
  form.append('file', new File([fileBuffer], 'tc-40.png', { type: 'image/png' }));
  const response = await app.request(new Request(new URL('/api/v1/photos', 'http://localhost'), {
    method: 'POST',
    headers: { Authorization: `Bearer ${session.token}`, 'X-Channel': 'MOBILE' },
    body: form,
  }));
  const raw = await response.json() as { data?: { fileKey?: string }; fileKey?: string };
  return { response, body: { ...raw, fileKey: raw.data?.fileKey ?? raw.fileKey } };
}
