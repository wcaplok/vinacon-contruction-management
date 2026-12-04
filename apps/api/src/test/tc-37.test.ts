import type { TaskDetailDto } from '@vinacon/shared';
import { randomUUID } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../app';
import { db } from '../db/kysely';
import { withAction } from '../db/withAction';
import { remindInspection } from '../jobs/reminders';
import { cmd, expectError, login, q, useTestDatabase, type Session } from './helpers';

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
  qcPeer: Session;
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

describe('TC-37: Hàng chờ kiểm (FR-37)', () => {
  beforeAll(async () => {
    setup = await prepare(Date.now().toString().slice(-7));
  });

  it('hiển thị đủ loại yêu cầu theo thứ tự chờ, lọc theo khu vực và loại, nhắc quá ngưỡng không lặp', async () => {
    const now = new Date();
    const beforeTask = await createAcceptedTask('TC-37 Mốc trước thi công');
    const afterTask = await createDoneTask('TC-37 Mốc sau thi công');
    const reinspectTask = await createDoneTask('TC-37 Kiểm lại');
    const beforeRequestId = await createRequest(beforeTask, setup.beforePointId, 'BEFORE', new Date(now.getTime() - 30 * 60 * 60 * 1000));
    const afterRequestId = await createRequest(afterTask, setup.afterPointId, 'AFTER', new Date(now.getTime() - 10 * 60 * 60 * 1000));
    const reinspectRequestId = await createRequest(reinspectTask, setup.afterPointId, 'REINSPECT', new Date(now.getTime() - 20 * 60 * 60 * 1000));
    const onHoldTask = await createDoneTask('TC-37 Mốc tạm rời');
    const onHoldRequestId = await createRequest(onHoldTask, setup.afterPointId, 'AFTER', new Date(now.getTime() - 5 * 60 * 60 * 1000));
    expect((await cmd(setup.coordinator, 'TASK_SUSPEND', { taskId: onHoldTask, reason: 'Tạm dừng để kiểm chứng TC-37' })).response.status).toBe(200);

    const mobileQueue = await q<Array<QueueRow>>(setup.qcMobile, 'INSPECTION_QUEUE', { projectId: setup.projectId });
    expect(mobileQueue.response.status).toBe(200);
    const rows = mobileQueue.body.filter((row) => row.taskName.startsWith('TC-37 '));
    expect(rows.map((row) => row.requestType)).toEqual(['BEFORE', 'REINSPECT', 'AFTER', 'AFTER']);
    expect(rows.map((row) => row.taskName)).toEqual([
      'TC-37 Mốc trước thi công',
      'TC-37 Kiểm lại',
      'TC-37 Mốc sau thi công',
      'TC-37 Mốc tạm rời',
    ]);
    expect(rows[0]).toMatchObject({ requestId: beforeRequestId, timing: 'BEFORE', overdue: true });
    expect(rows[1]).toMatchObject({ requestId: reinspectRequestId, timing: 'AFTER', overdue: false });
    expect(rows[2]).toMatchObject({ requestId: afterRequestId, timing: 'AFTER', overdue: false });
    expect(rows[0]!.waitingHours).toBeGreaterThanOrEqual(30);
    expect(rows[1]!.waitingHours).toBeGreaterThanOrEqual(20);
    expect(rows[2]!.waitingHours).toBeGreaterThanOrEqual(10);
    expect(rows[3]).toMatchObject({ requestId: onHoldRequestId, status: 'ON_HOLD' });
    expect(Date.parse(rows[0]!.queuedAt)).toBe(new Date(now.getTime() - 30 * 60 * 60 * 1000).getTime());
    expect(rows[0]!.areaName).toBeTruthy();
    expect(rows[0]!.crewName).toBeTruthy();

    const webQueue = await q<Array<QueueRow>>(setup.qc, 'INSPECTION_QUEUE', { projectId: setup.projectId });
    expect(webQueue.response.status).toBe(200);
    expect(webQueue.body.filter((row) => row.taskName.startsWith('TC-37 ')).map((row) => row.requestId))
      .toEqual(rows.map((row) => row.requestId));
    const peerQcQueue = await q<Array<QueueRow>>(setup.qcPeer, 'INSPECTION_QUEUE', { projectId: setup.projectId });
    expect(peerQcQueue.body.filter((row) => row.taskName.startsWith('TC-37 ')).map((row) => row.requestId))
      .toEqual(rows.map((row) => row.requestId));
    const coordinatorQueue = await q<Array<QueueRow>>(setup.coordinator, 'INSPECTION_QUEUE', { projectId: setup.projectId });
    expect(coordinatorQueue.response.status).toBe(200);
    await expectError(q(setup.coordinatorMobile, 'INSPECTION_QUEUE', { projectId: setup.projectId }), 'FORBIDDEN');
    await expectError(q(setup.leader, 'INSPECTION_QUEUE', { projectId: setup.projectId }), 'FORBIDDEN');

    const beforeOnly = await q<Array<QueueRow>>(setup.qc, 'INSPECTION_QUEUE', { projectId: setup.projectId, type: 'BEFORE' });
    expect(beforeOnly.body.filter((row) => row.taskName.startsWith('TC-37 ')).map((row) => row.requestId)).toEqual([beforeRequestId]);
    const reinspectionOnly = await q<Array<QueueRow>>(setup.qc, 'INSPECTION_QUEUE', { projectId: setup.projectId, type: 'REINSPECT' });
    expect(reinspectionOnly.body.filter((row) => row.taskName.startsWith('TC-37 ')).map((row) => row.requestId)).toEqual([reinspectRequestId]);
    const beforeTiming = await q<Array<QueueRow>>(setup.qc, 'INSPECTION_QUEUE', { projectId: setup.projectId, timing: 'BEFORE' });
    expect(beforeTiming.body.filter((row) => row.taskName.startsWith('TC-37 ')).map((row) => row.requestId)).toEqual([beforeRequestId]);
    const areaOnly = await q<Array<QueueRow>>(setup.qc, 'INSPECTION_QUEUE', { projectId: setup.projectId, areaId: setup.areaId });
    expect(areaOnly.body.filter((row) => row.taskName.startsWith('TC-37 '))).toHaveLength(4);

    await cmd(setup.manager, 'THRESHOLD_UPDATE', {
      projectId: setup.projectId,
      acceptanceWaitHours: 24,
      dueSoonDays: 2,
      issueResolveHours: 24,
      reviewWaitHours: 24,
      inspectionWaitHours: 24,
      consecutiveFailLimit: 3,
    });
    expect(await remindInspection(now)).toBeGreaterThanOrEqual(1);
    const notices = await db.selectFrom('notification')
      .select(['recipient_id as recipientId', 'object_id as objectId', 'content', 'needs_push as needsPush'])
      .where('event_code', '=', 'INSPECTION_WAIT_OVERDUE')
      .where('object_id', '=', String(beforeRequestId))
      .execute();
    expect(notices).toContainEqual(expect.objectContaining({
      recipientId: String(setup.qc.accountId),
      objectId: String(beforeRequestId),
      content: expect.stringContaining('quá 24 giờ'),
      needsPush: true,
    }));
    expect(notices).toContainEqual(expect.objectContaining({
      recipientId: String(setup.coordinator.accountId),
      needsPush: false,
    }));
    const noticeCount = notices.length;
    await remindInspection(now);
    const noticesAfterRetry = await db.selectFrom('notification')
      .select('id')
      .where('event_code', '=', 'INSPECTION_WAIT_OVERDUE')
      .where('object_id', '=', String(beforeRequestId))
      .execute();
    expect(noticesAfterRetry).toHaveLength(noticeCount);
  });

  it('giữ lần kiểm và yêu cầu đã rút trong Đã xử lý, mở đúng kết quả của lần kiểm', async () => {
    const withdrawnTask = await createDoneTask('TC-37 Lịch sử Đã rút');
    const withdrawnRequestId = await createRequest(withdrawnTask, setup.afterPointId, 'AFTER', new Date());
    expect((await cmd(setup.leader, 'TASK_WITHDRAW_DONE', { taskId: withdrawnTask })).response.status).toBe(200);

    const inspectedTask = await createDoneTask('TC-37 Lịch sử Không đạt');
    const inspectedRequestId = await createRequest(inspectedTask, setup.afterPointId, 'AFTER', new Date());
    const criteria = await db.selectFrom('inspection_criterion')
      .select('id')
      .where('point_id', '=', String(setup.afterPointId))
      .orderBy('sort_order')
      .execute();
    const photoUuid = randomUUID();
    const photoTakenAt = new Date().toISOString();
    const uploaded = await uploadPhoto(setup.qcMobile, inspectedRequestId, photoUuid, photoTakenAt);
    expect(uploaded.response.status).toBe(200);
    expect(uploaded.body.fileKey).toBeTruthy();
    const recorded = await cmd<Record<string, unknown>>(setup.qcMobile, 'INSPECTION_RECORD', {
      requestId: inspectedRequestId,
      conclusion: 'FAIL',
      criteria: criteria.map((criterion, index) => ({
        criterionId: Number(criterion.id),
        result: index === 0 ? 'FAIL' : 'PASS',
        ...(index === 0 ? { defectDescription: 'Thiếu con kê góc A1' } : {}),
      })),
      photos: [{ fileKey: uploaded.body.fileKey!, criterionId: Number(criteria[0]!.id), takenAt: photoTakenAt, clientUuid: photoUuid }],
      clientUuid: randomUUID(),
      deviceTime: new Date().toISOString(),
    });
    expect(recorded.response.status).toBe(200);
    const inspectionId = Number(recorded.body.id);

    const processed = await q<Array<QueueRow>>(setup.qcMobile, 'INSPECTION_QUEUE', {
      projectId: setup.projectId,
      view: 'PROCESSED',
    });
    const historyRows = processed.body.filter((row) => [inspectedRequestId, withdrawnRequestId].includes(row.requestId));
    expect(historyRows.map((row) => row.requestId)).toEqual([inspectedRequestId, withdrawnRequestId]);
    expect(historyRows[0]).toMatchObject({
      status: 'INSPECTED',
      inspectionId,
      conclusion: 'FAIL',
      inspectorName: expect.any(String),
      recordedAt: expect.any(String),
    });
    expect(historyRows[1]).toMatchObject({ status: 'WITHDRAWN', withdrawReason: 'Tổ trưởng rút lại Thi công xong' });

    const open = await q<Array<QueueRow>>(setup.qc, 'INSPECTION_QUEUE', {
      projectId: setup.projectId,
      view: 'OPEN',
    });
    expect(open.body.some((row) => [inspectedRequestId, withdrawnRequestId].includes(row.requestId))).toBe(false);
    const all = await q<Array<QueueRow>>(setup.qc, 'INSPECTION_QUEUE', { projectId: setup.projectId, view: 'ALL' });
    const firstProcessedIndex = all.body.findIndex((row) => row.status === 'INSPECTED' || row.status === 'WITHDRAWN');
    const lastOpenIndex = all.body.reduce((last, row, index) => row.status === 'WAITING' || row.status === 'ON_HOLD' ? index : last, -1);
    expect(firstProcessedIndex).toBeGreaterThan(lastOpenIndex);

    const inspectionDetail = await q<Record<string, unknown>>(setup.qcMobile, 'INSPECTION', { inspectionId });
    expect(inspectionDetail.response.status).toBe(200);
    expect(inspectionDetail.body).toMatchObject({
      inspection: { id: inspectionId, conclusion: 'FAIL' },
      criteria: expect.arrayContaining([expect.objectContaining({ result: 'FAIL', defectDescription: 'Thiếu con kê góc A1' })]),
      photos: expect.arrayContaining([expect.objectContaining({ fileKey: uploaded.body.fileKey })]),
    });
  });
});

