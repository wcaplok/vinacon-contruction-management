import type { Blocker, TaskCardDto, TaskDetailDto } from '@vinacon/shared';
import { describe, expect, it } from 'vitest';
import { db } from '../db/kysely';
import { setAction, withAction } from '../db/withAction';
import { cmd, expectError, login, q, useTestDatabase, type Session } from './helpers';

useTestDatabase();

interface ProjectMember {
  memberId: number;
  accountId: number;
  role: string;
  areaIds: number[];
}

interface Created {
  ok: true;
  id: number;
}

interface ExceptionItem {
  kind: 'CHECKLIST' | 'PREDECESSOR';
  refId: number;
  description: string;
}

interface ExceptionRow {
  id: number;
  taskId: number;
  taskCode: string;
  taskName: string;
  areaCode: string;
  areaName: string;
  crewName: string;
  requestedByName: string;
  requestedAt: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'WITHDRAWN' | 'EXPIRED';
  reason: string;
  risk: string;
  mitigation: string;
  decidedByName: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
  items: ExceptionItem[];
  stillBlocking: Blocker[];
}

interface Setup {
  projectId: number;
  areaId: number;
  otherAreaId: number;
  crewId: number;
  coordinatorMemberId: number;
  manager: Session;
  managerMobile: Session;
  coordinatorWeb: Session;
  coordinator: Session;
  qc: Session;
  leader: Session;
  predecessorWorkTypeId: number;
  targetWorkTypeId: number;
}

let setup: Setup;

