import { describe, expect, it } from 'vitest';
import { sql } from 'kysely';
import { db } from '../db/kysely';
import { withAction, type ActorCtx } from '../db/withAction';
import { cmd, expectError, login, q, uniquePhone, useTestDatabase, type Session } from './helpers';

useTestDatabase();

describe('TC-08: Tra cứu Tổ', () => {
  it('lọc Tổ theo nghề, trạng thái, từ khóa và dự án; mặc định tra cứu cấp công ty', async () => {
    const admin = await login('0900000001');
    const manager = await login('0900000002');
    const coordinator = await login('0900000003');
    const trades = await db.selectFrom('trade').select(['id', 'name']).execute();
    const steelTrade = trades.find((trade) => trade.name === 'Cốt thép');
    const concreteTrade = trades.find((trade) => trade.name === 'Bê tông');
    const unusedLeader = await db.selectFrom('account').select('id').where('phone', '=', '0900000004').executeTakeFirstOrThrow();
    const inactiveLeader = await db.selectFrom('account').select('id').where('phone', '=', '0900000006').executeTakeFirstOrThrow();
    const unassignedCrewId = await createCrew(admin, 'TC08-ACTIVE', 'Tổ FR-08 chưa vào dự án', Number(steelTrade?.id), Number(unusedLeader.id));
    const inactiveCrewId = await createCrew(admin, 'TC08-INACTIVE', 'Tổ FR-08 ngừng hoạt động', Number(concreteTrade?.id), Number(inactiveLeader.id));
    const deactivated = await cmd(admin, 'CREW_DEACTIVATE', { crewId: inactiveCrewId });
    expect(deactivated.response.ok).toBe(true);

    const project = await db.selectFrom('project').select('id').where('code', '=', 'NXA').executeTakeFirstOrThrow();
    const allForManager = await q<CrewList>(manager, 'CREWS', { page: 1, pageSize: 50 });
    const allForCoordinator = await q<CrewList>(coordinator, 'CREWS', { page: 1, pageSize: 50 });
    expect(allForManager.response.ok).toBe(true);
    expect(allForCoordinator.response.ok).toBe(true);
    expect(allForManager.body.items.map((crew) => crew.id)).toContain(unassignedCrewId);
    expect(allForCoordinator.body.items.map((crew) => crew.id)).toContain(unassignedCrewId);
    expect(allForManager.body.items.find((crew) => crew.id === unassignedCrewId)?.projectCodes).toEqual([]);

    const byTrade = await q<CrewList>(manager, 'CREWS', { page: 1, pageSize: 50, tradeId: Number(steelTrade?.id) });
    expect(byTrade.body.items.length).toBeGreaterThan(0);
    expect(byTrade.body.items.every((crew) => crew.tradeId === Number(steelTrade?.id))).toBe(true);
    expect(byTrade.body.items.map((crew) => crew.id)).toContain(unassignedCrewId);

    const active = await q<CrewList>(manager, 'CREWS', { page: 1, pageSize: 50, status: 'ACTIVE' });
    const inactive = await q<CrewList>(manager, 'CREWS', { page: 1, pageSize: 50, status: 'INACTIVE' });
    expect(active.body.items.every((crew) => crew.status === 'ACTIVE')).toBe(true);
    expect(active.body.items.map((crew) => crew.id)).toContain(unassignedCrewId);
    expect(inactive.body.items.map((crew) => crew.id)).toEqual([inactiveCrewId]);

    const activeView = await q<CrewList>(admin, 'CREWS', { page: 1, pageSize: 1, q: 'TC08-ACTIVE', view: 'OPEN' });
    const processedView = await q<CrewList>(admin, 'CREWS', { page: 1, pageSize: 1, q: 'TC08-INACTIVE', view: 'PROCESSED' });
    expect(activeView.body.items.map((crew) => crew.id)).toEqual([unassignedCrewId]);
    expect(activeView.body.viewCounts).toEqual({ open: 1, processed: 0, total: 1 });
    expect(processedView.body.items.map((crew) => crew.id)).toEqual([inactiveCrewId]);
    expect(processedView.body.viewCounts).toEqual({ open: 0, processed: 1, total: 1 });

    const byCode = await q<CrewList>(manager, 'CREWS', { page: 1, pageSize: 50, q: 'TCT-01' });
    const byName = await q<CrewList>(manager, 'CREWS', { page: 1, pageSize: 50, q: 'Tổ cốt thép 1' });
    const byLeader = await q<CrewList>(manager, 'CREWS', { page: 1, pageSize: 50, q: 'Vũ Văn Hùng' });
    expect(byCode.body.items.map((crew) => crew.code)).toContain('TCT-01');
    expect(byName.body.items.map((crew) => crew.code)).toContain('TCT-01');
    expect(byLeader.body.items.map((crew) => crew.code)).toContain('TCT-01');

    const projectCrews = await q<CrewList>(manager, 'CREWS', { page: 1, pageSize: 50, projectId: Number(project.id) });
    expect(projectCrews.body.items.map((crew) => crew.id)).toContain(await crewId('TCT-01'));
    expect(projectCrews.body.items.map((crew) => crew.id)).not.toContain(unassignedCrewId);
    expect(projectCrews.body.items.map((crew) => crew.id)).not.toContain(inactiveCrewId);
  });

  it('tổng hợp chất lượng trên mọi dự án, chỉ trả Công việc thuộc dự án người xem và bỏ phân công đã thu hồi', async () => {
    const admin = await login('0900000001');
    const manager = await login('0900000002');
    const coordinator = await login('0900000003');
    const qc = await login('0900000005');
    const project = await db.selectFrom('project').select('id').where('code', '=', 'NXA').executeTakeFirstOrThrow();
    const area = await db.selectFrom('area').select('id').where('project_id', '=', project.id).where('code', '=', 'K1').executeTakeFirstOrThrow();
    const workType = await db.selectFrom('work_type').select(['id', 'trade_id']).where('project_id', '=', project.id).where('code', '=', 'LCV-04').executeTakeFirstOrThrow();
    const version = await db.selectFrom('catalog_version').select('id').where('work_type_id', '=', workType.id).where('status', '=', 'EFFECTIVE').executeTakeFirstOrThrow();
    const beforePoint = await db.selectFrom('inspection_point').select('id').where('version_id', '=', version.id).where('timing', '=', 'BEFORE').executeTakeFirstOrThrow();
    const afterPoint = await db.selectFrom('inspection_point').select('id').where('version_id', '=', version.id).where('timing', '=', 'AFTER').executeTakeFirstOrThrow();
    const firstCrew = await db.selectFrom('crew').select('id').where('code', '=', 'TBT-01').executeTakeFirstOrThrow();
    const currentCrew = await db.selectFrom('crew').select('id').where('code', '=', 'TBT-02').executeTakeFirstOrThrow();
    const firstLeader = await crewLeaderAccountId(Number(firstCrew.id));
    const currentLeader = await crewLeaderAccountId(Number(currentCrew.id));

    const completedNxaTask = await createTask({
      actor: { accountId: coordinator.accountId, actingRole: 'COORDINATOR' },
      projectId: Number(project.id),
      areaId: Number(area.id),
      workTypeId: Number(workType.id),
      versionId: Number(version.id),
      createdBy: coordinator.accountId,
      name: 'Công việc Hoàn tất đã đổi Tổ theo TC-08',
    });
    await assignTask(completedNxaTask, Number(firstCrew.id), { accountId: coordinator.accountId, actingRole: 'COORDINATOR' });
    await acceptTask(completedNxaTask, firstLeader);
    await revokeAssignment(completedNxaTask, { accountId: coordinator.accountId, actingRole: 'COORDINATOR' });
    await assignTask(completedNxaTask, Number(currentCrew.id), { accountId: coordinator.accountId, actingRole: 'COORDINATOR' });
    await acceptTask(completedNxaTask, currentLeader);
    await recordMandatoryChecklist(completedNxaTask, Number(version.id), coordinator.accountId);
    await recordInspection(completedNxaTask, Number(currentCrew.id), Number(beforePoint.id), Number(version.id), qc.accountId, 'BEFORE', 'PASS');
    await changeTaskStatus(completedNxaTask, 'START', 'IN_PROGRESS', { accountId: currentLeader, actingRole: 'CREW_LEADER' });
    await changeTaskStatus(completedNxaTask, 'REPORT_DONE', 'CONSTRUCTION_DONE', { accountId: currentLeader, actingRole: 'CREW_LEADER' });
    await recordInspection(completedNxaTask, Number(currentCrew.id), Number(afterPoint.id), Number(version.id), qc.accountId, 'AFTER', 'PASS');
    await changeTaskStatus(completedNxaTask, 'INSPECT_PASS', 'PASSED', { accountId: qc.accountId, actingRole: 'QC' });
    await changeTaskStatus(completedNxaTask, 'SUBMIT_REPORT', 'CREW_REPORTED', { accountId: currentLeader, actingRole: 'CREW_LEADER' });
    await changeTaskStatus(completedNxaTask, 'CONFIRM_COMPLETE', 'COMPLETED', { accountId: manager.accountId, actingRole: 'PROJECT_MANAGER' });

    const failedTask = await createTask({
      actor: { accountId: coordinator.accountId, actingRole: 'COORDINATOR' },
      projectId: Number(project.id),
      areaId: Number(area.id),
      workTypeId: Number(workType.id),
      versionId: Number(version.id),
      createdBy: coordinator.accountId,
      name: 'Công việc có lần kiểm Không đạt theo TC-08',
    });
    await assignTask(failedTask, Number(currentCrew.id), { accountId: coordinator.accountId, actingRole: 'COORDINATOR' });
    await acceptTask(failedTask, currentLeader);
    const externalFailure = await recordInspection(failedTask, Number(currentCrew.id), Number(beforePoint.id), Number(version.id), qc.accountId, 'BEFORE', 'FAIL');
    const externalIssueId = await createClosedExternalIssue(externalFailure, failedTask, Number(currentCrew.id), manager.accountId, coordinator.accountId, qc.accountId);
    expect(externalIssueId).toBeGreaterThan(0);
    await recordInspection(failedTask, Number(currentCrew.id), Number(beforePoint.id), Number(version.id), qc.accountId, 'BEFORE', 'FAIL');

    const noDataCrewId = await createCrew(
      admin,
      'TC08-NODATA',
      'Tổ FR-08 chưa có số liệu',
      Number(workType.trade_id),
      Number((await db.selectFrom('account').select('id').where('phone', '=', '0900000006').executeTakeFirstOrThrow()).id),
    );
    const emptyProfile = await q<CrewProfile>(manager, 'CREW_PROFILE', { crewId: noDataCrewId });
    expect(emptyProfile.body.stats).toMatchObject({ completedTasks: 0, firstPassRate: null, reworkCount: 0 });
    expect(emptyProfile.body.tasks).toEqual([]);
    expect(emptyProfile.body.crew.leader?.phone).toBeNull();
    expect(emptyProfile.body.leaderHistory.every((leader) => leader.phone === null)).toBe(true);

    const p2Manager = await createP2Manager(admin);
    const p2 = await createSecondProject(admin, p2Manager.accountId, Number(qc.accountId), Number(currentCrew.id), Number(workType.trade_id));
    const p2Task = await createCompletedP2Task(p2, p2Manager.accountId, Number(currentCrew.id), currentLeader, Number(qc.accountId));

    const managerProfile = await q<CrewProfile>(manager, 'CREW_PROFILE', { crewId: Number(currentCrew.id) });
    expect(managerProfile.body.stats).toMatchObject({
      completedTasks: 2,
      firstPassRate: 75,
      firstPassPassed: 3,
      firstPassTotal: 4,
      reworkCount: 1,
      inspectionTotal: 5,
      inspectionPassed: 3,
      inspectionFailed: 2,
    });
    expect(managerProfile.body.tasks.map((task) => task.id)).toContain(completedNxaTask);
    expect(managerProfile.body.tasks.map((task) => task.id)).toContain(failedTask);
    expect(managerProfile.body.tasks.map((task) => task.id)).not.toContain(p2Task);
    expect(managerProfile.body.crew.leader?.phone).toBeTruthy();

    const oldCrewProfile = await q<CrewProfile>(manager, 'CREW_PROFILE', { crewId: Number(firstCrew.id) });
    expect(oldCrewProfile.body.stats.completedTasks).toBe(0);
    expect(oldCrewProfile.body.tasks.map((task) => task.id)).not.toContain(completedNxaTask);

    const p2Profile = await q<CrewProfile>(p2Manager, 'CREW_PROFILE', { crewId: Number(currentCrew.id) });
    expect(p2Profile.body.stats.completedTasks).toBe(2);
    expect(p2Profile.body.tasks.map((task) => task.id)).toEqual([p2Task]);
    expect(p2Profile.body.crew.leader?.phone).toBeTruthy();

    const noSharedProjectProfile = await q<CrewProfile>(p2Manager, 'CREW_PROFILE', { crewId: await crewId('TCT-01') });
    expect(noSharedProjectProfile.body.crew.leader?.phone).toBeNull();
    expect(noSharedProjectProfile.body.leaderHistory.every((leader) => leader.phone === null)).toBe(true);

    const companyList = await q<CrewList>(manager, 'CREWS', { page: 1, pageSize: 50 });
    const currentCrewRow = companyList.body.items.find((crew) => crew.id === Number(currentCrew.id));
    expect(currentCrewRow?.projectCodes).toEqual(expect.arrayContaining(['NXA', p2.code]));
    await expectError(q(manager, 'CREWS', { page: 1, pageSize: 50, projectId: p2.id }), 'NOT_FOUND');
  });

  it('chỉ cho phép đúng vai trò và kênh Web tra cứu Tổ', async () => {
    const admin = await login('0900000001');
    const manager = await login('0900000002');
    const coordinator = await login('0900000003');
    const qcWeb = await login('0900000005');
    const qcMobile = await login('0900000005', 'Vinacon2026', 'MOBILE');
    const managerMobile = await login('0900000002', 'Vinacon2026', 'MOBILE');
    const coordinatorMobile = await login('0900000003', 'Vinacon2026', 'MOBILE');
    const crewLeaderMobile = await login('0900000011', 'Vinacon2026', 'MOBILE');
    const crew = await crewId('TCT-01');

    for (const session of [admin, manager, coordinator]) {
      expect((await q(session, 'CREWS', { page: 1, pageSize: 1 })).response.ok).toBe(true);
      expect((await q(session, 'CREW_PROFILE', { crewId: crew })).response.ok).toBe(true);
    }
    for (const session of [qcWeb, qcMobile, managerMobile, coordinatorMobile, crewLeaderMobile]) {
      await expectError(q(session, 'CREWS', { page: 1, pageSize: 1 }), 'FORBIDDEN');
      await expectError(q(session, 'CREW_PROFILE', { crewId: crew }), 'FORBIDDEN');
    }
  });
});

