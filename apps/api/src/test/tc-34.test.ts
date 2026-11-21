import type { TaskDetailDto } from '@vinacon/shared';
import { describe, expect, it } from 'vitest';
import { db } from '../db/kysely';
import { cmd, expectError, login, q, useTestDatabase, type Session } from './helpers';

useTestDatabase();

interface Setup {
  projectId: number;
  areaId: number;
  workTypeId: number;
  crewId: number;
  leaderAccountId: number;
  manager: Session;
  coordinator: Session;
  leader: Session;
}

interface CreatedTask {
  ok: true;
  id: number;
}

interface WorkType {
  id: number;
  code: string;
  effectiveVersionId: number | null;
}

interface TaskDetail {
  status: string;
  plannedStartDate: string;
  dueDate: string;
  name: string;
  description: string | null;
  plannedQuantity: number | null;
  unit: string | null;
  technicalRequirements: string | null;
  referenceDocuments: string | null;
  everAssigned: boolean;
  allowedActions: Array<{ action: string }>;
}

interface TimelineItem {
  kind: string;
  title: string;
  reason: string | null;
}

interface NotificationFeed {
  items: Array<{
    content: string;
    objectType: string;
    objectId: number;
    target: { screen: string; params: Record<string, string | number> } | null;
  }>;
}

describe('TC-34: Đổi lịch, đổi hạn, đổi nội dung (FR-34)', () => {
  it('không cho đổi đơn vị sau lần cập nhật tiến độ đầu tiên', async () => {
    const setup = await prepare();
    const taskId = await createTask(setup, `TC-34 khóa đơn vị ${Date.now()}`);
    expect((await cmd(setup.coordinator, 'TASK_ASSIGN', { taskIds: [taskId], crewId: setup.crewId })).response.status).toBe(200);
    expect((await cmd(setup.leader, 'TASK_ACCEPT', { taskId })).response.status).toBe(200);

    const detail = await q<TaskDetailDto>(setup.leader, 'TASK', { taskId });
    expect(detail.response.status).toBe(200);
    expect((await cmd(setup.leader, 'CHECKLIST_SAVE', {
      taskId,
      items: detail.body.checklist.filter((item) => item.isMandatory).map((item) => ({ checklistItemId: item.itemId, result: 'PASS' })),
    })).response.status).toBe(200);
    expect((await cmd(setup.leader, 'TASK_START', { taskId })).response.status).toBe(200);
    expect((await cmd(setup.leader, 'PROGRESS_UPDATE', {
      taskId,
      step: 'P25',
      quantityToday: 0.5,
      clientUuid: '34000000-0000-4000-8000-000000000001',
      deviceTime: '2026-11-10T08:00:00+07:00',
    })).response.status).toBe(200);

    await expectError(cmd(setup.coordinator, 'TASK_CHANGE_PLAN', {
      taskId,
      unit: 'kg',
      reason: 'Đổi đơn vị sau lần ghi tiến độ',
    }), 'RULE', 'FR-34');
  });

  it('bắt buộc lý do, chỉ cho đổi sau khi đã giao, lưu lịch sử cũ/mới và báo Tổ trưởng', async () => {
    const setup = await prepare();
    const taskId = await createTask(setup, `TC-34 ${Date.now()}`);

    const draftDetail = await q<TaskDetail>(setup.coordinator, 'TASK', { taskId });
    expect(draftDetail.response.status).toBe(200);
    expect(draftDetail.body.everAssigned).toBe(false);
    expect(draftDetail.body.allowedActions.some((action) => action.action === 'CHANGE_PLAN')).toBe(false);
    await expectError(cmd(setup.coordinator, 'TASK_CHANGE_PLAN', {
      taskId,
      dueDate: '2026-11-12',
      reason: 'Lùi lịch do chờ bàn giao mặt bằng',
    }), 'RULE', 'FR-34');

    expect((await cmd(setup.coordinator, 'TASK_ASSIGN', { taskIds: [taskId], crewId: setup.crewId })).response.status).toBe(200);

    const assignedBefore = await q<TaskDetail>(setup.coordinator, 'TASK', { taskId });
    expect(assignedBefore.body.everAssigned).toBe(true);
    expect(assignedBefore.body.allowedActions.some((action) => action.action === 'CHANGE_PLAN')).toBe(true);
    await expectError(cmd(setup.coordinator, 'TASK_CHANGE_PLAN', {
      taskId,
      dueDate: '2026-11-12',
      reason: '   ',
    }), 'VALIDATION');
    await expectError(cmd(setup.coordinator, 'TASK_CHANGE_PLAN', {
      taskId,
      plannedStartDate: '2026-11-15',
      dueDate: '2026-11-12',
      reason: 'Hạn đang trước ngày bắt đầu',
    }), 'VALIDATION');

    const result = await cmd<CreatedTask>(setup.coordinator, 'TASK_CHANGE_PLAN', {
      taskId,
      name: 'TC-34 Công việc điều chỉnh',
      description: 'Nội dung đã cập nhật',
      plannedStartDate: '2026-11-08',
      dueDate: '2026-11-12',
      plannedQuantity: 5.5,
      unit: 'tấn',
      technicalRequirements: 'Lắp theo biện pháp đã cập nhật',
      referenceDocuments: 'Hồ sơ TC-34 bản mới',
      reason: 'Lùi lịch do chờ bàn giao mặt bằng',
    });
    expect(result.response.status).toBe(200);

    const updated = await db.selectFrom('task')
      .select(['status', 'name', 'description', 'planned_start_date as plannedStartDate', 'due_date as dueDate', 'planned_quantity as plannedQuantity', 'unit', 'technical_requirements as technicalRequirements', 'reference_documents as referenceDocuments'])
      .where('id', '=', String(taskId))
      .executeTakeFirstOrThrow();
    expect(updated).toMatchObject({
      status: 'AWAITING_ACCEPTANCE',
      name: 'TC-34 Công việc điều chỉnh',
      description: 'Nội dung đã cập nhật',
      unit: 'tấn',
      technicalRequirements: 'Lắp theo biện pháp đã cập nhật',
      referenceDocuments: 'Hồ sơ TC-34 bản mới',
    });
    expect(Number(updated.plannedQuantity)).toBe(5.5);
    expect(dateKey(updated.plannedStartDate)).toBe('2026-11-08');
    expect(dateKey(updated.dueDate)).toBe('2026-11-12');

    const audit = await db.selectFrom('audit_log')
      .select(['actor_id as actorId', 'reason', 'old_values as oldValues', 'new_values as newValues'])
      .where('object_type', '=', 'task')
      .where('object_id', '=', String(taskId))
      .where('action', '=', 'TASK_CHANGE_PLAN')
      .executeTakeFirstOrThrow();
    expect(audit.actorId).toBe(String(setup.coordinator.accountId));
    expect(audit.reason).toBe('Lùi lịch do chờ bàn giao mặt bằng');
    expect(audit.oldValues).toMatchObject({ name: expect.stringContaining('TC-34') });
    expect(audit.newValues).toMatchObject({ name: 'TC-34 Công việc điều chỉnh', description: 'Nội dung đã cập nhật' });
    expect(String((audit.oldValues as Record<string, unknown>).due_date).slice(0, 10)).toBe('2026-11-06');
    expect(String((audit.newValues as Record<string, unknown>).due_date).slice(0, 10)).toBe('2026-11-12');

    const notification = await db.selectFrom('notification')
      .select(['recipient_id as recipientId', 'content', 'needs_push as needsPush'])
      .where('event_code', '=', 'TASK_PLAN_CHANGED')
      .where('object_id', '=', String(taskId))
      .executeTakeFirstOrThrow();
    expect(notification).toMatchObject({ recipientId: String(setup.leaderAccountId), needsPush: true });
    expect(notification.content).toContain('TC-34 Công việc điều chỉnh');
    expect(notification.content).toContain('Lùi lịch do chờ bàn giao mặt bằng');

    const notificationFeed = await q<NotificationFeed>(setup.leader, 'NOTIFICATIONS', { page: 1, pageSize: 20 });
    const taskPlanNotification = notificationFeed.body.items.find((item) => item.content.includes('Lùi lịch do chờ bàn giao mặt bằng'));
    expect(taskPlanNotification).toMatchObject({
      objectType: 'task',
      objectId: taskId,
      target: { screen: 'MH-M02', params: { taskId } },
    });

    const timeline = await q<TimelineItem[]>(setup.coordinator, 'TASK_TIMELINE', { taskId });
    expect(timeline.response.status).toBe(200);
    expect(timeline.body).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'CHANGE', reason: 'Lùi lịch do chờ bàn giao mặt bằng' }),
    ]));
    const change = timeline.body.find((item) => item.kind === 'CHANGE');
    expect(change?.title).toContain('06/11/2026');
    expect(change?.title).toContain('12/11/2026');

    const workTypes = await q<WorkType[]>(setup.manager, 'WORK_TYPES', { projectId: setup.projectId, onlyUsable: true });
    const otherWorkType = workTypes.body.find((item) => item.id !== setup.workTypeId && item.effectiveVersionId !== null);
    expect(otherWorkType).toBeDefined();
    await expectError(cmd(setup.coordinator, 'TASK_UPDATE_DRAFT', {
      taskId,
      workTypeId: otherWorkType!.id,
    }), 'RULE', 'FR-34');
  });
});