describe('TC-24: Xin và duyệt ngoại lệ điều kiện bắt đầu (FR-24)', () => {
  it('Tổ trưởng và Điều phối viên xin đúng điều kiện trên Mobile, Quản lý dự án xem hàng chờ cùng các điều kiện còn chặn', async () => {
    setup = await prepare(String(Date.now()));
    const predecessorId = await createTask(setup, setup.predecessorWorkTypeId, 'Việc tiền nhiệm TC-24', []);
    await assignAndAccept(setup, predecessorId);
    await saveChecklist(setup.leader, predecessorId, 'PASS');
    await setPredecessorConstructionDone(setup.leader, predecessorId);

    const taskId = await createTask(setup, setup.targetWorkTypeId, 'Công việc xin ngoại lệ TC-24', [predecessorId]);
    await assignAndAccept(setup, taskId);
    const detail = await q<TaskDetailDto>(setup.leader, 'TASK', { taskId });
    expect(detail.response.status).toBe(200);
    const site = detail.body.checklist.find((item) => item.group === 'SITE' && item.isMandatory)!;
    const safety = detail.body.checklist.find((item) => item.group === 'SAFETY' && item.isMandatory)!;
    const optional = detail.body.checklist.find((item) => item.group === 'DOCUMENT' && !item.isMandatory)!;
    const alreadyPassed = detail.body.checklist.find((item) => item.group === 'MATERIAL' && item.isMandatory)!;
    await saveChecklist(setup.leader, taskId, 'NOT_PASS', [site.itemId, safety.itemId]);
    await saveChecklist(setup.leader, taskId, 'PASS', [alreadyPassed.itemId]);

    await expectError(
      cmd(setup.leader, 'EXCEPTION_REQUEST', {
        taskId,
        checklistItemIds: [safety.itemId],
        reason: 'Xin miễn điều kiện an toàn',
        risk: 'Có thể gây mất an toàn',
        mitigation: 'Bố trí người giám sát',
      }),
      'RULE',
      'RL-08',
    );
    await expectError(
      cmd(setup.leader, 'EXCEPTION_REQUEST', {
        taskId,
        checklistItemIds: [optional.itemId],
        reason: 'Xin miễn mục không bắt buộc',
        risk: 'Không ảnh hưởng',
        mitigation: 'Theo dõi tại chỗ',
      }),
      'RULE',
      'FR-24',
    );
    await saveChecklist(setup.leader, taskId, 'PASS', [safety.itemId]);
    await expectError(
      cmd(setup.leader, 'EXCEPTION_REQUEST', {
        taskId,
        checklistItemIds: [alreadyPassed.itemId],
        reason: 'Xin miễn mục đã đạt',
        risk: 'Không ảnh hưởng',
        mitigation: 'Theo dõi tại chỗ',
      }),
      'RULE',
      'FR-24',
    );
    await expectError(
      cmd(setup.leader, 'EXCEPTION_REQUEST', {
        taskId,
        predecessorTaskIds: [predecessorId + 999],
        reason: 'Xin miễn việc không liên quan',
        risk: 'Có thể ảnh hưởng tiến độ',
        mitigation: 'Bố trí tổ giám sát',
      }),
      'RULE',
      'FR-24',
    );
    await expectError(
      cmd(setup.leader, 'EXCEPTION_REQUEST', {
        taskId,
        checklistItemIds: [],
        predecessorTaskIds: [],
        inspectionPointIds: [1],
        reason: 'Xin miễn mốc kiểm',
        risk: 'Ảnh hưởng chất lượng',
        mitigation: 'Chờ QC kiểm tra',
      }),
      'VALIDATION',
    );

    const request = await cmd<Created>(setup.leader, 'EXCEPTION_REQUEST', {
      taskId,
      checklistItemIds: [site.itemId],
      predecessorTaskIds: [predecessorId],
      reason: 'Cấp phối đang chờ bản giấy, cần làm gối đầu',
      risk: 'Có thể chậm xác nhận hồ sơ vật tư',
      mitigation: 'QC đối chiếu phiếu tại công trường trước khi sử dụng',
    });
    expect(request.response.status).toBe(200);

    const [pending, allExceptions, coordinatorExceptions, leaderExceptions, taskAfterRequest, crewTasks, notifications] = await Promise.all([
      q<ExceptionRow[]>(setup.manager, 'EXCEPTIONS', { projectId: setup.projectId }),
      q<ExceptionRow[]>(setup.manager, 'EXCEPTIONS', { projectId: setup.projectId, view: 'ALL' }),
      q<ExceptionRow[]>(setup.coordinator, 'EXCEPTIONS', { projectId: setup.projectId }),
      q<ExceptionRow[]>(setup.leader, 'EXCEPTIONS', { projectId: setup.projectId }),
      q<TaskDetailDto>(setup.manager, 'TASK', { taskId }),
      q<TaskCardDto[]>(setup.leader, 'MY_CREW_TASKS', { projectId: setup.projectId }),
      db.selectFrom('notification')
        .select(['recipient_id as recipientId', 'event_code as eventCode', 'object_type as objectType', 'object_id as objectId', 'needs_push as needsPush'])
        .where('event_code', '=', 'EXCEPTION_REQUESTED')
        .where('object_id', '=', String(request.body.id))
        .execute(),
    ]);
    expect(pending.response.status).toBe(200);
    expect(pending.body).toHaveLength(1);
    expect(allExceptions.body.map((row) => row.id)).toContain(request.body.id);
    expect(coordinatorExceptions.response.status).toBe(200);
    expect(coordinatorExceptions.body.map((row) => row.id)).toContain(request.body.id);
    expect(leaderExceptions.response.status).toBe(200);
    expect(leaderExceptions.body.map((row) => row.id)).toContain(request.body.id);
    expect(pending.body[0]).toMatchObject({
      id: request.body.id,
      taskId,
      status: 'PENDING',
      reason: 'Cấp phối đang chờ bản giấy, cần làm gối đầu',
      risk: 'Có thể chậm xác nhận hồ sơ vật tư',
      mitigation: 'QC đối chiếu phiếu tại công trường trước khi sử dụng',
      items: expect.arrayContaining([
        expect.objectContaining({ kind: 'CHECKLIST', refId: site.itemId }),
        expect.objectContaining({ kind: 'PREDECESSOR', refId: predecessorId }),
      ]),
      stillBlocking: expect.arrayContaining([expect.objectContaining({ kind: 'BEFORE_POINT' })]),
    });
    expect(taskAfterRequest.body.allowedActions).toEqual(
      expect.arrayContaining([expect.objectContaining({ action: 'EXCEPTION_DECIDE', enabled: true, screen: 'MH-W18' })]),
    );
    const crewTask = crewTasks.body.find((task) => task.id === taskId)!;
    expect(crewTask.exceptionStatus).toBe('PENDING');
    expect(crewTask.actions).toEqual(expect.arrayContaining([
      expect.objectContaining({ action: 'EXCEPTION_WITHDRAW', screen: 'MH-M03', enabled: true }),
    ]));
    expect(crewTask.actions?.some((action) => action.action === 'EXCEPTION_REQUEST')).toBe(false);
    expect(notifications).toEqual(expect.arrayContaining([
      expect.objectContaining({ recipientId: String(setup.manager.accountId), eventCode: 'EXCEPTION_REQUESTED', objectType: 'start_exception', objectId: String(request.body.id), needsPush: true }),
      expect.objectContaining({ recipientId: String(setup.coordinator.accountId), eventCode: 'EXCEPTION_REQUESTED', objectType: 'start_exception', objectId: String(request.body.id), needsPush: true }),
    ]));

    const coordinatorTaskId = await createTask(setup, setup.targetWorkTypeId, 'Công việc Điều phối xin ngoại lệ TC-24', []);
    await assign(setup.coordinatorWeb, coordinatorTaskId);
    const coordinatorRequest = await cmd<Created>(setup.coordinator, 'EXCEPTION_REQUEST', {
      taskId: coordinatorTaskId,
      checklistItemIds: [site.itemId],
      reason: 'Cần làm gối đầu trong phạm vi phụ trách',
      risk: 'Còn mục hồ sơ chưa đủ',
      mitigation: 'Kiểm tra bản giấy trước khi dùng',
    });
    expect(coordinatorRequest.response.status).toBe(200);

    // FR-11 yêu cầu khu vực có Công việc mở luôn còn Điều phối viên phụ trách.
    const members = await q<ProjectMember[]>(setup.manager, 'PROJECT_MEMBERS', { projectId: setup.projectId });
    const backup = members.body.find((member) => member.role === 'COORDINATOR' && member.memberId !== setup.coordinatorMemberId)!;
    expect((await cmd(setup.manager, 'MEMBER_SET_AREAS', { memberId: backup.memberId, areaIds: [...backup.areaIds, setup.areaId] })).response.status).toBe(200);
    expect((await cmd(setup.manager, 'MEMBER_SET_AREAS', { memberId: setup.coordinatorMemberId, areaIds: [setup.otherAreaId] })).response.status).toBe(200);
    const otherAreaExceptions = await q<ExceptionRow[]>(setup.coordinator, 'EXCEPTIONS', { projectId: setup.projectId, view: 'ALL' });
    expect(otherAreaExceptions.body.some((row) => row.id === request.body.id || row.id === coordinatorRequest.body.id)).toBe(false);
    expect((await cmd(setup.manager, 'MEMBER_SET_AREAS', { memberId: setup.coordinatorMemberId, areaIds: [setup.areaId] })).response.status).toBe(200);
    expect((await cmd(setup.manager, 'MEMBER_SET_AREAS', { memberId: backup.memberId, areaIds: backup.areaIds })).response.status).toBe(200);
  });

  it('chỉ Quản lý dự án quyết định; Duyệt ghi dấu miễn và Không duyệt giữ điều kiện chặn', async () => {
    const pending = await q<ExceptionRow[]>(setup.manager, 'EXCEPTIONS', { projectId: setup.projectId });
    const approvedRequest = pending.body.find((row) => row.reason.startsWith('Cấp phối'))!;
    const coordinatorRequest = pending.body.find((row) => row.reason.startsWith('Cần làm gối đầu'))!;
    const siteItemId = Number(approvedRequest.items.find((item) => item.kind === 'CHECKLIST')!.refId);

    await expectError(
      cmd(setup.leader, 'EXCEPTION_DECIDE', { exceptionId: approvedRequest.id, approve: true }),
      'FORBIDDEN',
    );
    await expectError(
      cmd(setup.manager, 'EXCEPTION_DECIDE', { exceptionId: coordinatorRequest.id, approve: false, note: '   ' }),
      'VALIDATION',
    );
    await expectError(
      cmd(setup.manager, 'EXCEPTION_DECIDE', { exceptionId: coordinatorRequest.id, approve: false }),
      'VALIDATION',
    );

    const approved = await cmd<Created>(setup.manager, 'EXCEPTION_DECIDE', {
      exceptionId: approvedRequest.id,
      approve: true,
      note: 'Đồng ý làm gối đầu, QC đối chiếu hồ sơ tại công trường',
    });
    expect(approved.response.status).toBe(200);
    const [approvedRow, waivedResult, blockers, notifications] = await Promise.all([
      db.selectFrom('start_exception')
        .select(['status', 'decided_by as decidedBy', 'decided_at as decidedAt', 'decision_note as decisionNote'])
        .where('id', '=', String(approvedRequest.id))
        .executeTakeFirstOrThrow(),
      db.selectFrom('checklist_result')
        .select(['result', 'waived_by_exception_id as waivedByExceptionId'])
        .where('task_id', '=', String(approvedRequest.taskId))
        .where('checklist_item_id', '=', String(siteItemId))
        .executeTakeFirstOrThrow(),
      q<Blocker[]>(setup.leader, 'TASK_START_BLOCKERS', { taskId: approvedRequest.taskId }),
      db.selectFrom('notification')
        .select(['recipient_id as recipientId', 'event_code as eventCode', 'object_type as objectType', 'object_id as objectId', 'needs_push as needsPush'])
        .where('event_code', '=', 'EXCEPTION_DECIDED')
        .where('object_id', '=', String(approvedRequest.taskId))
        .execute(),
    ]);
    expect(approvedRow.status).toBe('APPROVED');
    expect(approvedRow.decidedBy).toBe(String(setup.manager.accountId));
    expect(approvedRow.decidedAt).not.toBeNull();
    expect(approvedRow.decisionNote).toBe('Đồng ý làm gối đầu, QC đối chiếu hồ sơ tại công trường');
    expect(waivedResult).toMatchObject({ result: 'NOT_PASS', waivedByExceptionId: String(approvedRequest.id) });
    expect(blockers.body).toEqual(expect.arrayContaining([expect.objectContaining({ kind: 'BEFORE_POINT' })]));
    expect(blockers.body.some((blocker) => blocker.kind === 'CHECKLIST' && blocker.refId === siteItemId)).toBe(false);
    expect(blockers.body.some((blocker) => blocker.kind === 'PREDECESSOR' && blocker.refId === approvedRequest.items.find((item) => item.kind === 'PREDECESSOR')?.refId)).toBe(false);
    expect(notifications).toEqual(expect.arrayContaining([
      expect.objectContaining({ recipientId: String(setup.leader.accountId), eventCode: 'EXCEPTION_DECIDED', objectType: 'task', objectId: String(approvedRequest.taskId), needsPush: true }),
    ]));
    const crewTaskAfterApproval = await q<TaskCardDto[]>(setup.leader, 'MY_CREW_TASKS', { projectId: setup.projectId });
    expect(crewTaskAfterApproval.body.find((task) => task.id === approvedRequest.taskId)?.exceptionStatus).toBe('APPROVED');

    const rejected = await cmd<Created>(setup.managerMobile, 'EXCEPTION_DECIDE', {
      exceptionId: coordinatorRequest.id,
      approve: false,
      note: 'Chưa có biện pháp kiểm tra hồ sơ tại chỗ',
    });
    expect(rejected.response.status).toBe(200);
    const [rejectedRow, rejectedBlockers, rejectedNotice] = await Promise.all([
      db.selectFrom('start_exception')
        .select(['status', 'decided_by as decidedBy', 'decided_at as decidedAt', 'decision_note as decisionNote'])
        .where('id', '=', String(coordinatorRequest.id))
        .executeTakeFirstOrThrow(),
      q<Blocker[]>(setup.leader, 'TASK_START_BLOCKERS', { taskId: coordinatorRequest.taskId }),
      db.selectFrom('notification')
        .select(['recipient_id as recipientId', 'needs_push as needsPush'])
        .where('event_code', '=', 'EXCEPTION_DECIDED')
        .where('object_id', '=', String(coordinatorRequest.taskId))
        .executeTakeFirstOrThrow(),
    ]);
    expect(rejectedRow).toMatchObject({ status: 'REJECTED', decidedBy: String(setup.manager.accountId), decisionNote: 'Chưa có biện pháp kiểm tra hồ sơ tại chỗ' });
    expect(rejectedRow.decidedAt).not.toBeNull();
    expect(rejectedBlockers.body.some((blocker) => blocker.kind === 'CHECKLIST')).toBe(true);
    expect(rejectedNotice).toMatchObject({ recipientId: String(setup.coordinator.accountId), needsPush: true });

    const [processed, all, coordinatorProcessed, leaderProcessed, openAfterDecisions] = await Promise.all([
      q<ExceptionRow[]>(setup.manager, 'EXCEPTIONS', { projectId: setup.projectId, view: 'PROCESSED' }),
      q<ExceptionRow[]>(setup.manager, 'EXCEPTIONS', { projectId: setup.projectId, view: 'ALL' }),
      q<ExceptionRow[]>(setup.coordinator, 'EXCEPTIONS', { projectId: setup.projectId, view: 'PROCESSED' }),
      q<ExceptionRow[]>(setup.leader, 'EXCEPTIONS', { projectId: setup.projectId, view: 'PROCESSED' }),
      q<ExceptionRow[]>(setup.manager, 'EXCEPTIONS', { projectId: setup.projectId, view: 'OPEN' }),
    ]);
    const processedIds = [approvedRequest.id, coordinatorRequest.id];
    expect(processed.body.filter((row) => processedIds.includes(row.id)).map((row) => row.id)).toEqual([coordinatorRequest.id, approvedRequest.id]);
    expect(all.body.map((row) => row.id)).toEqual(expect.arrayContaining(processedIds));
    expect(coordinatorProcessed.body.map((row) => row.id)).toEqual(expect.arrayContaining(processedIds));
    expect(leaderProcessed.body.map((row) => row.id)).toEqual(expect.arrayContaining(processedIds));
    expect(openAfterDecisions.body.some((row) => processedIds.includes(row.id))).toBe(false);
    expect(processed.body.find((row) => row.id === approvedRequest.id)).toMatchObject({
      decidedByName: expect.any(String),
      decidedAt: expect.any(String),
      decisionNote: 'Đồng ý làm gối đầu, QC đối chiếu hồ sơ tại công trường',
    });
    const passDuringReviewTaskId = await createTask(setup, setup.targetWorkTypeId, 'Công việc ghi Đạt khi chờ duyệt TC-24', []);
    await assignAndAccept(setup, passDuringReviewTaskId);
    const detail = await q<TaskDetailDto>(setup.leader, 'TASK', { taskId: passDuringReviewTaskId });
    const site = detail.body.checklist.find((item) => item.group === 'SITE' && item.isMandatory)!;

    const passDuringReviewRequest = await cmd<Created>(setup.coordinator, 'EXCEPTION_REQUEST', {
      taskId: passDuringReviewTaskId,
      checklistItemIds: [site.itemId],
      reason: 'Xin miễn trong khi chờ ghi nhận tại hiện trường',
      risk: 'Có thể thiếu hồ sơ đối chiếu',
      mitigation: 'Kiểm tra hồ sơ trước khi sử dụng',
    });
    expect(passDuringReviewRequest.response.status).toBe(200);

    await saveChecklist(setup.leader, passDuringReviewTaskId, 'PASS', [site.itemId]);
    await cmd<Created>(setup.manager, 'EXCEPTION_DECIDE', {
      exceptionId: passDuringReviewRequest.body.id,
      approve: true,
      note: 'Đã ghi nhận kết quả Đạt tại hiện trường',
    });

    const [result, taskAfterApproval] = await Promise.all([
      db.selectFrom('checklist_result')
        .select(['result', 'waived_by_exception_id as waivedByExceptionId'])
        .where('task_id', '=', String(passDuringReviewTaskId))
        .where('checklist_item_id', '=', String(site.itemId))
        .executeTakeFirstOrThrow(),
      q<TaskDetailDto>(setup.leader, 'TASK', { taskId: passDuringReviewTaskId }),
    ]);
    expect(result).toMatchObject({ result: 'PASS', waivedByExceptionId: null });
    expect(taskAfterApproval.body.checklist.find((item) => item.itemId === site.itemId)).toMatchObject({ result: 'PASS', waived: false });
  });

  it('Tổ trưởng rút yêu cầu đang chờ có lý do, được xin lại và có dòng thời gian', async () => {
    const taskId = await createTask(setup, setup.targetWorkTypeId, 'Công việc rút ngoại lệ TC-24', []);
    await assignAndAccept(setup, taskId);
    const detail = await q<TaskDetailDto>(setup.leader, 'TASK', { taskId });
    const site = detail.body.checklist.find((item) => item.group === 'SITE' && item.isMandatory)!;
    await saveChecklist(setup.leader, taskId, 'NOT_PASS', [site.itemId]);

    const request = await cmd<Created>(setup.leader, 'EXCEPTION_REQUEST', {
      taskId,
      checklistItemIds: [site.itemId],
      reason: 'Chờ xác nhận hồ sơ bản giấy',
      risk: 'Có thể ảnh hưởng đối chiếu hiện trường',
      mitigation: 'Đối chiếu bản giấy trước khi thi công',
    });
    await expectError(
      cmd(setup.leader, 'EXCEPTION_REQUEST', {
        taskId,
        checklistItemIds: [site.itemId],
        reason: 'Gửi lặp khi đang chờ',
        risk: 'Có thể ảnh hưởng chất lượng',
        mitigation: 'Kiểm tra lại hồ sơ',
      }),
      'RULE',
      'FR-24',
    );

    const withdrawn = await cmd<Created>(setup.leader, 'EXCEPTION_WITHDRAW', {
      exceptionId: request.body.id,
      reason: 'Đã nhận đủ hồ sơ nên không cần xin miễn nữa',
    });
    expect(withdrawn.response.status).toBe(200);
    const [row, history, taskAfterWithdraw] = await Promise.all([
      db.selectFrom('start_exception')
        .select(['status', 'closed_at as closedAt', 'close_reason as closeReason'])
        .where('id', '=', String(request.body.id))
        .executeTakeFirstOrThrow(),
      q<Array<{ kind: string; title: string; actorName: string; reason: string | null }>>(setup.leader, 'TASK_TIMELINE', { taskId }),
      q<TaskDetailDto>(setup.leader, 'TASK', { taskId }),
    ]);
    expect(row).toMatchObject({ status: 'WITHDRAWN', closeReason: 'Đã nhận đủ hồ sơ nên không cần xin miễn nữa' });
    expect(row.closedAt).not.toBeNull();
    expect(history.body).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'EXCEPTION', title: 'Xin ngoại lệ điều kiện bắt đầu' }),
      expect.objectContaining({ kind: 'EXCEPTION', title: 'Rút yêu cầu ngoại lệ', actorName: expect.any(String), reason: 'Đã nhận đủ hồ sơ nên không cần xin miễn nữa' }),
    ]));
    expect(taskAfterWithdraw.body.allowedActions).toEqual(expect.arrayContaining([
      expect.objectContaining({ action: 'EXCEPTION_REQUEST', enabled: true }),
    ]));
    expect(taskAfterWithdraw.body.allowedActions.some((action) => action.action === 'EXCEPTION_WITHDRAW')).toBe(false);

    const nextRequest = await cmd<Created>(setup.leader, 'EXCEPTION_REQUEST', {
      taskId,
      checklistItemIds: [site.itemId],
      reason: 'Hồ sơ vẫn cần chờ xác nhận',
      risk: 'Có thể ảnh hưởng đối chiếu hiện trường',
      mitigation: 'Đối chiếu bản giấy trước khi thi công',
    });
    expect(nextRequest.response.status).toBe(200);
    const taskWithPending = await q<TaskDetailDto>(setup.leader, 'TASK', { taskId });
    expect(taskWithPending.body.allowedActions.some((action) => action.action === 'EXCEPTION_REQUEST')).toBe(false);
    expect(taskWithPending.body.allowedActions).toEqual(expect.arrayContaining([
      expect.objectContaining({ action: 'EXCEPTION_WITHDRAW', enabled: true }),
    ]));
    const pendingBlockers = await q<Blocker[]>(setup.leader, 'TASK_START_BLOCKERS', { taskId });
    expect(pendingBlockers.body).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'CHECKLIST', refId: site.itemId, description: `Mục '${site.content}' đang chờ Quản lý dự án duyệt ngoại lệ.` }),
    ]));
  });

  it('từ chối xin miễn việc tiền nhiệm chưa Thi công xong và không tạo ngoại lệ khi gửi điều kiện rỗng', async () => {
    const notReadyPredecessorId = await createTask(setup, setup.predecessorWorkTypeId, 'Việc tiền nhiệm chưa xong TC-24', []);
    const taskId = await createTask(setup, setup.targetWorkTypeId, 'Công việc không xin miễn được TC-24', [notReadyPredecessorId]);
    await assignAndAccept(setup, taskId);
    await expectError(
      cmd(setup.leader, 'EXCEPTION_REQUEST', {
        taskId,
        predecessorTaskIds: [notReadyPredecessorId],
        reason: 'Xin làm gối đầu',
        risk: 'Công việc trước chưa xong',
        mitigation: 'Chỉ triển khai khi đủ điều kiện',
      }),
      'RULE',
      'RL-07',
    );
    await expectError(
      cmd(setup.leader, 'EXCEPTION_REQUEST', {
        taskId,
        reason: 'Yêu cầu chưa chọn điều kiện',
        risk: 'Chưa xác định',
        mitigation: 'Chưa áp dụng',
      }),
      'VALIDATION',
    );
  });
});

