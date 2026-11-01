import { ISSUE_CATEGORIES, type TaskDetailDto } from '@vinacon/shared';
import { randomUUID } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import { db } from '../db/kysely';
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
  leaderAccountId: number;
  manager: Session;
  coordinator: Session;
  qc: Session;
  leader: Session;
  workTypeId: number;
}

interface Cancellation {
  ok: true;
  id: number;
  status: string;
  data: { dependents: Array<{ id: number; code: string; name: string; status: string; areaCode: string }> };
}

let setup: Setup;

describe('TC-36: Hủy Công việc (FR-36)', () => {
  beforeAll(async () => {
    setup = await prepare(Date.now().toString().slice(-7));
  });

  it('giữ lịch sử, rút yêu cầu kiểm đang chờ, giữ vướng mắc mở, chặn việc phụ thuộc và báo đúng người', async () => {
    const taskId = await createTask('T1-001', []);
    const dependentId = await createTask('T2-001', [taskId]);
    await assignAndStart(taskId);

    const issue = await cmd<Created>(setup.leader, 'ISSUE_CREATE', {
      taskId,
      category: ISSUE_CATEGORIES[0],
      content: 'Thiếu 20 con kê đệm cho móng M12–M15',
      isBlocking: false,
      clientUuid: randomUUID(),
      deviceTime: new Date().toISOString(),
    });
    expect(issue.response.status).toBe(200);
      const reviewRequest = await cmd<Created>(setup.leader, 'REVIEW_REQUEST_CREATE', {
        taskId,
        reasonCode: 'OVERLOADED',
        proposal: 'RESCHEDULE',
        note: 'Điều chỉnh lịch trước khi kết thúc hạng mục',
      });
      expect(reviewRequest.response.status).toBe(200);
    expect((await cmd(setup.leader, 'TASK_REPORT_DONE', {
      taskId,
      note: 'Đã thi công xong để kiểm tra trước khi hủy',
      clientUuid: randomUUID(),
      deviceTime: new Date().toISOString(),
    })).response.status).toBe(200);

    const request = await db.selectFrom('inspection_request')
      .select('id')
      .where('task_id', '=', String(taskId))
      .where('status', '=', 'WAITING')
      .executeTakeFirstOrThrow();
    const reason = 'Chủ đầu tư bỏ hạng mục bể nước ngầm 2';

    await expectError(cmd(setup.manager, 'TASK_CANCEL', { taskId, reason: '   ' }), 'VALIDATION');
    await expectError(cmd(setup.coordinator, 'TASK_CANCEL', { taskId, reason }), 'FORBIDDEN');

    const before = await q<TaskDetailDto>(setup.manager, 'TASK', { taskId });
    expect(before.body.allowedActions.map((action) => action.action)).toContain('CANCEL');

    const cancelled = await cmd<Cancellation>(setup.manager, 'TASK_CANCEL', { taskId, reason });
    expect(cancelled.response.status).toBe(200);
    expect(cancelled.body).toMatchObject({ ok: true, id: taskId, status: 'CANCELLED' });
    expect(cancelled.body.data.dependents).toEqual([expect.objectContaining({ id: dependentId, name: 'T2-001' })]);
    await expectError(cmd(setup.manager, 'TASK_CANCEL', { taskId, reason }), 'RULE');

    const task = await db.selectFrom('task')
        .select('status')
      .where('id', '=', String(taskId))
      .executeTakeFirstOrThrow();
      expect(task.status).toBe('CANCELLED');

    const history = await db.selectFrom('task_status_history')
        .select(['action', 'reason', 'changed_by as changedBy', 'changed_at as changedAt'] as const)
      .where('task_id', '=', String(taskId))
      .where('action', '=', 'CANCEL')
      .executeTakeFirstOrThrow();
      expect(history).toMatchObject({ action: 'CANCEL', reason, changedBy: String(setup.manager.accountId) });
      expect(history.changedAt).not.toBeNull();

    const withdrawnRequest = await db.selectFrom('inspection_request')
      .select(['status', 'withdraw_reason as withdrawReason'])
      .where('id', '=', request.id)
      .executeTakeFirstOrThrow();
    expect(withdrawnRequest).toEqual({ status: 'WITHDRAWN', withdrawReason: `Hủy Công việc: ${reason}` });
      const withdrawnReview = await db.selectFrom('review_request')
        .select(['status', 'withdrawn_at as withdrawnAt', 'withdraw_reason as withdrawReason'] as const)
        .where('id', '=', String(reviewRequest.body.id))
        .executeTakeFirstOrThrow();
      expect(withdrawnReview).toMatchObject({ status: 'WITHDRAWN', withdrawReason: `Hủy Công việc: ${reason}` });
      expect(withdrawnReview.withdrawnAt).not.toBeNull();
    const openIssue = await db.selectFrom('issue').select('status').where('id', '=', String(issue.body.id)).executeTakeFirstOrThrow();
    expect(openIssue.status).toBe('NEW');

    const dependents = await q<Array<{ id: number; code: string; status: string; areaCode: string }>>(setup.manager, 'TASK_DEPENDENTS', { taskId });
    expect(dependents.response.status).toBe(200);
    expect(dependents.body).toEqual([expect.objectContaining({ id: dependentId, name: 'T2-001' })]);
    const timeline = await q<Array<{ kind: string; title: string; reason: string | null }>>(setup.manager, 'TASK_TIMELINE', { taskId });
    expect(timeline.body).toContainEqual(expect.objectContaining({ kind: 'STATUS', reason, title: expect.stringContaining('Đã hủy') }));
    const after = await q<TaskDetailDto>(setup.manager, 'TASK', { taskId });
    expect(after.body.allowedActions.map((action) => action.action)).not.toContain('CANCEL');

    const notices = await db.selectFrom('notification')
      .select(['recipient_id as recipientId', 'needs_push as needsPush'])
      .where('event_code', '=', 'TASK_CANCELLED')
      .where('object_id', '=', String(taskId))
      .execute();
    const recipientIds = new Set(notices.map((notice) => Number(notice.recipientId)));
    expect([...recipientIds]).toEqual(expect.arrayContaining([
      setup.leaderAccountId,
      setup.coordinator.accountId,
      setup.qc.accountId,
    ]));
    expect(notices.every((notice) => notice.needsPush)).toBe(true);

    await assignAndAccept(dependentId);
    await expectError(cmd(setup.leader, 'TASK_START', { taskId: dependentId }), 'BLOCKED');
    expect((await cmd(setup.coordinator, 'TASK_SET_PREDECESSORS', { taskId: dependentId, predecessorIds: [] })).response.status).toBe(200);
    expect((await cmd(setup.leader, 'TASK_START', { taskId: dependentId })).response.status).toBe(200);

      const blockerId = await createTask('T3-001', []);
      await assignAndStart(blockerId);
      expect((await cmd(setup.leader, 'TASK_REPORT_DONE', {
        taskId: blockerId,
        note: 'Đã thi công xong để tạo điều kiện xin ngoại lệ',
        clientUuid: randomUUID(),
        deviceTime: new Date().toISOString(),
      })).response.status).toBe(200);
      const exceptionTaskId = await createTask('T4-001', [blockerId]);
      await assignAndAccept(exceptionTaskId);
      const exception = await cmd<Created>(setup.leader, 'EXCEPTION_REQUEST', {
        taskId: exceptionTaskId,
        predecessorTaskIds: [blockerId],
        reason: 'Xin làm gối đầu trong khi chờ việc tiền nhiệm',
        risk: 'Có thể ảnh hưởng trình tự thi công',
        mitigation: 'Chỉ triển khai sau khi xác nhận hiện trường',
      });
      expect(exception.response.status).toBe(200);
      const exceptionReason = 'Dừng hạng mục trước khi bắt đầu';
      expect((await cmd(setup.manager, 'TASK_CANCEL', { taskId: exceptionTaskId, reason: exceptionReason })).response.status).toBe(200);
      const withdrawnException = await db.selectFrom('start_exception')
        .select(['status', 'closed_at as closedAt', 'close_reason as closeReason'] as const)
        .where('id', '=', String(exception.body.id))
        .executeTakeFirstOrThrow();
      expect(withdrawnException).toMatchObject({ status: 'WITHDRAWN', closeReason: `Hủy Công việc: ${exceptionReason}` });
      expect(withdrawnException.closedAt).not.toBeNull();
  });
});

