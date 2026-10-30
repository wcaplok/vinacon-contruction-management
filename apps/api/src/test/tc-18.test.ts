import { describe, expect, it } from 'vitest';
import { sql } from 'kysely';
import { db } from '../db/kysely';
import { withAction } from '../db/withAction';
import { cmd, expectError, login, q, useTestDatabase } from './helpers';

useTestDatabase();

interface ProjectStructure {
  sections: Array<{ id: number; code: string; areas: Array<{ id: number; code: string }> }>;
}

interface ProjectMembers {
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

interface CreatedTask {
  ok: true;
  id: number;
}

interface CrewLoad {
  crewId: number;
  code: string;
  tradeId: number;
  tradeName: string;
  leaderName: string | null;
  status: 'ACTIVE';
  tradeMatches: boolean;
  openTasks: Array<{
    id: number;
    code: string;
    name: string;
    status: string;
    plannedStartDate: string;
    effectiveDueDate: string;
  }>;
}

describe('TC-18: Giao Công việc cho Tổ (FR-18)', () => {
  it('xem tải Tổ, giao một hoặc nhiều Công việc, thông báo Tổ trưởng và chặn giao sai phạm vi', async () => {
    const suffix = String(Date.now());
    const manager = await login('0900000002');
    const coordinator = await login('0900000003');
    const projectId = 1;

    const structure = await q<ProjectStructure>(manager, 'PROJECT_STRUCTURE', { projectId });
    expect(structure.response.status).toBe(200);
    const areaRows = await db
      .selectFrom('area')
      .select(['id', 'code'])
      .where('project_id', '=', String(projectId))
      .where('code', 'in', ['K1', 'K2'])
      .execute();
    const areaK1 = areaRows.find((area) => area.code === 'K1');
    const areaK2 = areaRows.find((area) => area.code === 'K2');
    expect(areaK1).toBeDefined();
    expect(areaK2).toBeDefined();
    const section = structure.body.sections.find((item) => item.code === 'NX');
    expect(section).toBeDefined();
    const outOfScopeArea = await cmd<{ ok: true; id: number }>(manager, 'AREA_CREATE', {
      sectionId: section!.id,
      code: `T18${suffix.slice(-5)}`,
      name: 'Khu vực ngoài phạm vi TC-18',
    });
    expect(outOfScopeArea.response.status).toBe(200);

    const members = await q<ProjectMembers[]>(manager, 'PROJECT_MEMBERS', { projectId });
    const coordinatorMember = members.body.find((member) => member.accountId === coordinator.accountId && member.role === 'COORDINATOR');
    expect(coordinatorMember).toBeDefined();
    await cmd(manager, 'MEMBER_SET_AREAS', {
      memberId: coordinatorMember!.memberId,
      areaIds: [Number(areaK1!.id), Number(areaK2!.id)],
    });

    const workTypes = await q<WorkType[]>(manager, 'WORK_TYPES', { projectId, onlyUsable: true });
    expect(workTypes.response.status).toBe(200);
    const steel = workTypes.body.find((item) => item.code === 'LCV-02');
    const concrete = workTypes.body.find((item) => item.code === 'LCV-04');
    expect(steel?.effectiveVersionId).toBeTruthy();
    expect(concrete?.effectiveVersionId).toBeTruthy();

    const projectCrews = await db
      .selectFrom('project_crew as projectCrew')
      .innerJoin('crew', 'crew.id', 'projectCrew.crew_id')
      .select(['crew.id as crewId', 'crew.code', 'crew.trade_id as tradeId'])
      .where('projectCrew.project_id', '=', String(projectId))
      .where('projectCrew.left_on', 'is', null)
      .where('crew.status', '=', 'ACTIVE')
      .orderBy('crew.code')
      .execute();
    const matchingCrew = projectCrews.find((crew) => Number(crew.tradeId) === steel!.tradeId);
    const otherTradeCrew = projectCrews.find((crew) => Number(crew.tradeId) !== steel!.tradeId);
    expect(matchingCrew).toBeDefined();
    expect(otherTradeCrew).toBeDefined();

    const makeTask = async (areaId: number, workTypeId: number, name: string, plannedStartDate: string, dueDate: string) => {
      const result = await cmd<CreatedTask>(coordinator, 'TASK_CREATE', {
        projectId,
        areaId,
        workTypeId,
        name: `${name} ${suffix}`,
        plannedStartDate,
        dueDate,
        plannedQuantity: 4.2,
        unit: 'tấn',
        predecessorIds: [],
      });
      expect(result.response.status).toBe(200);
      return result.body.id;
    };

    const overlapTaskId = await makeTask(Number(areaK1!.id), steel!.id, 'Việc trùng lịch TC-18', '2026-10-31', '2026-11-02');
    const futureTaskId = await makeTask(Number(areaK1!.id), steel!.id, 'Việc ngoài khoảng TC-18', '2026-12-01', '2026-12-03');
    const singleTaskId = await makeTask(Number(areaK1!.id), steel!.id, 'Giao một việc TC-18', '2026-10-31', '2026-11-04');
    const otherTradeTaskId = await makeTask(Number(areaK1!.id), concrete!.id, 'Giao khác nghề TC-18', '2026-10-31', '2026-11-04');
    const bulkTaskIds = [
      await makeTask(Number(areaK1!.id), steel!.id, 'Giao nhiều A TC-18', '2026-11-05', '2026-11-08'),
      await makeTask(Number(areaK1!.id), concrete!.id, 'Giao nhiều B TC-18', '2026-11-05', '2026-11-08'),
    ];
    const rollbackTaskId = await makeTask(Number(areaK1!.id), steel!.id, 'Giao lỗi TC-18', '2026-11-09', '2026-11-12');

    const outOfScopeTaskId = await withAction({ accountId: manager.accountId, actingRole: 'PROJECT_MANAGER' }, 'CREATE', async (trx) => {
      const version = await trx
        .selectFrom('catalog_version as version')
        .innerJoin('work_type as workType', 'workType.id', 'version.work_type_id')
        .select('version.id')
        .where('version.work_type_id', '=', String(steel!.id))
        .where('workType.project_id', '=', String(projectId))
        .where('version.status', '=', 'EFFECTIVE')
        .executeTakeFirstOrThrow();
      const task = await trx.insertInto('task').values({
        project_id: String(projectId),
        area_id: String(outOfScopeArea.body.id),
        work_type_id: String(steel!.id),
        catalog_version_id: version.id,
        code: sql<string>`null`,
        name: `Ngoài khu vực TC-18 ${suffix}`,
        planned_start_date: '2026-11-13',
        due_date: '2026-11-16',
        planned_quantity: 4.2,
        unit: 'tấn',
        created_by: String(manager.accountId),
      }).returning('id').executeTakeFirstOrThrow();
      return Number(task.id);
    });

    const leader = await db
      .selectFrom('crew_member as member')
      .innerJoin('account', 'account.id', 'member.account_id')
      .select('account.id as accountId')
      .where('member.crew_id', '=', String(matchingCrew!.crewId))
      .where('member.role', '=', 'LEADER')
      .where('member.valid_to', 'is', null)
      .where('account.status', '=', 'ACTIVE')
      .executeTakeFirstOrThrow();
    const otherTradeLeader = await db
      .selectFrom('crew_member as member')
      .innerJoin('account', 'account.id', 'member.account_id')
      .select('account.id as accountId')
      .where('member.crew_id', '=', String(otherTradeCrew!.crewId))
      .where('member.role', '=', 'LEADER')
      .where('member.valid_to', 'is', null)
      .where('account.status', '=', 'ACTIVE')
      .executeTakeFirstOrThrow();

    expect((await cmd(coordinator, 'TASK_ASSIGN', { taskIds: [overlapTaskId], crewId: Number(matchingCrew!.crewId) })).response.status).toBe(200);
    expect((await cmd(coordinator, 'TASK_ASSIGN', { taskIds: [futureTaskId], crewId: Number(matchingCrew!.crewId) })).response.status).toBe(200);

    const load = await q<CrewLoad[]>(coordinator, 'CREW_LOAD', {
      projectId,
      from: '2026-10-31',
      to: '2026-11-01',
      workTypeId: steel!.id,
    });
    expect(load.response.status).toBe(200);
    expect(load.body.map((crew) => crew.crewId).sort((a, b) => a - b)).toEqual(projectCrews.map((crew) => Number(crew.crewId)).sort((a, b) => a - b));
    expect(load.body.findIndex((crew) => crew.tradeMatches)).toBe(0);
    const steelCrewLoad = load.body.find((crew) => crew.crewId === Number(matchingCrew!.crewId));
    expect(steelCrewLoad?.openTasks.map((task) => task.id)).toContain(overlapTaskId);
    expect(steelCrewLoad?.openTasks.map((task) => task.id)).not.toContain(futureTaskId);

    const taskDetail = await q<{ allowedActions: Array<{ action: string; label: string; screen: string | null }> }>(coordinator, 'TASK', { taskId: singleTaskId });
    expect(taskDetail.response.status).toBe(200);
    expect(taskDetail.body.allowedActions).toEqual(expect.arrayContaining([
      expect.objectContaining({ action: 'ASSIGN', label: 'Giao Tổ', screen: 'MH-W15' }),
    ]));

    expect((await cmd(coordinator, 'TASK_ASSIGN', { taskIds: [singleTaskId], crewId: Number(matchingCrew!.crewId) })).response.status).toBe(200);
    expect((await cmd(coordinator, 'TASK_ASSIGN', { taskIds: [otherTradeTaskId], crewId: Number(matchingCrew!.crewId) })).response.status).toBe(200);
    expect((await cmd(coordinator, 'TASK_ASSIGN', { taskIds: bulkTaskIds, crewId: Number(otherTradeCrew!.crewId) })).response.status).toBe(200);

    const assigned = await db.selectFrom('task').select('status').where('id', '=', String(singleTaskId)).executeTakeFirstOrThrow();
    expect(assigned.status).toBe('AWAITING_ACCEPTANCE');
    const assignment = await db.selectFrom('crew_assignment').selectAll().where('task_id', '=', String(singleTaskId)).executeTakeFirstOrThrow();
    expect(assignment).toMatchObject({ crew_id: String(matchingCrew!.crewId), assigned_by: String(coordinator.accountId), revoked_at: null });
    expect(assignment.assigned_at).not.toBeNull();
    const history = await db.selectFrom('task_status_history').select(['action', 'to_status']).where('task_id', '=', String(singleTaskId)).execute();
    expect(history).toContainEqual(expect.objectContaining({ action: 'ASSIGN', to_status: 'AWAITING_ACCEPTANCE' }));

    const taskCodes = await db.selectFrom('task').select(['id', 'code']).where('id', 'in', [singleTaskId, otherTradeTaskId, ...bulkTaskIds].map(String)).execute();
    const notifications = await db
      .selectFrom('notification')
      .select(['recipient_id as recipientId', 'event_code as eventCode', 'object_id as objectId', 'content', 'needs_push as needsPush'])
      .where('event_code', '=', 'TASK_ASSIGNED')
      .where('object_id', 'in', [singleTaskId, otherTradeTaskId, ...bulkTaskIds].map(String))
      .execute();
    expect(notifications).toHaveLength(4);
    const expectedLeaderByTask = new Map<number, string>([
      [singleTaskId, String(leader.accountId)],
      [otherTradeTaskId, String(leader.accountId)],
      ...bulkTaskIds.map((taskId) => [taskId, String(otherTradeLeader.accountId)] as [number, string]),
    ]);
    for (const task of taskCodes) {
      const notification = notifications.find((item) => Number(item.objectId) === Number(task.id));
      expect(notification).toMatchObject({ recipientId: expectedLeaderByTask.get(Number(task.id)), eventCode: 'TASK_ASSIGNED', needsPush: true });
      expect(notification?.content).toContain(task.code);
      expect(notification?.content).toMatch(/hạn \d{2}\/\d{2}\/\d{4}\./);
    }

    const failedBatch = await cmd(coordinator, 'TASK_ASSIGN', {
      taskIds: [rollbackTaskId, singleTaskId],
      crewId: Number(otherTradeCrew!.crewId),
    });
    expect(failedBatch.response.ok).toBe(false);
    const rolledBackTask = await db.selectFrom('task').select('status').where('id', '=', String(rollbackTaskId)).executeTakeFirstOrThrow();
    expect(rolledBackTask.status).toBe('UNASSIGNED');
    expect(await db.selectFrom('crew_assignment').select('id').where('task_id', '=', String(rollbackTaskId)).execute()).toHaveLength(0);
    expect(await db.selectFrom('notification').select('id').where('event_code', '=', 'TASK_ASSIGNED').where('object_id', '=', String(rollbackTaskId)).execute()).toHaveLength(0);

    await expectError(cmd(coordinator, 'TASK_ASSIGN', { taskIds: [outOfScopeTaskId], crewId: Number(matchingCrew!.crewId) }), 'FORBIDDEN');
  });
});