interface QueueRow {
  requestId: number;
  taskId: number;
  taskCode: string;
  taskName: string;
  areaCode: string;
  areaName: string;
  crewCode: string | null;
  crewName: string | null;
  pointName: string;
  timing: 'BEFORE' | 'AFTER';
  requestType: 'BEFORE' | 'AFTER' | 'REINSPECT';
  isSupplementary: boolean;
  queuedAt: string;
  waitingHours: number;
  overdue: boolean;
  status: 'WAITING' | 'ON_HOLD' | 'INSPECTED' | 'WITHDRAWN';
  closedAt: string | null;
  inspectionId: number | null;
  conclusion: 'PASS' | 'FAIL' | null;
  inspectorName: string | null;
  recordedAt: string | null;
  withdrawReason: string | null;
}

async function prepare(suffix: string): Promise<Setup> {
  const projectId = 1;
  const manager = await login('0900000002');
  const coordinator = await login('0900000003');
  const coordinatorMobile = await login('0900000003', 'Vinacon2026', 'MOBILE');
  const qc = await login('0900000005');
  const qcPeer = await login('0900000006');
  const qcMobile = await login('0900000005', 'Vinacon2026', 'MOBILE');
  const leader = await login('0900000011', 'Vinacon2026', 'MOBILE');
  const area = await db.selectFrom('area').select('id')
    .where('project_id', '=', String(projectId)).where('code', '=', 'K1').executeTakeFirstOrThrow();
  const members = await q<Array<{ memberId: number; accountId: number; role: string }>>(manager, 'PROJECT_MEMBERS', { projectId });
  const coordinatorMember = members.body.find((member) => member.accountId === coordinator.accountId && member.role === 'COORDINATOR');
  expect(coordinatorMember).toBeDefined();
  expect((await cmd(manager, 'MEMBER_SET_AREAS', { memberId: coordinatorMember!.memberId, areaIds: [Number(area.id)] })).response.status).toBe(200);
  expect((await cmd(manager, 'THRESHOLD_UPDATE', {
    projectId,
    acceptanceWaitHours: 24,
    dueSoonDays: 2,
    issueResolveHours: 24,
    reviewWaitHours: 24,
    inspectionWaitHours: 24,
    consecutiveFailLimit: 3,
    staleProgressDays: 2,
  })).response.status).toBe(200);

  const workType = await cmd<Created>(qc, 'WORK_TYPE_CREATE', {
    projectId,
    code: `TC37-${suffix}`,
    name: 'Loại công việc kiểm chứng hàng chờ kiểm',
  });
  expect(workType.response.status).toBe(200);
  const draft = await cmd<Created>(qc, 'CATALOG_DRAFT_CREATE', { workTypeId: workType.body.id });
  expect(draft.response.status).toBe(200);
  expect((await cmd(qc, 'CATALOG_DRAFT_SAVE', {
    versionId: draft.body.id,
    changeNote: 'Chuẩn bị dữ liệu có mục đích cho TC-37',
    checklistItems: [
      { group: 'SITE', content: 'Mặt bằng đã bàn giao', isMandatory: true },
      { group: 'MATERIAL', content: 'Vật liệu đúng quy cách', isMandatory: true },
      { group: 'LABOR', content: 'Tổ đã bố trí nhân lực', isMandatory: true },
      { group: 'DOCUMENT', content: 'Có bản vẽ thi công tại chỗ', isMandatory: true },
    ],
    inspectionPoints: [
      { name: 'Kiểm tra trước thi công', timing: 'BEFORE', criteria: [{ content: 'Mặt bằng đúng thiết kế' }] },
      { name: 'Kiểm tra sau thi công', timing: 'AFTER', criteria: [{ content: 'Đúng kích thước' }] },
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
    coordinatorMobile,
    qc,
    qcPeer,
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
  const taskId = created.body.id;
  expect((await cmd(setup.coordinator, 'TASK_ASSIGN', { taskIds: [taskId], crewId: setup.crewId })).response.status).toBe(200);
  expect((await cmd(setup.leader, 'TASK_ACCEPT', { taskId })).response.status).toBe(200);
  return taskId;
}

async function createDoneTask(name: string): Promise<number> {
  const taskId = await createAcceptedTask(name);
  const beforeRequestId = await createRequest(taskId, setup.beforePointId, 'BEFORE', new Date());
  await recordPassInspection(taskId, setup.beforePointId, beforeRequestId);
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
  }, { reason: 'Ghi nhận trạng thái có mục đích cho TC-37' });
  return taskId;
}

async function createRequest(
  taskId: number,
  pointId: number,
  requestType: 'BEFORE' | 'AFTER' | 'REINSPECT',
  queuedAt: Date,
): Promise<number> {
  return withAction({ accountId: setup.leader.accountId, actingRole: 'CREW_LEADER' }, 'INSPECTION_REQUEST', async (trx) => {
    const request = await trx.insertInto('inspection_request').values({
      task_id: String(taskId),
      inspection_point_id: String(pointId),
      version_id: String(setup.versionId),
      request_type: requestType,
      created_by: String(setup.leader.accountId),
      queued_at: queuedAt,
    }).returning('id').executeTakeFirstOrThrow();
    return Number(request.id);
  });
}

async function recordPassInspection(taskId: number, pointId: number, requestId: number): Promise<void> {
  const criteria = await db.selectFrom('inspection_criterion')
    .select('id')
    .where('point_id', '=', String(pointId))
    .orderBy('sort_order')
    .execute();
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
    if (criteria.length > 0) {
      await trx.insertInto('criterion_result').values(criteria.map((criterion) => ({
        inspection_id: inspection.id,
        criterion_id: criterion.id,
        result: 'PASS',
      }))).execute();
    }
  });
}

async function uploadPhoto(session: Session, requestId: number, clientUuid: string, deviceTime: string) {
  const form = new FormData();
  form.append('clientUuid', clientUuid);
  form.append('requestId', String(requestId));
  form.append('deviceTime', deviceTime);
  const fileBuffer = new ArrayBuffer(pngBytes.byteLength);
  new Uint8Array(fileBuffer).set(pngBytes);
  form.append('file', new File([fileBuffer], 'tc-37.png', { type: 'image/png' }));
  const response = await app.request(new Request(new URL('/api/v1/photos', 'http://localhost'), {
    method: 'POST',
    headers: { Authorization: `Bearer ${session.token}`, 'X-Channel': 'MOBILE' },
    body: form,
  }));
  const body = await response.json() as { fileKey?: string; data?: { fileKey?: string } };
  return { response, body: { ...body, fileKey: body.data?.fileKey ?? body.fileKey } };
}