async function prepare(suffix: string): Promise<Setup> {
  const projectId = 1;
  const manager = await login('0900000002');
  const coordinator = await login('0900000003');
  const qc = await login('0900000005');
  const leader = await login('0900000011', 'Vinacon2026', 'MOBILE');
  const area = await db.selectFrom('area')
    .select('id')
    .where('project_id', '=', String(projectId))
    .where('code', '=', 'K1')
    .executeTakeFirstOrThrow();
  const members = await q<Array<{ memberId: number; accountId: number; role: string }>>(manager, 'PROJECT_MEMBERS', { projectId });
  const coordinatorMember = members.body.find((member) => member.accountId === coordinator.accountId && member.role === 'COORDINATOR');
  expect(coordinatorMember).toBeDefined();
  expect((await cmd(manager, 'MEMBER_SET_AREAS', { memberId: coordinatorMember!.memberId, areaIds: [Number(area.id)] })).response.status).toBe(200);

  const workType = await cmd<Created>(qc, 'WORK_TYPE_CREATE', {
    projectId,
    code: `TC36-${suffix}`,
    name: 'Loại công việc kiểm chứng Hủy Công việc',
  });
  expect(workType.response.status).toBe(200);
  const draft = await cmd<Created>(qc, 'CATALOG_DRAFT_CREATE', { workTypeId: workType.body.id });
  expect(draft.response.status).toBe(200);
  expect((await cmd(qc, 'CATALOG_DRAFT_SAVE', {
    versionId: draft.body.id,
    changeNote: 'Chuẩn bị dữ liệu nghiệp vụ cho TC-36',
    checklistItems: [
      { group: 'SITE', content: 'Mặt bằng đã bàn giao', isMandatory: true },
      { group: 'MATERIAL', content: 'Vật liệu đúng quy cách', isMandatory: true },
      { group: 'LABOR', content: 'Tổ đã bố trí nhân lực', isMandatory: true },
      { group: 'DOCUMENT', content: 'Có bản vẽ thi công tại chỗ', isMandatory: true },
    ],
    inspectionPoints: [{ name: 'Kiểm tra sau thi công', timing: 'AFTER', criteria: [{ content: 'Đúng kích thước', methodTolerance: '±5 mm' }] }],
  })).response.status).toBe(200);
  expect((await cmd(qc, 'CATALOG_SUBMIT', { versionId: draft.body.id })).response.status).toBe(200);
  expect((await cmd(manager, 'CATALOG_ISSUE', { versionId: draft.body.id })).response.status).toBe(200);

  const crew = await db.selectFrom('project_crew as projectCrew')
    .innerJoin('crew', 'crew.id', 'projectCrew.crew_id')
    .innerJoin('crew_member as crewMember', (join) => join
      .onRef('crewMember.crew_id', '=', 'crew.id')
      .on('crewMember.role', '=', 'LEADER')
      .on('crewMember.valid_to', 'is', null))
    .select(['crew.id as id', 'crewMember.account_id as leaderAccountId'])
    .where('projectCrew.project_id', '=', String(projectId))
    .where('projectCrew.left_on', 'is', null)
    .where('crew.status', '=', 'ACTIVE')
    .where('crewMember.account_id', '=', String(leader.accountId))
    .executeTakeFirstOrThrow();

  return {
    projectId,
    areaId: Number(area.id),
    crewId: Number(crew.id),
    leaderAccountId: Number(crew.leaderAccountId),
    manager,
    coordinator,
    qc,
    leader,
    workTypeId: workType.body.id,
  };
}

async function createTask(name: string, predecessorIds: number[]): Promise<number> {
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
  return created.body.id;
}

async function assignAndStart(taskId: number): Promise<void> {
  await assignAndAccept(taskId);
  expect((await cmd(setup.leader, 'TASK_START', { taskId })).response.status).toBe(200);
}

async function assignAndAccept(taskId: number): Promise<void> {
  expect((await cmd(setup.coordinator, 'TASK_ASSIGN', { taskIds: [taskId], crewId: setup.crewId })).response.status).toBe(200);
  expect((await cmd(setup.leader, 'TASK_ACCEPT', { taskId })).response.status).toBe(200);
  const detail = await q<TaskDetailDto>(setup.leader, 'TASK', { taskId });
  expect((await cmd(setup.leader, 'CHECKLIST_SAVE', {
    taskId,
    items: detail.body.checklist.filter((item) => item.isMandatory).map((item) => ({ checklistItemId: item.itemId, result: 'PASS' })),
  })).response.status).toBe(200);
}
