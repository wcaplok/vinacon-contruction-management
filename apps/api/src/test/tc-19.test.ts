import { describe, expect, it } from 'vitest';
import { db } from '../db/kysely';
import { remindAcceptance } from '../jobs/reminders';
import { taskCardSchema, taskDetailSchema } from '@vinacon/shared';
import { withAction } from '../db/withAction';
import { cmd, expectError, login, q, useTestDatabase } from './helpers';

useTestDatabase();

interface ProjectMember {
  memberId: number;
  accountId: number;
  role: string;
}

interface WorkType {
  id: number;
  code: string;
  tradeId: number;
  effectiveVersionId: number | null;
}

interface TaskCard {
  id: number;
  code: string;
  status: string;
  areaCode: string;
  actions?: Array<{ action: string; label: string; primary: boolean }>;
}

interface TaskDetail extends TaskCard {
  assignment: { id: number; crewId: number; leaderName: string | null } | null;
  predecessors: Array<{ id: number; status: string }>;
  checklist: Array<{ itemId: number; content: string; result: string | null }>;
  points: Array<{ id: number; name: string; criteria: Array<{ id: number; content: string }> }>;
  allowedActions: Array<{ action: string; label: string; primary: boolean }>;
}

describe('TC-19: Tiếp nhận Công việc (FR-19)', () => {
  it('Tổ trưởng xem Công việc được giao, xem đủ thông tin kiểm, chỉ Tổ được giao mới tiếp nhận và người giao được báo', async () => {
    const suffix = String(Date.now());
    const manager = await login('0900000002');
    const coordinator = await login('0900000003');
    const projectId = 1;

    const area = await db
      .selectFrom('area')
      .select(['id', 'code'])
      .where('project_id', '=', String(projectId))
      .where('code', '=', 'K1')
      .executeTakeFirstOrThrow();
    const members = await q<ProjectMember[]>(manager, 'PROJECT_MEMBERS', { projectId });
    const coordinatorMember = members.body.find((member) => member.accountId === coordinator.accountId && member.role === 'COORDINATOR');
    expect(coordinatorMember).toBeDefined();
    await cmd(manager, 'MEMBER_SET_AREAS', { memberId: coordinatorMember!.memberId, areaIds: [Number(area.id)] });

    const workTypes = await q<WorkType[]>(manager, 'WORK_TYPES', { projectId, onlyUsable: true });
    const workType = workTypes.body.find((item) => item.code === 'LCV-02');
    expect(workType?.effectiveVersionId).toBeTruthy();
    const crew = await db
      .selectFrom('project_crew as projectCrew')
      .innerJoin('crew', 'crew.id', 'projectCrew.crew_id')
      .innerJoin('crew_member as leader', (join) => join
        .onRef('leader.crew_id', '=', 'crew.id')
        .on('leader.role', '=', 'LEADER')
        .on('leader.valid_to', 'is', null))
      .innerJoin('account', (join) => join
        .onRef('account.id', '=', 'leader.account_id')
        .on('account.status', '=', 'ACTIVE'))
      .select(['crew.id as crewId', 'crew.trade_id as tradeId', 'account.phone as leaderPhone'])
      .where('projectCrew.project_id', '=', String(projectId))
      .where('projectCrew.left_on', 'is', null)
      .where('crew.status', '=', 'ACTIVE')
      .where('crew.trade_id', '=', workType!.tradeId)
      .executeTakeFirstOrThrow();
    const leader = await login(crew.leaderPhone, 'Vinacon2026', 'MOBILE');

    const taskResult = await cmd<{ ok: true; id: number }>(coordinator, 'TASK_CREATE', {
      projectId,
      areaId: Number(area.id),
      workTypeId: workType!.id,
      name: `Tiếp nhận TC-19 ${suffix}`,
      plannedStartDate: '2026-11-02',
      dueDate: '2026-11-06',
      plannedQuantity: 4.2,
      unit: 'tấn',
      predecessorIds: [],
    });
    expect(taskResult.response.status).toBe(200);
    const taskId = taskResult.body.id;

    expect((await cmd(coordinator, 'TASK_ASSIGN', { taskIds: [taskId], crewId: Number(crew.crewId) })).response.status).toBe(200);

    const list = await q<TaskCard[]>(leader, 'MY_CREW_TASKS', { projectId, status: 'AWAITING_ACCEPTANCE' });
    expect(list.response.status).toBe(200);
    expect(() => taskCardSchema.array().parse(list.body)).not.toThrow();
    const card = list.body.find((item) => item.id === taskId);
    expect(card).toMatchObject({ id: taskId, status: 'AWAITING_ACCEPTANCE', areaCode: area.code });
    expect(card?.actions).toEqual(expect.arrayContaining([expect.objectContaining({ action: 'ACCEPT', label: 'Tiếp nhận', primary: true })]));

    const detail = await q<TaskDetail>(leader, 'TASK', { taskId });
    expect(detail.response.status).toBe(200);
    expect(() => taskDetailSchema.parse(detail.body)).not.toThrow();
    expect(detail.body.assignment).toMatchObject({ crewId: Number(crew.crewId), leaderName: expect.any(String) });
    expect(detail.body.checklist.length).toBeGreaterThan(0);
    expect(detail.body.points.length).toBeGreaterThan(0);
    expect(detail.body.allowedActions).toEqual(expect.arrayContaining([expect.objectContaining({ action: 'ACCEPT', primary: true })]));

    const otherLeaderRow = await db.selectFrom('project_crew as projectCrew')
      .innerJoin('crew', 'crew.id', 'projectCrew.crew_id')
      .innerJoin('crew_member as member', (join) => join
        .onRef('member.crew_id', '=', 'crew.id')
        .on('member.role', '=', 'LEADER')
        .on('member.valid_to', 'is', null))
      .innerJoin('account', (join) => join
        .onRef('account.id', '=', 'member.account_id')
        .on('account.status', '=', 'ACTIVE'))
      .select('account.phone as phone')
      .where('projectCrew.project_id', '=', String(projectId))
      .where('projectCrew.left_on', 'is', null)
      .where('crew.status', '=', 'ACTIVE')
      .where('crew.id', '!=', String(crew.crewId))
      .executeTakeFirstOrThrow();
    const otherLeader = await login(otherLeaderRow.phone, 'Vinacon2026', 'MOBILE');
    await expectError(q(otherLeader, 'TASK', { taskId }), 'NOT_FOUND');
    await expectError(cmd(otherLeader, 'TASK_ACCEPT', { taskId }), 'FORBIDDEN');
    await expectError(cmd(null, 'AUTH_LOGIN', { phone: crew.leaderPhone, password: 'Vinacon2026', channel: 'WEB' }), 'WRONG_CHANNEL');

    const accepted = await cmd(leader, 'TASK_ACCEPT', { taskId });
    expect(accepted.response.status).toBe(200);
    const [task, assignment] = await Promise.all([
      db.selectFrom('task').select('status').where('id', '=', String(taskId)).executeTakeFirstOrThrow(),
      db.selectFrom('crew_assignment').select(['accepted_by', 'accepted_at']).where('task_id', '=', String(taskId)).where('revoked_at', 'is', null).executeTakeFirstOrThrow(),
    ]);
    expect(task.status).toBe('ACCEPTED');
    expect(assignment.accepted_by).toBe(String(leader.accountId));
    expect(assignment.accepted_at).not.toBeNull();
    const acceptanceHistory = await db.selectFrom('task_status_history')
      .select(['action', 'from_status', 'to_status', 'changed_by'])
      .where('task_id', '=', String(taskId))
      .where('action', '=', 'ACCEPT')
      .executeTakeFirstOrThrow();
    expect(acceptanceHistory).toMatchObject({ action: 'ACCEPT', from_status: 'AWAITING_ACCEPTANCE', to_status: 'ACCEPTED', changed_by: String(leader.accountId) });

    const acceptedNotifications = await db
      .selectFrom('notification')
      .select(['recipient_id as recipientId', 'event_code as eventCode', 'object_id as objectId', 'needs_push as needsPush', 'content'])
      .where('event_code', '=', 'TASK_ACCEPTED')
      .where('object_id', '=', String(taskId))
      .execute();
    expect(acceptedNotifications).toHaveLength(1);
    expect(acceptedNotifications[0]).toMatchObject({ recipientId: String(coordinator.accountId), eventCode: 'TASK_ACCEPTED', needsPush: false });
    expect(acceptedNotifications[0]?.content).toContain('đã tiếp nhận');

    const repeated = await cmd(leader, 'TASK_ACCEPT', { taskId });
    expect(repeated.response.ok).toBe(false);
    const assignmentAfterRepeat = await db.selectFrom('crew_assignment').select('accepted_at').where('task_id', '=', String(taskId)).where('revoked_at', 'is', null).executeTakeFirstOrThrow();
    expect(assignmentAfterRepeat.accepted_at).toEqual(assignment.accepted_at);

    const reminderTaskResult = await cmd<{ ok: true; id: number }>(coordinator, 'TASK_CREATE', {
      projectId,
      areaId: Number(area.id),
      workTypeId: workType!.id,
      name: `Nhắc tiếp nhận TC-19 ${suffix}`,
      plannedStartDate: '2026-11-07',
      dueDate: '2026-11-10',
      predecessorIds: [],
    });
    expect(reminderTaskResult.response.status).toBe(200);
    const reminderTaskId = reminderTaskResult.body.id;
    expect((await cmd(coordinator, 'TASK_ASSIGN', { taskIds: [reminderTaskId], crewId: Number(crew.crewId) })).response.status).toBe(200);
    expect((await cmd(manager, 'THRESHOLD_UPDATE', {
      projectId,
      acceptanceWaitHours: 1,
      dueSoonDays: 2,
      issueResolveHours: 48,
      reviewWaitHours: 24,
      inspectionWaitHours: 24,
      consecutiveFailLimit: 3,
      staleProgressDays: 2,
    })).response.status).toBe(200);
    const assignmentNotification = await db.selectFrom('notification')
      .select('id')
      .where('recipient_id', '=', String(leader.accountId))
      .where('event_code', '=', 'TASK_ASSIGNED')
      .where('object_id', '=', String(reminderTaskId))
      .executeTakeFirstOrThrow();
    await withAction({ accountId: null, actingRole: 'SYSTEM' }, 'TC_19_NOTIFICATION_READ', async (trx) => {
      await trx.updateTable('notification')
        .set({ read_at: new Date() })
        .where('id', '=', assignmentNotification.id)
        .executeTakeFirstOrThrow();
    });
    const simulatedNow = new Date(Date.now() + 2 * 60 * 60 * 1000);
    expect(await remindAcceptance(simulatedNow)).toBe(1);
    expect(await remindAcceptance(simulatedNow)).toBe(0);
    const overdueNotifications = await db.selectFrom('notification')
      .select(['recipient_id as recipientId', 'event_code as eventCode', 'needs_push as needsPush', 'content'])
      .where('event_code', '=', 'ACCEPTANCE_OVERDUE')
      .where('object_id', '=', String(reminderTaskId))
      .execute();
    expect(overdueNotifications).toHaveLength(2);
    expect(overdueNotifications.map((item) => item.recipientId)).toEqual(expect.arrayContaining([String(leader.accountId), String(coordinator.accountId)]));
    expect(overdueNotifications.every((item) => item.needsPush)).toBe(true);
    expect(overdueNotifications[0]?.content).toContain('quá 1 giờ');
  });
});
