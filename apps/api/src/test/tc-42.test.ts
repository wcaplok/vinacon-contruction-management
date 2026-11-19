import type { Blocker, NotificationDto, TaskDetailDto } from '@vinacon/shared';
import { randomUUID } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../app';
import { db } from '../db/kysely';
import { withAction } from '../db/withAction';
import { cmd, expectError, getError, login, q, useTestDatabase, type Session } from './helpers';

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
  beforePointIds: number[];
  afterPointId: number;
}

interface ApiErrorWithBlockers {
  code: string;
  message: string;
  rule?: string;
  blockers?: Blocker[];
}

interface UploadedPhoto {
  fileKey?: string;
}

const app = createApp();
const pngBytes = Uint8Array.from(Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aN7sAAAAASUVORK5CYII=',
  'base64',
));
let setup: Setup;

describe('TC-42: Xác nhận Hoàn tất hoặc yêu cầu xem lại (FR-42)', () => {
  beforeAll(async () => {
    setup = await prepare(Date.now().toString().slice(-7));
  });

  it('42.1 chặn Xác nhận Hoàn tất khi còn vướng mắc mở và trả nơi xử lý', async () => {
    const taskId = await createReportedTask('TC-42.1 Vướng mắc chặn hoàn tất');
    const issue = await cmd<Created>(setup.leader, 'ISSUE_CREATE', {
      taskId,
      category: 'MATERIAL',
      level: 'COORDINATION',
      content: 'Thiếu con kê thép tại móng M12',
      isBlocking: true,
    });
    expect(issue.response.status).toBe(200);

    const blockers = await q<Blocker[]>(setup.coordinator, 'TASK_COMPLETE_BLOCKERS', { taskId });
    expect(blockers.response.status).toBe(200);
    expect(blockers.body).toEqual(expect.arrayContaining([
      expect.objectContaining({
        kind: 'OPEN_ISSUE',
        refId: issue.body.id,
        description: expect.stringContaining('Thiếu con kê thép tại móng M12'),
        todo: 'Xử lý và đóng vướng mắc',
        screen: 'MH-W19',
      }),
    ]));

    const detail = await q<TaskDetailDto>(setup.coordinator, 'TASK', { taskId });
    const confirm = detail.body.allowedActions.find((action) => action.action === 'CONFIRM_COMPLETE');
    expect(confirm).toMatchObject({ enabled: false, disabledReason: expect.any(String) });
    expect(confirm?.blockers.some((blocker) => blocker.refId === issue.body.id)).toBe(true);

    const blocked = await cmd(setup.coordinator, 'TASK_CONFIRM_COMPLETE', { taskId });
    expect(blocked.response.status).toBe(422);
    const error = (await getError(blocked)) as ApiErrorWithBlockers;
    expect(error).toMatchObject({ code: 'BLOCKED', rule: 'RL-17' });
    expect(error.blockers?.some((blocker) => blocker.kind === 'OPEN_ISSUE' && blocker.refId === issue.body.id)).toBe(true);
    expect((await db.selectFrom('task').select('status').where('id', '=', String(taskId)).executeTakeFirstOrThrow()).status)
      .toBe('CREW_REPORTED');
  });

  it('42.2 không cho Tổ trưởng tự xác nhận dù đồng thời là Điều phối viên', async () => {
    const existing = await db.selectFrom('project_member')
      .select('id')
      .where('project_id', '=', String(setup.projectId))
      .where('account_id', '=', String(setup.leader.accountId))
      .where('role', '=', 'COORDINATOR')
      .where('valid_to', 'is', null)
      .executeTakeFirst();
    if (!existing) {
      const member = await cmd<Created>(setup.manager, 'MEMBER_ADD', {
        projectId: setup.projectId,
        accountId: setup.leader.accountId,
        role: 'COORDINATOR',
        areaIds: [setup.areaId],
      });
      expect(member.response.status).toBe(200);
    }

    const taskId = await createReportedTask('TC-42.2 Tự xác nhận bị chặn');
    const blocked = await cmd(setup.leader, 'TASK_CONFIRM_COMPLETE', { taskId });
    expect(blocked.response.status).toBe(422);
    const error = (await getError(blocked)) as ApiErrorWithBlockers;
    expect(error).toMatchObject({ code: 'BLOCKED', rule: 'RL-05' });
    expect(error.blockers?.some((blocker) => blocker.kind === 'SELF_CONFIRM')).toBe(true);
    expect((await db.selectFrom('task').select('status').where('id', '=', String(taskId)).executeTakeFirstOrThrow()).status)
      .toBe('CREW_REPORTED');
  });

  it('42.3 yêu cầu xem lại cần lý do, trả Công việc về Đạt và lưu người xem xét', async () => {
    const taskId = await createReportedTask('TC-42.3 Yêu cầu xem lại');
    await expectError(cmd(setup.coordinator, 'TASK_REQUEST_REVISION', { taskId, reason: '   ' }), 'VALIDATION');

    const reason = 'Bổ sung phần tồn đọng đã biết trước khi gửi lại';
    const revision = await cmd<Created>(setup.coordinator, 'TASK_REQUEST_REVISION', { taskId, reason });
    expect(revision.response.status).toBe(200);
    expect(await db.selectFrom('task').select('status').where('id', '=', String(taskId)).executeTakeFirstOrThrow())
      .toMatchObject({ status: 'PASSED' });
    expect(await db.selectFrom('crew_report')
      .select(['revision_reason as revisionReason', 'reviewed_by as reviewedBy', 'reviewed_at as reviewedAt'])
      .where('task_id', '=', String(taskId)).where('submission_no', '=', 1).executeTakeFirstOrThrow())
      .toMatchObject({ revisionReason: reason, reviewedBy: String(setup.coordinator.accountId) });

    const notice = await db.selectFrom('notification').select(['event_code as eventCode', 'needs_push as needsPush'])
      .where('event_code', '=', 'REVISION_REQUESTED').where('object_id', '=', String(taskId)).executeTakeFirstOrThrow();
    expect(notice).toEqual({ eventCode: 'REVISION_REQUESTED', needsPush: true });

    const resent = await cmd(setup.leader, 'CREW_REPORT_SUBMIT', {
      taskId,
      summary: 'Đã bổ sung phần tồn đọng theo yêu cầu xem lại',
      hasBacklog: false,
    });
    expect(resent.response.status).toBe(200);
    expect((await db.selectFrom('task').select('status').where('id', '=', String(taskId)).executeTakeFirstOrThrow()).status)
      .toBe('CREW_REPORTED');
  });

  it('42.4 chỉ nhận kiểm bổ sung sau thi công; QC Không đạt chuyển Công việc sang Yêu cầu làm lại', async () => {
    const taskId = await createReportedTask('TC-42.4 Kiểm bổ sung Không đạt');
    await expectError(cmd(setup.coordinator, 'INSPECTION_REQUEST_SUPPLEMENTARY', {
      taskId,
      inspectionPointId: setup.beforePointIds[0],
      note: 'Kiểm lại trước thi công không hợp lệ',
    }), 'RULE', 'FR-42');

    const request = await cmd<Created>(setup.coordinator, 'INSPECTION_REQUEST_SUPPLEMENTARY', {
      taskId,
      inspectionPointId: setup.afterPointId,
      note: 'Kiểm lại vị trí bu lông neo sau khi phát hiện xê dịch',
    });
    expect(request.response.status).toBe(200);
    const blockers = await q<Blocker[]>(setup.coordinator, 'TASK_COMPLETE_BLOCKERS', { taskId });
    expect(blockers.body).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'SUPPLEMENTARY_REQUEST', refId: request.body.id, todo: 'Chờ QC ghi kết quả' }),
    ]));

    const inspectionRequest = await db.selectFrom('inspection_request')
      .select(['id', 'status', 'is_supplementary as isSupplementary', 'request_type as requestType'])
      .where('id', '=', String(request.body.id)).executeTakeFirstOrThrow();
    expect(inspectionRequest).toMatchObject({ status: 'WAITING', isSupplementary: true, requestType: 'AFTER' });
    const criteria = await db.selectFrom('inspection_criterion').select('id')
      .where('point_id', '=', String(setup.afterPointId)).orderBy('sort_order').execute();
    const photoUuid = randomUUID();
    const photoTakenAt = new Date().toISOString();
    const uploaded = await uploadPhoto(setup.qcMobile, Number(inspectionRequest.id), photoUuid, photoTakenAt);
    expect(uploaded.response.status).toBe(200);
    const firstCriterionId = Number(criteria[0]?.id);
    const failed = await cmd<Record<string, unknown>>(setup.qcMobile, 'INSPECTION_RECORD', {
      requestId: Number(inspectionRequest.id),
      conclusion: 'FAIL',
      remark: 'Cần căn chỉnh lại bu lông neo',
      criteria: criteria.map((criterion, index) => ({
        criterionId: Number(criterion.id),
        result: index === 0 ? 'FAIL' : 'PASS',
        ...(index === 0 ? { defectDescription: 'Bu lông neo bị xê dịch khỏi vị trí thiết kế' } : {}),
      })),
      photos: [{ fileKey: uploaded.body.fileKey, criterionId: firstCriterionId, takenAt: photoTakenAt, clientUuid: photoUuid }],
      clientUuid: randomUUID(),
      deviceTime: new Date().toISOString(),
    });
    expect(failed.response.status).toBe(200);
    expect((await db.selectFrom('task').select('status').where('id', '=', String(taskId)).executeTakeFirstOrThrow()).status)
      .toBe('REWORK_REQUIRED');
  });

  it('42.5 kiểm bổ sung Đạt gỡ mục chặn và giữ nguyên trạng thái Đã báo cáo cấp tổ', async () => {
    const taskId = await createReportedTask('TC-42.5 Kiểm bổ sung Đạt');
    const request = await cmd<Created>(setup.coordinator, 'INSPECTION_REQUEST_SUPPLEMENTARY', {
      taskId,
      inspectionPointId: setup.afterPointId,
      note: 'Xác minh lại sau thi công',
    });
    expect(request.response.status).toBe(200);
    const criteria = await db.selectFrom('inspection_criterion').select('id')
      .where('point_id', '=', String(setup.afterPointId)).orderBy('sort_order').execute();
    const recorded = await cmd(setup.qcMobile, 'INSPECTION_RECORD', {
      requestId: request.body.id,
      conclusion: 'PASS',
      criteria: criteria.map((criterion) => ({ criterionId: Number(criterion.id), result: 'PASS' })),
      photos: [],
      clientUuid: randomUUID(),
      deviceTime: new Date().toISOString(),
    });
    expect(recorded.response.status).toBe(200);
    expect((await db.selectFrom('task').select('status').where('id', '=', String(taskId)).executeTakeFirstOrThrow()).status)
      .toBe('CREW_REPORTED');
    expect((await q<Blocker[]>(setup.coordinator, 'TASK_COMPLETE_BLOCKERS', { taskId })).body)
      .not.toEqual(expect.arrayContaining([expect.objectContaining({ kind: 'SUPPLEMENTARY_REQUEST' })]));
  });

  it('42.6 hoàn tất ghi nhận báo cáo, báo Tổ và mở bắt đầu cho Công việc đủ việc tiền nhiệm', async () => {
    const taskId = await createReportedTask('TC-42.6 Công việc tiền nhiệm');
    const dependentId = await createAcceptedTask('TC-42.6 Công việc phụ thuộc', [taskId]);
    const startBlocked = await cmd(setup.leader, 'TASK_START', { taskId: dependentId });
    expect(startBlocked.response.status).toBe(422);

    const confirmed = await cmd<Created>(setup.coordinator, 'TASK_CONFIRM_COMPLETE', { taskId });
    expect(confirmed.response.status).toBe(200);
    expect((await db.selectFrom('task').select('status').where('id', '=', String(taskId)).executeTakeFirstOrThrow()).status)
      .toBe('COMPLETED');
    expect(await db.selectFrom('crew_report').select(['reviewed_by as reviewedBy', 'reviewed_at as reviewedAt'])
      .where('task_id', '=', String(taskId)).where('submission_no', '=', 1).executeTakeFirstOrThrow())
      .toMatchObject({ reviewedBy: String(setup.coordinator.accountId) });

    const taskNotice = await db.selectFrom('notification').select(['event_code as eventCode', 'needs_push as needsPush'])
      .where('event_code', '=', 'TASK_COMPLETED').where('object_id', '=', String(taskId)).executeTakeFirstOrThrow();
    expect(taskNotice).toEqual({ eventCode: 'TASK_COMPLETED', needsPush: false });
    const readyNotice = await db.selectFrom('notification').select(['event_code as eventCode', 'object_id as objectId', 'needs_push as needsPush'])
      .where('event_code', '=', 'PREDECESSORS_READY').where('object_id', '=', String(dependentId)).executeTakeFirstOrThrow();
    expect(readyNotice).toMatchObject({ eventCode: 'PREDECESSORS_READY', objectId: String(dependentId), needsPush: true });
    expect((await cmd(setup.leader, 'TASK_START', { taskId: dependentId })).response.status).toBe(200);
  });

  it('42.7 báo đúng Tổ trưởng của Công việc chờ Tiếp nhận khi đủ việc tiền nhiệm', async () => {
    const firstId = await createReportedTask('TC-42.7 Cốt thép móng M3');
    const lastId = await createReportedTask('TC-42.7 Bu lông neo móng M3');
    const dependentLeader = await login('0900000012', 'Vinacon2026', 'MOBILE');
    const { id: crewId } = await db.selectFrom('crew').select('id').where('code', '=', 'TCP-01').executeTakeFirstOrThrow();
    const dependentName = 'TC-42.7 Cốp pha móng M3';
    const dependentId = await createAssignedTask(dependentName, [firstId, lastId], Number(crewId));
    const readyNotices = db.selectFrom('notification')
      .select(['id', 'recipient_id as recipientId', 'needs_push as needsPush'])
      .where('event_code', '=', 'PREDECESSORS_READY').where('object_id', '=', String(dependentId));

    expect((await cmd(setup.coordinator, 'TASK_CONFIRM_COMPLETE', { taskId: firstId })).response.status).toBe(200);
    expect(await readyNotices.execute()).toEqual([]);

    expect((await cmd(setup.coordinator, 'TASK_CONFIRM_COMPLETE', { taskId: lastId })).response.status).toBe(200);
    expect((await db.selectFrom('task').select('status').where('id', '=', String(dependentId)).executeTakeFirstOrThrow()).status)
      .toBe('AWAITING_ACCEPTANCE');
    const notices = await readyNotices.execute();
    expect(notices).toEqual([
      { id: expect.any(String), recipientId: String(dependentLeader.accountId), needsPush: true },
    ]);

    const inbox = await q<{ items: NotificationDto[] }>(dependentLeader, 'NOTIFICATIONS', { pageSize: 20 });
    expect(inbox.response.status).toBe(200);
    expect(inbox.body.items.find((notice) => notice.id === Number(notices[0]?.id))).toMatchObject({
      content: expect.stringContaining(`${dependentName} đã Hoàn tất đủ`),
      target: { screen: 'MH-M02', params: { taskId: dependentId } },
    });
  });

  it('42.8 báo một lần khi hai việc tiền nhiệm được xác nhận Hoàn tất đồng thời', async () => {
    const firstId = await createReportedTask('TC-42.8 Cốt thép móng M4');
    const secondId = await createReportedTask('TC-42.8 Bu lông neo móng M4');
    const dependentId = await createAssignedTask('TC-42.8 Cốp pha móng M4', [firstId, secondId], setup.crewId);

    const confirmations = await Promise.all([firstId, secondId].map((taskId) =>
      cmd(setup.coordinator, 'TASK_CONFIRM_COMPLETE', { taskId })));
    expect(confirmations.map(({ response }) => response.status)).toEqual([200, 200]);

    const recipients = await db.selectFrom('notification').select('recipient_id as recipientId')
      .where('event_code', '=', 'PREDECESSORS_READY').where('object_id', '=', String(dependentId)).execute();
    expect(recipients).toEqual([{ recipientId: String(setup.leader.accountId) }]);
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
    code: `TC42-${suffix}`,
    name: 'Loại Công việc kiểm chứng FR-42',
  });
  expect(workType.response.status).toBe(200);
  const draft = await cmd<Created>(qc, 'CATALOG_DRAFT_CREATE', { workTypeId: workType.body.id });
  expect(draft.response.status).toBe(200);
  const saved = await cmd(qc, 'CATALOG_DRAFT_SAVE', {
    versionId: draft.body.id,
    changeNote: 'Chuẩn bị mốc kiểm và checklist có mục đích cho TC-42',
    checklistItems: [
      { group: 'SITE', content: 'Mặt bằng đã bàn giao', isMandatory: true },
      { group: 'MATERIAL', content: 'Vật liệu đúng quy cách', isMandatory: true },
      { group: 'LABOR', content: 'Tổ đã bố trí nhân lực', isMandatory: true },
      { group: 'DOCUMENT', content: 'Có bản vẽ thi công tại chỗ', isMandatory: true },
    ],
    inspectionPoints: [
      { name: 'Kiểm tra trước thi công', timing: 'BEFORE', criteria: [
        { content: 'Mặt bằng đúng thiết kế', methodTolerance: 'Đối chiếu bản vẽ hiệu lực' },
      ] },
      { name: 'Kiểm tra sau thi công', timing: 'AFTER', criteria: [
        { content: 'Đúng kích thước', methodTolerance: 'Đo tại ba vị trí' },
      ] },
    ],
  });
  expect(saved.response.status).toBe(200);
  expect((await cmd(qc, 'CATALOG_SUBMIT', { versionId: draft.body.id })).response.status).toBe(200);
  expect((await cmd(manager, 'CATALOG_ISSUE', { versionId: draft.body.id })).response.status).toBe(200);
  const crew = await db.selectFrom('project_crew as projectCrew')
    .innerJoin('crew', 'crew.id', 'projectCrew.crew_id')
    .innerJoin('crew_member as member', (join) => join.onRef('member.crew_id', '=', 'crew.id')
      .on('member.role', '=', 'LEADER').on('member.valid_to', 'is', null))
    .select(['crew.id as crewId'])
    .where('projectCrew.project_id', '=', String(projectId))
    .where('projectCrew.left_on', 'is', null)
    .where('crew.status', '=', 'ACTIVE')
    .where('member.account_id', '=', String(leader.accountId))
    .executeTakeFirstOrThrow();
  const points = await db.selectFrom('inspection_point').select(['id', 'timing'])
    .where('version_id', '=', String(draft.body.id)).orderBy('id').execute();
  const beforePointIds = points.filter((point) => point.timing === 'BEFORE').map((point) => Number(point.id));
  const afterPointId = points.find((point) => point.timing === 'AFTER')?.id;
  if (afterPointId === undefined) throw new Error('TC-42 cần mốc kiểm sau thi công.');
  return {
    projectId,
    areaId: Number(area.id),
    crewId: Number(crew.crewId),
    manager,
    coordinator,
    qc,
    qcMobile,
    leader,
    workTypeId: workType.body.id,
    versionId: draft.body.id,
    beforePointIds,
    afterPointId: Number(afterPointId),
  };
}

