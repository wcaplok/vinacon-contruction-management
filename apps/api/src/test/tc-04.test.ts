import { randomUUID } from 'node:crypto';
import { CREW_MEMBER_ROLES, PROJECT_ROLES, ROLES } from '@vinacon/shared';
import { describe, expect, it } from 'vitest';
import { db } from '../db/kysely';
import { cmd, expectError, login, q, uniquePhone, useTestDatabase } from './helpers';

useTestDatabase();

interface WorkType {
  id: number;
  code: string;
}

interface Created {
  ok: true;
  id: number;
  data?: { tempPassword?: string };
}

describe('TC-04: Kiểm tra quyền theo vai trò và dự án (FR-04)', () => {
  it('Tổ trưởng không xem được Công việc đã giao cho Tổ khác', async () => {
    const suffix = Date.now();
    const coordinator = await login('0900000003');
    const area = await db.selectFrom('area').select('id').where('project_id', '=', '1').where('code', '=', 'K1').executeTakeFirstOrThrow();
    const type = await db.selectFrom('work_type').select('id').where('project_id', '=', '1').where('code', '=', 'LCV-04').executeTakeFirstOrThrow();
    const targetCrew = await db.selectFrom('crew').select('id').where('code', '=', 'TBT-01').executeTakeFirstOrThrow();
    const otherLeader = await db.selectFrom('project_crew as projectCrew')
      .innerJoin('crew', 'crew.id', 'projectCrew.crew_id')
      .innerJoin('crew_member as member', (join) => join.onRef('member.crew_id', '=', 'crew.id')
        .on('member.role', '=', 'LEADER').on('member.valid_to', 'is', null))
      .innerJoin('account', 'account.id', 'member.account_id')
      .select('account.phone as phone')
      .where('projectCrew.project_id', '=', '1')
      .where('projectCrew.left_on', 'is', null)
      .where('crew.id', '!=', String(targetCrew.id))
      .executeTakeFirstOrThrow();
    const task = await cmd<Created>(coordinator, 'TASK_CREATE', {
      projectId: 1, areaId: Number(area.id), workTypeId: Number(type.id),
      name: `TC-04 Công việc khác Tổ ${suffix}`,
      plannedStartDate: '2026-11-03', dueDate: '2026-11-30', predecessorIds: [],
    });
    expect(task.response.status).toBe(200);
    expect((await cmd(coordinator, 'TASK_ASSIGN', { taskIds: [task.body.id], crewId: Number(targetCrew.id) })).response.status).toBe(200);

    const targetLeader = await db.selectFrom('crew_member as member')
      .innerJoin('account', 'account.id', 'member.account_id')
      .select('account.phone as phone')
      .where('member.crew_id', '=', String(targetCrew.id))
      .where('member.role', '=', 'LEADER')
      .where('member.valid_to', 'is', null)
      .executeTakeFirstOrThrow();
    const targetSession = await login(targetLeader.phone, 'Vinacon2026', 'MOBILE');
    const otherSession = await login(otherLeader.phone, 'Vinacon2026', 'MOBILE');
    expect((await q(targetSession, 'TASK', { taskId: task.body.id })).response.status).toBe(200);
    await expectError(q(otherSession, 'TASK', { taskId: task.body.id }), 'NOT_FOUND');
  });

  it('người không thuộc dự án không xem được dữ liệu của dự án', async () => {
    const admin = await login('0900000001');
    const phone = uniquePhone();
    const created = await cmd<Created>(admin, 'ACCOUNT_CREATE', {
      fullName: 'Tài khoản ngoài dự án TC-04', phone, isAdmin: false,
    });
    expect(created.response.status).toBe(200);
    const temporaryPassword = created.body.data?.tempPassword;
    expect(temporaryPassword).toBeTruthy();
    const otherProject = await cmd<Created>(admin, 'PROJECT_CREATE', {
      code: `T04-${Date.now()}`, name: 'Dự án ngoài phạm vi TC-04', managerAccountId: created.body.id,
    });
    expect(otherProject.response.status).toBe(200);
    const outsider = await login(phone, temporaryPassword!);
    expect((await cmd(outsider, 'AUTH_CHANGE_PASSWORD', {
      currentPassword: temporaryPassword!, newPassword: 'StrongPass8', confirmPassword: 'StrongPass8',
    })).response.status).toBe(200);
    await expectError(q(outsider, 'PROJECT', { projectId: 1 }), 'NOT_FOUND');
  });

  it('Điều phối viên không lập được Công việc ngoài khu vực được giao', async () => {
    const manager = await login('0900000002');
    const coordinator = await login('0900000003');
    const areas = await db.selectFrom('area').select(['id', 'code']).where('project_id', '=', '1').execute();
    const outsideArea = areas.find((area) => area.code === 'K3');
    const workType = await q<WorkType[]>(manager, 'WORK_TYPES', { projectId: 1, onlyUsable: true });
    const concrete = workType.body.find((item) => item.code === 'LCV-04');
    expect(outsideArea).toBeDefined();
    expect(concrete).toBeDefined();

    await expectError(cmd(coordinator, 'TASK_CREATE', {
      projectId: 1, areaId: Number(outsideArea!.id), workTypeId: concrete!.id,
      name: `TC-04 Ngoài khu vực ${Date.now()}`,
      plannedStartDate: '2026-11-03', dueDate: '2026-11-30', predecessorIds: [],
    }), 'FORBIDDEN');
  });

  it('người đồng thời là Tổ trưởng và QC không tự ghi kết quả kiểm', async () => {
    const manager = await login('0900000002');
    const coordinator = await login('0900000003');
    const area = await db.selectFrom('area').select('id').where('project_id', '=', '1').where('code', '=', 'K1').executeTakeFirstOrThrow();
    const type = await db.selectFrom('work_type').select('id').where('project_id', '=', '1').where('code', '=', 'LCV-04').executeTakeFirstOrThrow();
    const targetCrew = await db.selectFrom('crew').select('id').where('code', '=', 'TBT-01').executeTakeFirstOrThrow();
    const leaderRow = await db.selectFrom('crew_member as member')
      .innerJoin('account', 'account.id', 'member.account_id')
      .select(['account.id as accountId', 'account.phone as phone'])
      .where('member.crew_id', '=', String(targetCrew.id))
      .where('member.role', '=', 'LEADER')
      .where('member.valid_to', 'is', null)
      .executeTakeFirstOrThrow();
    const membership = await cmd(manager, 'MEMBER_ADD', {
      projectId: 1, accountId: Number(leaderRow.accountId), role: 'QC', areaIds: [],
    });
    expect(membership.response.status).toBe(200);
    const task = await cmd<Created>(coordinator, 'TASK_CREATE', {
      projectId: 1, areaId: Number(area.id), workTypeId: Number(type.id),
      name: `TC-04 Tự kiểm ${Date.now()}`,
      plannedStartDate: '2026-11-03', dueDate: '2026-11-30', predecessorIds: [],
    });
    expect(task.response.status).toBe(200);
    expect((await cmd(coordinator, 'TASK_ASSIGN', { taskIds: [task.body.id], crewId: Number(targetCrew.id) })).response.status).toBe(200);

    const leaderAndQc = await login(leaderRow.phone, 'Vinacon2026', 'MOBILE');
    expect((await cmd(leaderAndQc, 'TASK_ACCEPT', { taskId: task.body.id })).response.status).toBe(200);
    const point = await db.selectFrom('inspection_point as point')
      .innerJoin('task', 'task.catalog_version_id', 'point.version_id')
      .select('point.id')
      .where('task.id', '=', String(task.body.id))
      .where('point.timing', '=', 'BEFORE')
      .executeTakeFirstOrThrow();
    const criteria = await db.selectFrom('inspection_criterion')
      .select('id').where('point_id', '=', String(point.id)).execute();
    const request = await cmd<Created>(leaderAndQc, 'INSPECTION_REQUEST_BEFORE', {
      taskId: task.body.id, inspectionPointId: Number(point.id),
    });
    expect(request.response.status).toBe(200);

    await expectError(cmd(leaderAndQc, 'INSPECTION_RECORD', {
      requestId: request.body.id, conclusion: 'PASS',
      criteria: criteria.map((criterion) => ({ criterionId: Number(criterion.id), result: 'PASS' as const })),
      photos: [], clientUuid: randomUUID(), deviceTime: new Date().toISOString(),
    }), 'RULE', 'RL-05');
  });

  it('không có vai trò ứng dụng Công nhân', () => {
    expect(ROLES).not.toContain('WORKER');
    expect(PROJECT_ROLES).not.toContain('WORKER');
    expect(CREW_MEMBER_ROLES).toContain('WORKER');
  });
});