async function prepare(): Promise<Setup> {
  const projectId = 1;
  const manager = await login('0900000002');
  const coordinator = await login('0900000003');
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

  const workTypes = await q<WorkType[]>(manager, 'WORK_TYPES', { projectId, onlyUsable: true });
  const workType = workTypes.body.find((item) => item.code === 'LCV-02' && item.effectiveVersionId !== null);
  expect(workType).toBeDefined();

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
    workTypeId: workType!.id,
    crewId: Number(crew.id),
    leaderAccountId: Number(crew.leaderAccountId),
    manager,
    coordinator,
    leader,
  };
}

async function createTask(setup: Setup, name: string): Promise<number> {
  const result = await cmd<CreatedTask>(setup.coordinator, 'TASK_CREATE', {
    projectId: setup.projectId,
    areaId: setup.areaId,
    workTypeId: setup.workTypeId,
    name,
    description: 'Nội dung cũ',
    plannedStartDate: '2026-11-02',
    dueDate: '2026-11-06',
    plannedQuantity: 3.4,
    unit: 'tấn',
    technicalRequirements: 'Yêu cầu kỹ thuật cũ',
    referenceDocuments: 'Hồ sơ cũ',
    predecessorIds: [],
  });
  expect(result.response.status).toBe(200);
  return result.body.id;
}

function dateKey(value: Date | string): string {
  return value instanceof Date
    ? new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(value)
    : value.slice(0, 10);
}