async function prepare(suffix: string): Promise<Setup> {
  const projectId = 1;
  const manager = await login('0900000002');
  const managerMobile = await login('0900000002', 'Vinacon2026', 'MOBILE');
  const coordinatorWeb = await login('0900000003');
  const coordinator = await login('0900000003', 'Vinacon2026', 'MOBILE');
  const qc = await login('0900000005');
  const leader = await login('0900000011', 'Vinacon2026', 'MOBILE');
  const area = await db.selectFrom('area')
    .select('id')
    .where('project_id', '=', String(projectId))
    .where('code', '=', 'K1')
    .executeTakeFirstOrThrow();
  const otherArea = await db.selectFrom('area')
    .select('id')
    .where('project_id', '=', String(projectId))
    .where('code', '=', 'T1')
    .executeTakeFirstOrThrow();
  const members = await q<ProjectMember[]>(manager, 'PROJECT_MEMBERS', { projectId });
  const coordinatorMember = members.body.find((member) => member.accountId === coordinatorWeb.accountId && member.role === 'COORDINATOR');
  expect(coordinatorMember).toBeDefined();
  expect((await cmd(manager, 'MEMBER_SET_AREAS', { memberId: coordinatorMember!.memberId, areaIds: [Number(area.id)] })).response.status).toBe(200);

  const predecessorWorkTypeId = await createWorkType(qc, manager, projectId, `TC24P-${suffix}`, 'Loại công việc kiểm chứng việc tiền nhiệm FR-24', false);
  const targetWorkTypeId = await createWorkType(qc, manager, projectId, `TC24T-${suffix}`, 'Loại công việc kiểm chứng xin ngoại lệ FR-24', true);
  const crew = await db.selectFrom('project_crew as projectCrew')
    .innerJoin('crew', 'crew.id', 'projectCrew.crew_id')
    .innerJoin('crew_member as crewMember', (join) => join
      .onRef('crewMember.crew_id', '=', 'crew.id')
      .on('crewMember.role', '=', 'LEADER')
      .on('crewMember.valid_to', 'is', null))
    .select('crew.id as id')
    .where('projectCrew.project_id', '=', String(projectId))
    .where('projectCrew.left_on', 'is', null)
    .where('crew.status', '=', 'ACTIVE')
    .where('crewMember.account_id', '=', String(leader.accountId))
    .executeTakeFirstOrThrow();

  return {
    projectId,
    areaId: Number(area.id),
    otherAreaId: Number(otherArea.id),
    crewId: Number(crew.id),
    coordinatorMemberId: Number(coordinatorMember!.memberId),
    manager,
    managerMobile,
    coordinatorWeb,
    coordinator,
    qc,
    leader,
    predecessorWorkTypeId,
    targetWorkTypeId,
  };
}