interface CrewList {
  items: Array<{ id: number; code: string; tradeId: number; status: 'ACTIVE' | 'INACTIVE'; projectCodes: string[] }>;
  total: number;
  viewCounts: { open: number; processed: number; total: number };
}

interface CrewProfile {
  crew: { leader: { phone: string | null } | null };
  leaderHistory: Array<{ phone: string | null }>;
  stats: {
    completedTasks: number;
    firstPassRate: number | null;
    firstPassPassed: number;
    firstPassTotal: number;
    reworkCount: number;
    inspectionTotal: number;
    inspectionPassed: number;
    inspectionFailed: number;
  };
  tasks: Array<{ id: number }>;
}

interface TaskInput {
  actor: ActorCtx;
  projectId: number;
  areaId: number;
  workTypeId: number;
  versionId: number;
  createdBy: number;
  name: string;
}

interface SecondProject {
  id: number;
  code: string;
  areaId: number;
  workTypeId: number;
  versionId: number;
  afterPointId: number;
  qualityControlId: number;
}

async function createCrew(admin: Session, code: string, name: string, tradeId: number, leaderAccountId: number): Promise<number> {
  const result = await cmd<{ id: number }>(admin, 'CREW_CREATE', { code, name, tradeId, leaderAccountId });
  expect(result.response.ok).toBe(true);
  return result.body.id;
}