async function createReportedTask(name: string, predecessorIds: number[] = []): Promise<number> {
  const taskId = await createAcceptedTask(name, predecessorIds);
  const deviceTime = new Date().toISOString();
  expect((await cmd(setup.leader, 'TASK_START', { taskId })).response.status).toBe(200);
  expect((await cmd(setup.leader, 'PROGRESS_UPDATE', {
    taskId,
    step: 'P75',
    quantityToday: 4.2,
    clientUuid: randomUUID(),
    deviceTime,
  })).response.status).toBe(200);
  expect((await cmd(setup.leader, 'TASK_REPORT_DONE', {
    taskId,
    clientUuid: randomUUID(),
    deviceTime,
  })).response.status).toBe(200);
  const request = await db.selectFrom('inspection_request').select('id')
    .where('task_id', '=', String(taskId))
    .where('inspection_point_id', '=', String(setup.afterPointId))
    .where('status', '=', 'WAITING')
    .orderBy('id', 'desc')
    .executeTakeFirstOrThrow();
  await recordPass(taskId, setup.afterPointId, Number(request.id));
  expect((await cmd(setup.leader, 'CREW_REPORT_SUBMIT', {
    taskId,
    summary: 'Đã thi công đạt yêu cầu, không còn tồn đọng đã biết; khối lượng 4,2/4,2 tấn',
    hasBacklog: false,
  })).response.status).toBe(200);
  return taskId;
}