async function createWorkType(qc: Session, manager: Session, projectId: number, code: string, name: string, includeBefore: boolean): Promise<number> {
  const workType = await cmd<Created>(qc, 'WORK_TYPE_CREATE', { projectId, code, name });
  expect(workType.response.status).toBe(200);
  const draft = await cmd<Created>(qc, 'CATALOG_DRAFT_CREATE', { workTypeId: workType.body.id });
  expect(draft.response.status).toBe(200);
  const catalog = await cmd(qc, 'CATALOG_DRAFT_SAVE', {
    versionId: draft.body.id,
    changeNote: 'Chuẩn bị checklist và mốc kiểm có mục đích cho TC-24',
    checklistItems: [
      { group: 'SITE', content: 'Mặt bằng đã bàn giao sạch', isMandatory: true },
      { group: 'MATERIAL', content: 'Cấp phối đúng mác đã được chấp thuận', isMandatory: true },
      { group: 'LABOR', content: 'Đủ nhân lực Tổ thi công', isMandatory: true },
      { group: 'PREDECESSOR', content: 'Đã kiểm tra tim cốt từ việc trước', isMandatory: true },
      { group: 'DOCUMENT', content: 'Có bản vẽ thi công tại chỗ', isMandatory: true },
      { group: 'DOCUMENT', content: 'Sổ tay hướng dẫn phụ trợ', isMandatory: false },
      { group: 'SAFETY', content: 'Hố đào có rào chắn và biển báo', isMandatory: true },
    ],
    inspectionPoints: [
      ...(includeBefore ? [{ name: 'Kiểm cốt thép trước khi đổ bê tông', timing: 'BEFORE' as const, criteria: [{ content: 'Đúng khoảng cách thép', methodTolerance: '±5 mm' }] }] : []),
      { name: 'Kiểm tra bề mặt sau thi công', timing: 'AFTER' as const, criteria: [{ content: 'Bề mặt phẳng, không rỗ', methodTolerance: 'Thước 2m' }] },
    ],
  });
  expect(catalog.response.status).toBe(200);
  expect((await cmd(qc, 'CATALOG_SUBMIT', { versionId: draft.body.id })).response.status).toBe(200);
  expect((await cmd(manager, 'CATALOG_ISSUE', { versionId: draft.body.id })).response.status).toBe(200);
  return workType.body.id;
}

