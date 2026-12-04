import { REOPEN_REASON_LABEL, type TaskDetailDto } from '@vinacon/shared';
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
  leaderAccountId: number;
  manager: Session;
  coordinator: Session;
  qc: Session;
  qcMobile: Session;
  leader: Session;
  coordinatorAssignments: Array<{ memberId: number; areaIds: number[] }>;
  workTypeId: number;
  versionId: number;
  beforePointIds: number[];
  afterPointIds: number[];
}

interface Notice {
  recipientId: string;
  needsPush: boolean;
}

interface UploadedPhoto {
  fileKey?: string;
  data?: { fileKey?: string };
}

const app = createApp();
const pngBytes = Uint8Array.from(Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aN7sAAAAASUVORK5CYII=',
  'base64',
));
let setup: Setup;

describe('TC-43: Mở lại Công việc đã Hoàn tất (FR-43)', () => {
  beforeAll(async () => {
    setup = await prepare(Date.now().toString().slice(-7));
  });

  it('43.1 chỉ Quản lý dự án mở lại; lý do và Điều phối viên khu vực là bắt buộc', async () => {
    const taskId = await createCompletedTask('TC-43.1 Kiểm quyền và điều kiện mở lại');
    const reason = 'Kết quả thí nghiệm không đạt';

    await expectError(cmd(setup.coordinator, 'TASK_REOPEN', { taskId, reasonType: 'OTHER', description: reason }), 'FORBIDDEN');
    await expectError(cmd(setup.leader, 'TASK_REOPEN', { taskId, reasonType: 'OTHER', description: reason }), 'FORBIDDEN');
    await expectError(cmd(setup.manager, 'TASK_REOPEN', { taskId, reasonType: 'OTHER', description: '   ' }), 'VALIDATION');

    const before = await q<TaskDetailDto>(setup.manager, 'TASK', { taskId });
    expect(before.body.allowedActions.find((action) => action.action === 'REOPEN')).toMatchObject({ enabled: true });

    await setCoordinatorAreas(setup.coordinatorAssignments.map(({ memberId, areaIds }) => ({
      memberId,
      areaIds: areaIds.filter((areaId) => areaId !== setup.areaId),
    })));
    try {
      const withoutCoordinator = await q<TaskDetailDto>(setup.manager, 'TASK', { taskId });
      expect(withoutCoordinator.body.allowedActions.find((action) => action.action === 'REOPEN')).toMatchObject({
        enabled: false,
        disabledReason: 'Khu vực không còn Điều phối viên phụ trách; hãy phân người phụ trách trước.',
      });
      await expectError(cmd(setup.manager, 'TASK_REOPEN', { taskId, reasonType: 'OTHER', description: reason }), 'RULE', 'FR-43');
    } finally {
      await setCoordinatorAreas(setup.coordinatorAssignments);
    }
  });

  it('43.2 xếp mọi mốc vào Kiểm lại, giữ lịch sử và chỉ chuyển Đạt sau khi mọi mốc đã Đạt', async () => {
    const taskId = await createAcceptedTask('TC-43.2 Công việc tiền nhiệm');
    await completeAcceptedTask(taskId);

    const inspectionCountBefore = await db.selectFrom('inspection').select('id').where('task_id', '=', String(taskId)).execute();
    const reportCountBefore = await db.selectFrom('crew_report').select('id').where('task_id', '=', String(taskId)).execute();
    const description = 'Mẫu nén bê tông 28 ngày không đạt';
    const reopened = await cmd<Created>(setup.manager, 'TASK_REOPEN', { taskId, reasonType: 'LAB_FAILED', description });
    expect(reopened.response.status).toBe(200);
    expect(reopened.body).toMatchObject({ ok: true, id: taskId, status: 'CONSTRUCTION_DONE' });

    const history = await db.selectFrom('task_status_history')
      .select(['action', 'from_status as fromStatus', 'to_status as toStatus', 'reason'])
      .where('task_id', '=', String(taskId)).where('action', '=', 'REOPEN').executeTakeFirstOrThrow();
    expect(history).toEqual({
      action: 'REOPEN',
      fromStatus: 'COMPLETED',
      toStatus: 'CONSTRUCTION_DONE',
      reason: `${REOPEN_REASON_LABEL.LAB_FAILED}: ${description}`,
    });
    const timeline = await q<Array<{ kind: string; title: string; reason: string | null }>>(setup.manager, 'TASK_TIMELINE', { taskId });
    expect(timeline.body).toContainEqual(expect.objectContaining({
      kind: 'STATUS',
      title: 'Mở lại · Hoàn tất → Thi công xong',
      reason: `${REOPEN_REASON_LABEL.LAB_FAILED}: ${description}`,
    }));
    expect((await db.selectFrom('task').select('status').where('id', '=', String(taskId)).executeTakeFirstOrThrow()).status)
      .toBe('CONSTRUCTION_DONE');
    expect((await db.selectFrom('crew_assignment').select('crew_id').where('task_id', '=', String(taskId)).where('revoked_at', 'is', null).executeTakeFirstOrThrow()).crew_id)
      .toBe(String(setup.crewId));
    expect(await db.selectFrom('inspection').select('id').where('task_id', '=', String(taskId)).execute()).toHaveLength(inspectionCountBefore.length);
    expect(await db.selectFrom('crew_report').select('id').where('task_id', '=', String(taskId)).execute()).toHaveLength(reportCountBefore.length);

    const reinspectionRequests = await db.selectFrom('inspection_request')
      .select(['id', 'inspection_point_id as inspectionPointId', 'request_type as requestType', 'is_supplementary as isSupplementary', 'status'])
      .where('task_id', '=', String(taskId)).where('request_type', '=', 'REINSPECT').orderBy('inspection_point_id').execute();
    expect(reinspectionRequests).toHaveLength(setup.afterPointIds.length);
    expect(reinspectionRequests).toEqual(expect.arrayContaining(setup.afterPointIds.map((pointId) => expect.objectContaining({
      inspectionPointId: String(pointId), requestType: 'REINSPECT', isSupplementary: false, status: 'WAITING',
    }))));
    await expectError(cmd(setup.leader, 'TASK_WITHDRAW_DONE', { taskId }), 'RULE');

    for (const [index, request] of reinspectionRequests.entries()) {
      await recordInspection(taskId, Number(request.id), Number(request.inspectionPointId), 'PASS');
      const status = (await db.selectFrom('task').select('status').where('id', '=', String(taskId)).executeTakeFirstOrThrow()).status;
      expect(status).toBe(index === reinspectionRequests.length - 1 ? 'PASSED' : 'CONSTRUCTION_DONE');
    }
    expect((await cmd(setup.leader, 'CREW_REPORT_SUBMIT', {
      taskId,
      summary: 'Đã kiểm lại đạt yêu cầu; khối lượng 4,2/4,2 tấn',
      hasBacklog: false,
    })).response.status).toBe(200);
    expect((await cmd(setup.coordinator, 'TASK_CONFIRM_COMPLETE', { taskId })).response.status).toBe(200);
  });

  it('43.3 mở lại chặn lại việc phụ thuộc dù đã duyệt ngoại lệ; việc đã bắt đầu giữ nguyên', async () => {
    const taskId = await createAcceptedTask('TC-43.3 Công việc tiền nhiệm');
    const waitingDependentId = await createAcceptedTask('TC-43.3 Công việc phụ thuộc chưa bắt đầu', [taskId]);
    const startedDependentId = await createAcceptedTask('TC-43.3 Công việc phụ thuộc đã bắt đầu', [taskId]);
    await reportAcceptedTaskDone(taskId);

    const exceptionIds: number[] = [];
    for (const dependentId of [waitingDependentId, startedDependentId]) {
      const request = await cmd<Created>(setup.leader, 'EXCEPTION_REQUEST', {
        taskId: dependentId,
        predecessorTaskIds: [taskId],
        reason: 'Xin làm gối đầu trước khi Công việc tiền nhiệm được kiểm lại',
        risk: 'Có thể phải điều chỉnh kế hoạch nếu kết quả kiểm không đạt',
        mitigation: 'Theo dõi tiến độ và dừng khi Điều phối viên yêu cầu',
      });
      expect(request.response.status).toBe(200);
      exceptionIds.push(request.body.id);
    }
    for (const exceptionId of exceptionIds) {
      expect((await cmd(setup.manager, 'EXCEPTION_DECIDE', {
        exceptionId, approve: true, note: 'Đồng ý làm gối đầu trong khi chờ kiểm',
      })).response.status).toBe(200);
    }
    const priorBlockers = await q<Array<{ kind: string; refId: number | null }>>(setup.coordinator, 'TASK_START_BLOCKERS', { taskId: waitingDependentId });
    expect(priorBlockers.body).not.toEqual(expect.arrayContaining([expect.objectContaining({ kind: 'PREDECESSOR', refId: taskId })]));
    expect((await cmd(setup.leader, 'TASK_START', { taskId: startedDependentId })).response.status).toBe(200);

    await finishReportedTask(taskId);
    expect((await db.selectFrom('task').select('status').where('id', '=', String(taskId)).executeTakeFirstOrThrow()).status).toBe('COMPLETED');
    expect((await cmd(setup.manager, 'TASK_REOPEN', {
      taskId, reasonType: 'LAB_FAILED', description: 'Mở lại để kiểm chứng việc phụ thuộc đã được miễn trước đó',
    })).response.status).toBe(200);

    const blockers = await q<Array<{ kind: string; refId: number | null }>>(setup.coordinator, 'TASK_START_BLOCKERS', { taskId: waitingDependentId });
    expect(blockers.body).toEqual(expect.arrayContaining([expect.objectContaining({ kind: 'PREDECESSOR', refId: taskId })]));
    await expectError(cmd(setup.leader, 'TASK_START', { taskId: waitingDependentId }), 'BLOCKED');
    expect((await db.selectFrom('task').select('status').where('id', '=', String(startedDependentId)).executeTakeFirstOrThrow()).status)
      .toBe('IN_PROGRESS');

    const notices = await db.selectFrom('notification')
      .select(['recipient_id as recipientId', 'needs_push as needsPush'])
      .where('event_code', '=', 'TASK_REOPENED').where('object_id', '=', String(taskId)).execute();
    const recipientIds = new Set(notices.map((notice: Notice) => Number(notice.recipientId)));
    expect([...recipientIds]).toContain(setup.coordinator.accountId);
    expect(notices.every((notice: Notice) => notice.needsPush)).toBe(true);
    expect((await cmd(setup.manager, 'TASK_CANCEL', { taskId: waitingDependentId, reason: 'Thu dọn dữ liệu kiểm chứng TC-43.3' })).response.status).toBe(200);
    expect((await cmd(setup.manager, 'TASK_CANCEL', { taskId: startedDependentId, reason: 'Thu dọn dữ liệu kiểm chứng TC-43.3' })).response.status).toBe(200);
    for (const request of await listReinspectionRequests(taskId)) {
      await recordInspection(taskId, Number(request.id), Number(request.inspectionPointId), 'PASS');
    }
    expect((await cmd(setup.leader, 'CREW_REPORT_SUBMIT', {
      taskId, summary: 'Đã kiểm lại đạt yêu cầu để kết thúc TC-43.3', hasBacklog: false,
    })).response.status).toBe(200);
    expect((await cmd(setup.coordinator, 'TASK_CONFIRM_COMPLETE', { taskId })).response.status).toBe(200);
  });

  it('43.4 mở lại khi Tổ cũ đã rút; Không đạt giao được Tổ khác, Đạt cho phép gửi báo cáo thay', async () => {
    const failedTaskId = await createCompletedTask('TC-43.4 Tổ cũ rút, kiểm lại Không đạt');
    const passedTaskId = await createCompletedTask('TC-43.4 Tổ cũ rút, kiểm lại Đạt');
    const projectCrew = await db.selectFrom('project_crew').select('id')
      .where('project_id', '=', String(setup.projectId)).where('crew_id', '=', String(setup.crewId))
      .where('left_on', 'is', null).executeTakeFirstOrThrow();
    expect((await cmd(setup.manager, 'PROJECT_CREW_REMOVE', {
      projectCrewId: Number(projectCrew.id),
      reason: 'Tổ hoàn tất phạm vi và rút khỏi dự án theo TC-43',
    })).response.status).toBe(200);

    const crews = await q<Array<{ crewId: number; status: string; leaderName: string | null }>>(setup.coordinator, 'CREW_LOAD', {
      projectId: setup.projectId, from: '2026-11-02', to: '2026-11-06', workTypeId: setup.workTypeId,
    });
    const replacement = crews.body.find((crew) => crew.crewId !== setup.crewId && crew.status === 'ACTIVE' && crew.leaderName !== null);
    expect(replacement).toBeDefined();

    await reopenTask(failedTaskId, 'LAB_FAILED', 'Mẫu kiểm chứng không đạt');
    const failureRequests = await listReinspectionRequests(failedTaskId);
    const notices = await db.selectFrom('notification').select('recipient_id as recipientId')
      .where('event_code', '=', 'TASK_REOPENED').where('object_id', '=', String(failedTaskId)).execute();
    const recipientIds = notices.map((notice) => Number(notice.recipientId));
    expect(recipientIds).toContain(setup.coordinator.accountId);
    expect(recipientIds).toContain(setup.qc.accountId);
    expect(recipientIds).not.toContain(setup.leaderAccountId);

    await recordInspection(failedTaskId, Number(failureRequests[0]!.id), Number(failureRequests[0]!.inspectionPointId), 'FAIL');
    expect((await db.selectFrom('task').select('status').where('id', '=', String(failedTaskId)).executeTakeFirstOrThrow()).status)
      .toBe('REWORK_REQUIRED');
    expect((await cmd(setup.coordinator, 'TASK_REVOKE', {
      taskId: failedTaskId,
      reason: 'Tổ cũ đã rút khỏi dự án; giao Tổ đang hoạt động khắc phục',
      newCrewId: replacement!.crewId,
    })).response.status).toBe(200);
    expect((await db.selectFrom('task').select('status').where('id', '=', String(failedTaskId)).executeTakeFirstOrThrow()).status)
      .toBe('AWAITING_ACCEPTANCE');

    await reopenTask(passedTaskId, 'LATE_DEFECT', 'Phát hiện muộn cần xác nhận lại');
    const passRequests = await listReinspectionRequests(passedTaskId);
    for (const request of passRequests) {
      await recordInspection(passedTaskId, Number(request.id), Number(request.inspectionPointId), 'PASS');
    }
    expect((await db.selectFrom('task').select('status').where('id', '=', String(passedTaskId)).executeTakeFirstOrThrow()).status)
      .toBe('PASSED');
    const proxyReport = await cmd<Created>(setup.coordinator, 'CREW_REPORT_SUBMIT', {
      taskId: passedTaskId,
      summary: 'QC kiểm lại đạt; Điều phối viên gửi báo cáo thay cho Tổ đã rút',
      hasBacklog: false,
      proxyReason: 'Tổ cũ đã rút khỏi dự án',
    });
    expect(proxyReport.response.status).toBe(200);
    expect(await db.selectFrom('crew_report').select(['is_proxy as isProxy', 'proxy_reason as proxyReason'])
      .where('task_id', '=', String(passedTaskId)).orderBy('submission_no', 'desc').executeTakeFirstOrThrow())
      .toMatchObject({ isProxy: true, proxyReason: 'Tổ cũ đã rút khỏi dự án' });
    expect((await cmd(setup.coordinator, 'TASK_CONFIRM_COMPLETE', { taskId: passedTaskId })).response.status).toBe(200);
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
  const areaId = Number(area.id);
  const members = await q<Array<{ memberId: number; accountId: number; role: string; areaIds: number[] }>>(manager, 'PROJECT_MEMBERS', { projectId });
  const coordinatorAssignments = members.body.filter((member) => member.role === 'COORDINATOR')
    .map((member) => ({ memberId: member.memberId, areaIds: [...new Set([...member.areaIds, areaId])] }));
  for (const assignment of coordinatorAssignments) {
    expect((await cmd(manager, 'MEMBER_SET_AREAS', assignment)).response.status).toBe(200);
  }
  const coordinatorMember = members.body.find((member) => member.accountId === coordinator.accountId && member.role === 'COORDINATOR');
  expect(coordinatorMember).toBeDefined();

  const workType = await cmd<Created>(qc, 'WORK_TYPE_CREATE', {
    projectId,
    code: `TC43-${suffix}`,
    name: 'Loại Công việc kiểm chứng mở lại',
  });
  expect(workType.response.status).toBe(200);
  const draft = await cmd<Created>(qc, 'CATALOG_DRAFT_CREATE', { workTypeId: workType.body.id });
  expect(draft.response.status).toBe(200);
  const saved = await cmd(qc, 'CATALOG_DRAFT_SAVE', {
    versionId: draft.body.id,
    changeNote: 'Chuẩn bị hai mốc sau thi công để kiểm chứng FR-43',
    checklistItems: [
      { group: 'SITE', content: 'Mặt bằng đã bàn giao', isMandatory: true },
      { group: 'MATERIAL', content: 'Vật liệu đúng quy cách', isMandatory: true },
      { group: 'LABOR', content: 'Tổ đã bố trí nhân lực', isMandatory: true },
      { group: 'DOCUMENT', content: 'Có bản vẽ thi công tại chỗ', isMandatory: true },
    ],
    inspectionPoints: [
      { name: 'Kiểm tra trước thi công', timing: 'BEFORE', criteria: [{ content: 'Mặt bằng đúng thiết kế' }] },
      { name: 'Kiểm tra sau thi công A', timing: 'AFTER', criteria: [{ content: 'Đúng kích thước' }] },
      { name: 'Kiểm tra sau thi công B', timing: 'AFTER', criteria: [{ content: 'Đạt cường độ yêu cầu' }] },
    ],
  });
  expect(saved.response.status).toBe(200);
  expect((await cmd(qc, 'CATALOG_SUBMIT', { versionId: draft.body.id })).response.status).toBe(200);
  expect((await cmd(manager, 'CATALOG_ISSUE', { versionId: draft.body.id })).response.status).toBe(200);

  const crew = await db.selectFrom('project_crew as projectCrew')
    .innerJoin('crew', 'crew.id', 'projectCrew.crew_id')
    .innerJoin('crew_member as member', (join) => join.onRef('member.crew_id', '=', 'crew.id')
      .on('member.role', '=', 'LEADER').on('member.valid_to', 'is', null))
    .select(['crew.id as crewId', 'member.account_id as leaderAccountId'])
    .where('projectCrew.project_id', '=', String(projectId)).where('projectCrew.left_on', 'is', null)
    .where('crew.status', '=', 'ACTIVE').where('member.account_id', '=', String(leader.accountId))
    .executeTakeFirstOrThrow();
  const points = await db.selectFrom('inspection_point').select(['id', 'timing'])
    .where('version_id', '=', String(draft.body.id)).orderBy('id').execute();

  return {
    projectId,
    areaId,
    crewId: Number(crew.crewId),
    leaderAccountId: Number(crew.leaderAccountId),
    manager,
    coordinator,
    qc,
    qcMobile,
    leader,
    coordinatorAssignments,
    workTypeId: workType.body.id,
    versionId: draft.body.id,
    beforePointIds: points.filter((point) => point.timing === 'BEFORE').map((point) => Number(point.id)),
    afterPointIds: points.filter((point) => point.timing === 'AFTER').map((point) => Number(point.id)),
  };
}

async function createAcceptedTask(name: string, predecessorIds: number[] = []): Promise<number> {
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
  expect((await cmd(setup.coordinator, 'TASK_ASSIGN', { taskIds: [taskId], crewId: setup.crewId })).response.status).toBe(200);
  expect((await cmd(setup.leader, 'TASK_ACCEPT', { taskId })).response.status).toBe(200);

  for (const pointId of setup.beforePointIds) {
    const requestId = await createInspectionRequest(taskId, pointId, 'BEFORE');
    await recordInspection(taskId, requestId, pointId, 'PASS');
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

async function completeAcceptedTask(taskId: number): Promise<void> {
  await reportAcceptedTaskDone(taskId);
  await finishReportedTask(taskId);
}

async function reportAcceptedTaskDone(taskId: number): Promise<void> {
  const deviceTime = new Date().toISOString();
  expect((await cmd(setup.leader, 'TASK_START', { taskId })).response.status).toBe(200);
  expect((await cmd(setup.leader, 'PROGRESS_UPDATE', {
    taskId, step: 'P75', quantityToday: 4.2, clientUuid: randomUUID(), deviceTime,
  })).response.status).toBe(200);
  expect((await cmd(setup.leader, 'TASK_REPORT_DONE', {
    taskId, clientUuid: randomUUID(), deviceTime,
  })).response.status).toBe(200);
}

async function finishReportedTask(taskId: number): Promise<void> {
  const requests = await db.selectFrom('inspection_request')
    .select(['id', 'inspection_point_id as inspectionPointId'])
    .where('task_id', '=', String(taskId)).where('status', '=', 'WAITING')
    .where('request_type', '=', 'AFTER').orderBy('inspection_point_id').execute();
  expect(requests).toHaveLength(setup.afterPointIds.length);
  for (const request of requests) {
    await recordInspection(taskId, Number(request.id), Number(request.inspectionPointId), 'PASS');
  }
  expect((await cmd(setup.leader, 'CREW_REPORT_SUBMIT', {
    taskId, summary: 'Đã thi công đạt yêu cầu; khối lượng 4,2/4,2 tấn', hasBacklog: false,
  })).response.status).toBe(200);
  expect((await cmd(setup.coordinator, 'TASK_CONFIRM_COMPLETE', { taskId })).response.status).toBe(200);
}

async function createCompletedTask(name: string): Promise<number> {
  const taskId = await createAcceptedTask(name);
  await completeAcceptedTask(taskId);
  return taskId;
}

async function createInspectionRequest(taskId: number, pointId: number, requestType: 'BEFORE' | 'AFTER'): Promise<number> {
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

async function recordInspection(
  taskId: number,
  requestId: number,
  pointId: number,
  conclusion: 'PASS' | 'FAIL',
): Promise<void> {
  const criteria = await db.selectFrom('inspection_criterion').select('id')
    .where('point_id', '=', String(pointId)).orderBy('sort_order').execute();
  const clientUuid = randomUUID();
  const deviceTime = new Date().toISOString();
  const firstCriterionId = Number(criteria[0]?.id);
  const photos = conclusion === 'FAIL'
    ? [{ fileKey: await uploadPhoto(setup.qcMobile, requestId, clientUuid, deviceTime), criterionId: firstCriterionId, takenAt: deviceTime, clientUuid }]
    : [];
  const result = await cmd(setup.qcMobile, 'INSPECTION_RECORD', {
    requestId,
    conclusion,
    ...(conclusion === 'FAIL' ? { remark: 'Kết quả kiểm lại không đạt yêu cầu.' } : {}),
    criteria: criteria.map((criterion, index) => ({
      criterionId: Number(criterion.id),
      result: conclusion === 'FAIL' && index === 0 ? 'FAIL' : 'PASS',
      ...(conclusion === 'FAIL' && index === 0 ? { defectDescription: 'Mẫu thử không đạt cường độ yêu cầu.' } : {}),
    })),
    photos,
    clientUuid: randomUUID(),
    deviceTime,
  });
  expect(result.response.status).toBe(200);
}

async function uploadPhoto(session: Session, requestId: number, clientUuid: string, deviceTime: string): Promise<string> {
  const form = new FormData();
  form.append('clientUuid', clientUuid);
  form.append('requestId', String(requestId));
  form.append('deviceTime', deviceTime);
  const fileBuffer = new ArrayBuffer(pngBytes.byteLength);
  new Uint8Array(fileBuffer).set(pngBytes);
  form.append('file', new File([fileBuffer], 'tc-43.png', { type: 'image/png' }));
  const response = await app.request(new Request(new URL('/api/v1/photos', 'http://localhost'), {
    method: 'POST',
    headers: { Authorization: `Bearer ${session.token}`, 'X-Channel': 'MOBILE' },
    body: form,
  }));
  const body = await response.json() as UploadedPhoto;
  const fileKey = body.data?.fileKey ?? body.fileKey;
  expect(response.status).toBe(200);
  expect(fileKey).toBeTruthy();
  return fileKey!;
}

async function reopenTask(taskId: number, reasonType: 'LATE_DEFECT' | 'LAB_FAILED' | 'OTHER', description: string): Promise<void> {
  const result = await cmd(setup.manager, 'TASK_REOPEN', { taskId, reasonType, description });
  expect(result.response.status).toBe(200);
}

async function listReinspectionRequests(taskId: number) {
  return db.selectFrom('inspection_request')
    .select(['id', 'inspection_point_id as inspectionPointId'])
    .where('task_id', '=', String(taskId)).where('request_type', '=', 'REINSPECT')
    .where('status', '=', 'WAITING').orderBy('inspection_point_id').execute();
}

async function setCoordinatorAreas(assignments: Array<{ memberId: number; areaIds: number[] }>): Promise<void> {
  for (const assignment of assignments) {
    expect((await cmd(setup.manager, 'MEMBER_SET_AREAS', assignment)).response.status).toBe(200);
  }
}