async function createAssignedTask(name: string, predecessorIds: number[], crewId: number): Promise<number> {
  const created = await cmd<Created>(setup.coordinator, 'TASK_CREATE', {
    projectId: setup.projectId,
    areaId: setup.areaId,
    workTypeId: setup.workTypeId,
    name,
    plannedStartDate: '2026-11-02',
    dueDate: '2026-11-06',
    plannedQuantity: 4.2,
    unit: 'tấn',
    predecessorIds,
  });
  expect(created.response.status).toBe(200);
  const taskId = created.body.id;
  expect((await cmd(setup.coordinator, 'TASK_ASSIGN', { taskIds: [taskId], crewId })).response.status).toBe(200);
  return taskId;
}

async function createAcceptedTask(name: string, predecessorIds: number[] = []): Promise<number> {
  const taskId = await createAssignedTask(name, predecessorIds, setup.crewId);
  expect((await cmd(setup.leader, 'TASK_ACCEPT', { taskId })).response.status).toBe(200);

  for (const pointId of setup.beforePointIds) {
    const requestId = await createRequest(taskId, pointId, 'BEFORE');
    await recordPass(taskId, pointId, requestId);
  }
  const task = await q<TaskDetailDto>(setup.leader, 'TASK', { taskId });
  expect(task.response.status).toBe(200);
  expect((await cmd(setup.leader, 'CHECKLIST_SAVE', {
    taskId,
    items: task.body.checklist.filter((item) => item.isMandatory)
      .map((item) => ({ checklistItemId: item.itemId, result: 'PASS' })),
  })).response.status).toBe(200);
  return taskId;
}