async function crewId(code: string): Promise<number> {
  const crew = await db.selectFrom('crew').select('id').where('code', '=', code).executeTakeFirstOrThrow();
  return Number(crew.id);
}

async function crewLeaderAccountId(id: number): Promise<number> {
  const leader = await db.selectFrom('crew_member').select('account_id').where('crew_id', '=', String(id)).where('role', '=', 'LEADER').where('valid_to', 'is', null).executeTakeFirstOrThrow();
  return Number(leader.account_id);
}

async function createTask(input: TaskInput): Promise<number> {
  const today = await databaseToday();
  return withAction(input.actor, 'TASK_CREATE', async (trx) => {
    const task = await trx.insertInto('task').values({
      project_id: String(input.projectId),
      area_id: String(input.areaId),
      work_type_id: String(input.workTypeId),
      catalog_version_id: String(input.versionId),
      code: `TC08-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      name: input.name,
      planned_start_date: today,
      due_date: offsetDate(today, 5),
      created_by: String(input.createdBy),
    }).returning('id').executeTakeFirstOrThrow();
    return Number(task.id);
  });
}

async function assignTask(taskId: number, crewId: number, actor: ActorCtx): Promise<void> {
  await withAction(actor, 'ASSIGN', async (trx) => {
    await trx.insertInto('crew_assignment').values({ task_id: String(taskId), crew_id: String(crewId), assigned_by: String(actor.accountId) }).execute();
    await trx.updateTable('task').set({ status: 'AWAITING_ACCEPTANCE' }).where('id', '=', String(taskId)).execute();
  });
}

async function acceptTask(taskId: number, leaderAccountId: number): Promise<void> {
  await withAction({ accountId: leaderAccountId, actingRole: 'CREW_LEADER' }, 'ACCEPT', async (trx) => {
    await trx.updateTable('crew_assignment').set({ accepted_by: String(leaderAccountId), accepted_at: new Date() }).where('task_id', '=', String(taskId)).where('revoked_at', 'is', null).execute();
    await trx.updateTable('task').set({ status: 'ACCEPTED' }).where('id', '=', String(taskId)).execute();
  });
}

async function revokeAssignment(taskId: number, actor: ActorCtx): Promise<void> {
  await withAction(actor, 'REVOKE', async (trx) => {
    await trx.updateTable('crew_assignment').set({
      revoked_by: String(actor.accountId),
      revoked_at: new Date(),
      revoke_reason: 'Thu hồi để kiểm tra phạm vi Tổ tại TC-08',
    }).where('task_id', '=', String(taskId)).where('revoked_at', 'is', null).execute();
    await trx.updateTable('task').set({ status: 'UNASSIGNED' }).where('id', '=', String(taskId)).execute();
  }, { reason: 'Thu hồi để kiểm tra phạm vi Tổ tại TC-08' });
}

async function changeTaskStatus(
  taskId: number,
  action: string,
  status: 'IN_PROGRESS' | 'CONSTRUCTION_DONE' | 'PASSED' | 'CREW_REPORTED' | 'COMPLETED',
  actor: ActorCtx,
): Promise<void> {
  await withAction(actor, action, async (trx) => {
    await trx.updateTable('task').set({ status }).where('id', '=', String(taskId)).execute();
  });
}

async function recordMandatoryChecklist(taskId: number, versionId: number, accountId: number): Promise<void> {
  const items = await db.selectFrom('checklist_item').select('id').where('version_id', '=', String(versionId)).where('is_mandatory', '=', true).execute();
  if (items.length === 0) return;
  await withAction({ accountId, actingRole: 'COORDINATOR' }, 'CHECKLIST', async (trx) => {
    await trx.insertInto('checklist_result').values(items.map((item) => ({
      task_id: String(taskId),
      checklist_item_id: String(item.id),
      version_id: String(versionId),
      result: 'PASS' as const,
      recorded_by: String(accountId),
      recorded_at: new Date(),
    }))).execute();
  });
}

async function recordInspection(
  taskId: number,
  crewId: number,
  pointId: number,
  versionId: number,
  inspectorId: number,
  requestType: 'BEFORE' | 'AFTER',
  conclusion: 'PASS' | 'FAIL',
): Promise<number> {
  const criteria = await db.selectFrom('inspection_criterion').select('id').where('point_id', '=', String(pointId)).orderBy('sort_order').execute();
  const recordedAt = new Date(Date.now() + Math.floor(Math.random() * 1000));
  return withAction({ accountId: inspectorId, actingRole: 'QC' }, 'INSPECTION_RECORD', async (trx) => {
    const request = await trx.insertInto('inspection_request').values({
      task_id: String(taskId),
      inspection_point_id: String(pointId),
      version_id: String(versionId),
      request_type: requestType,
      created_by: String(inspectorId),
    }).returning('id').executeTakeFirstOrThrow();
    const inspection = await trx.insertInto('inspection').values({
      request_id: String(request.id),
      task_id: String(taskId),
      inspection_point_id: String(pointId),
      crew_id: String(crewId),
      inspector_id: String(inspectorId),
      recorded_at: recordedAt,
      conclusion,
    }).returning('id').executeTakeFirstOrThrow();
    const results = await trx.insertInto('criterion_result').values(criteria.map((criterion, index) => {
      const failed = conclusion === 'FAIL' && index === 0;
      return {
        inspection_id: String(inspection.id),
        criterion_id: String(criterion.id),
        result: failed ? 'FAIL' as const : 'PASS' as const,
        defect_description: failed ? 'Sai lệch tạo dữ liệu kiểm thử TC-08' : null,
      };
    })).returning(['id', 'result']).execute();
    if (conclusion === 'FAIL') {
      const failedResult = results.find((result) => result.result === 'FAIL');
      if (!failedResult) throw new Error('Thiếu kết quả tiêu chí Không đạt cho dữ liệu TC-08');
      await trx.insertInto('inspection_photo').values({
        inspection_id: String(inspection.id),
        criterion_result_id: String(failedResult.id),
        file_key: `tc08/inspection-${inspection.id}.jpg`,
        file_sha256: 'a'.repeat(64),
        mime_type: 'image/jpeg',
        size_bytes: 1,
        taken_at: recordedAt,
        taken_by: String(inspectorId),
      }).execute();
    }
    return Number(inspection.id);
  });
}

async function createClosedExternalIssue(
  inspectionId: number,
  taskId: number,
  crewId: number,
  managerId: number,
  coordinatorId: number,
  reporterId: number,
): Promise<number> {
  const issue = await withAction({ accountId: managerId, actingRole: 'PROJECT_MANAGER' }, 'ISSUE_CREATE', async (trx) => {
    return trx.insertInto('issue').values({
      task_id: String(taskId),
      crew_id: String(crewId),
      category: 'MATERIAL',
      level: 'CREW',
      content: 'Nguyên nhân ngoài Tổ cần loại khỏi số lần làm lại TC-08',
      inspection_id: String(inspectionId),
      reporter_id: String(reporterId),
      handler_id: String(coordinatorId),
      external_cause: true,
      external_cause_by: String(managerId),
      external_cause_at: new Date(),
      recorded_at: new Date(),
    }).returning('id').executeTakeFirstOrThrow();
  });
  await withAction({ accountId: coordinatorId, actingRole: 'COORDINATOR' }, 'ISSUE_ACCEPT', async (trx) => {
    await trx.updateTable('issue').set({ status: 'IN_PROGRESS' }).where('id', '=', String(issue.id)).execute();
  });
  await withAction({ accountId: coordinatorId, actingRole: 'COORDINATOR' }, 'ISSUE_RESOLVE', async (trx) => {
    await trx.updateTable('issue').set({ status: 'RESOLVED', resolution: 'Đã ghi nhận nguyên nhân ngoài Tổ.' }).where('id', '=', String(issue.id)).execute();
  });
  await withAction({ accountId: managerId, actingRole: 'PROJECT_MANAGER' }, 'ISSUE_CLOSE', async (trx) => {
    await trx.updateTable('issue').set({ status: 'CLOSED' }).where('id', '=', String(issue.id)).execute();
  });
  return Number(issue.id);
}

async function createP2Manager(admin: Session): Promise<Session> {
  const phone = uniquePhone();
  const account = await cmd<{ id: number; data: { tempPassword: string } }>(admin, 'ACCOUNT_CREATE', {
    fullName: 'Quản lý dự án TC-08',
    phone,
    isAdmin: false,
  });
  expect(account.response.ok).toBe(true);
  const temporaryPassword = account.body.data.tempPassword;
  const temporarySession = await login(phone, temporaryPassword);
  const changedPassword = await cmd(temporarySession, 'AUTH_CHANGE_PASSWORD', {
    currentPassword: temporaryPassword,
    newPassword: 'StrongPass8',
    confirmPassword: 'StrongPass8',
  });
  expect(changedPassword.response.ok).toBe(true);
  return login(phone, 'StrongPass8');
}

async function createSecondProject(
  admin: Session,
  managerId: number,
  qualityControlId: number,
  crewId: number,
  tradeId: number,
): Promise<SecondProject> {
  const today = await databaseToday();
  const code = `P2-${Date.now()}`;
  const project = await withAction({ accountId: admin.accountId, actingRole: 'ADMIN' }, 'PROJECT_CREATE', async (trx) => {
    const created = await trx.insertInto('project').values({
      code,
      name: 'Dự án TC-08 khác phạm vi',
      location: 'Khu thử nghiệm TC-08',
      investor: 'Chủ đầu tư kiểm thử',
      planned_start_date: today,
      planned_end_date: offsetDate(today, 30),
      created_by: String(admin.accountId),
    }).returning('id').executeTakeFirstOrThrow();
    await trx.insertInto('project_threshold').values({ project_id: String(created.id) }).onConflict((conflict) => conflict.column('project_id').doNothing()).execute();
    await trx.insertInto('project_member').values([
      { project_id: String(created.id), account_id: String(managerId), role: 'PROJECT_MANAGER' },
      { project_id: String(created.id), account_id: String(qualityControlId), role: 'QC' },
    ]).execute();
    return Number(created.id);
  });

  const structure = await withAction({ accountId: managerId, actingRole: 'PROJECT_MANAGER' }, 'PROJECT_STRUCTURE', async (trx) => {
    const section = await trx.insertInto('project_section').values({ project_id: String(project), code: 'TC08', name: 'Hạng mục TC-08' }).returning('id').executeTakeFirstOrThrow();
    const area = await trx.insertInto('area').values({
      section_id: String(section.id), project_id: String(project), code: 'A1', name: 'Khu vực TC-08',
    }).returning('id').executeTakeFirstOrThrow();
    const workType = await trx.insertInto('work_type').values({
      project_id: String(project), code: 'TC08-WT', name: 'Công việc TC-08', trade_id: tradeId,
    }).returning('id').executeTakeFirstOrThrow();
    const version = await trx.insertInto('catalog_version').values({
      work_type_id: String(workType.id), version_no: 1, drafted_by: String(qualityControlId), change_note: 'Danh mục phục vụ TC-08',
    }).returning('id').executeTakeFirstOrThrow();
    const point = await trx.insertInto('inspection_point').values({
      version_id: String(version.id), name: 'Kiểm tra hoàn thành TC-08', timing: 'AFTER', sort_order: 1,
    }).returning('id').executeTakeFirstOrThrow();
    await trx.insertInto('inspection_criterion').values({ point_id: String(point.id), content: 'Chất lượng đạt yêu cầu TC-08', sort_order: 1 }).execute();
    return { areaId: Number(area.id), workTypeId: Number(workType.id), versionId: Number(version.id), afterPointId: Number(point.id) };
  });

  await withAction({ accountId: qualityControlId, actingRole: 'QC' }, 'SUBMIT', async (trx) => {
    await trx.updateTable('catalog_version').set({ status: 'PENDING' }).where('id', '=', String(structure.versionId)).execute();
  });
  await withAction({ accountId: managerId, actingRole: 'PROJECT_MANAGER' }, 'ISSUE', async (trx) => {
    await trx.updateTable('catalog_version').set({ status: 'EFFECTIVE', issued_by: String(managerId), issued_at: new Date() }).where('id', '=', String(structure.versionId)).execute();
  });
  await withAction({ accountId: managerId, actingRole: 'PROJECT_MANAGER' }, 'ACTIVATE', async (trx) => {
    await trx.updateTable('project').set({ status: 'ACTIVE' }).where('id', '=', String(project)).execute();
  });
  await withAction({ accountId: managerId, actingRole: 'PROJECT_MANAGER' }, 'PROJECT_CREW_ADD', async (trx) => {
    await trx.insertInto('project_crew').values({ project_id: String(project), crew_id: String(crewId), joined_on: today }).execute();
  });
  return { id: project, code, ...structure, qualityControlId };
}

async function createCompletedP2Task(project: SecondProject, managerId: number, crewId: number, leaderId: number, qcId: number): Promise<number> {
  const taskId = await createTask({
    actor: { accountId: managerId, actingRole: 'PROJECT_MANAGER' },
    projectId: project.id,
    areaId: project.areaId,
    workTypeId: project.workTypeId,
    versionId: project.versionId,
    createdBy: managerId,
    name: 'Công việc Hoàn tất của dự án khác TC-08',
  });
  await assignTask(taskId, crewId, { accountId: managerId, actingRole: 'PROJECT_MANAGER' });
  await acceptTask(taskId, leaderId);
  await changeTaskStatus(taskId, 'START', 'IN_PROGRESS', { accountId: leaderId, actingRole: 'CREW_LEADER' });
  await changeTaskStatus(taskId, 'REPORT_DONE', 'CONSTRUCTION_DONE', { accountId: leaderId, actingRole: 'CREW_LEADER' });
  await recordInspection(taskId, crewId, project.afterPointId, project.versionId, qcId, 'AFTER', 'PASS');
  await changeTaskStatus(taskId, 'INSPECT_PASS', 'PASSED', { accountId: qcId, actingRole: 'QC' });
  await changeTaskStatus(taskId, 'SUBMIT_REPORT', 'CREW_REPORTED', { accountId: leaderId, actingRole: 'CREW_LEADER' });
  await changeTaskStatus(taskId, 'CONFIRM_COMPLETE', 'COMPLETED', { accountId: managerId, actingRole: 'PROJECT_MANAGER' });
  return taskId;
}

async function databaseToday(): Promise<string> {
  const result = await sql<{ today: string }>`SELECT vinacon.vn_today()::text AS today`.execute(db);
  if (result.rows[0]?.today) return result.rows[0].today;
  throw new Error('Không đọc được ngày kiểm thử của CSDL');
}

function offsetDate(value: string, days: number): string {
  const date = new Date(`${value}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}