async function createTask(value: Setup, workTypeId: number, name: string, predecessorIds: number[]): Promise<number> {
  const result = await cmd<Created>(value.coordinatorWeb, 'TASK_CREATE', {
    projectId: value.projectId,
    areaId: value.areaId,
    workTypeId,
    name,
    plannedStartDate: '2026-11-02',
    dueDate: '2026-11-06',
    plannedQuantity: 4.2,
    unit: 'tấn',
    predecessorIds,
  });
  expect(result.response.status).toBe(200);
  return result.body.id;
}

async function assign(coordinator: Session, taskId: number): Promise<void> {
  expect((await cmd(coordinator, 'TASK_ASSIGN', { taskIds: [taskId], crewId: setup.crewId })).response.status).toBe(200);
}

async function assignAndAccept(value: Setup, taskId: number): Promise<void> {
  await assign(value.coordinatorWeb, taskId);
  expect((await cmd(value.leader, 'TASK_ACCEPT', { taskId })).response.status).toBe(200);
}

async function saveChecklist(actor: Session, taskId: number, result: 'PASS' | 'NOT_PASS', itemIds?: number[]): Promise<void> {
  const detail = await q<TaskDetailDto>(actor, 'TASK', { taskId });
  const items = itemIds
    ? detail.body.checklist.filter((item) => itemIds.includes(item.itemId))
    : detail.body.checklist.filter((item) => item.isMandatory);
  const saved = await cmd(actor, 'CHECKLIST_SAVE', {
    taskId,
    items: items.map((item) => ({
      checklistItemId: item.itemId,
      result,
      ...(result === 'NOT_PASS' ? { note: 'Chưa đủ hồ sơ để xác nhận' } : {}),
    })),
  });
  expect(saved.response.status).toBe(200);
}

async function setPredecessorConstructionDone(leader: Session, taskId: number): Promise<void> {
  await withAction({ accountId: leader.accountId, actingRole: 'CREW_LEADER' }, 'START', async (trx) => {
    await setAction(trx, 'START');
    await trx.updateTable('task').set({ status: 'IN_PROGRESS' }).where('id', '=', String(taskId)).execute();
  });
  await withAction({ accountId: leader.accountId, actingRole: 'CREW_LEADER' }, 'REPORT_DONE', async (trx) => {
    await trx.updateTable('task').set({ status: 'CONSTRUCTION_DONE' }).where('id', '=', String(taskId)).execute();
  });
}