async function createRequest(taskId: number, pointId: number, requestType: 'BEFORE' | 'AFTER'): Promise<number> {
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

async function recordPass(taskId: number, pointId: number, requestId: number): Promise<void> {
  const criteria = await db.selectFrom('inspection_criterion').select('id')
    .where('point_id', '=', String(pointId)).orderBy('sort_order').execute();
  const result = await cmd(setup.qcMobile, 'INSPECTION_RECORD', {
    requestId,
    conclusion: 'PASS',
    criteria: criteria.map((criterion) => ({ criterionId: Number(criterion.id), result: 'PASS' })),
    photos: [],
    clientUuid: randomUUID(),
    deviceTime: new Date().toISOString(),
  });
  expect(result.response.status).toBe(200);
  expect((await db.selectFrom('inspection').select('id').where('task_id', '=', String(taskId)).execute()).length)
    .toBeGreaterThan(0);
}

async function uploadPhoto(session: Session, requestId: number, clientUuid: string, deviceTime: string) {
  const form = new FormData();
  form.append('clientUuid', clientUuid);
  form.append('requestId', String(requestId));
  form.append('deviceTime', deviceTime);
  const fileBuffer = new ArrayBuffer(pngBytes.byteLength);
  new Uint8Array(fileBuffer).set(pngBytes);
  form.append('file', new File([fileBuffer], 'tc-42.png', { type: 'image/png' }));
  const response = await app.request(new Request(new URL('/api/v1/photos', 'http://localhost'), {
    method: 'POST',
    headers: { Authorization: `Bearer ${session.token}`, 'X-Channel': 'MOBILE' },
    body: form,
  }));
  const body = await response.json() as { data?: UploadedPhoto; fileKey?: string };
  return { response, body: { ...body, fileKey: body.data?.fileKey ?? body.fileKey } };
}
