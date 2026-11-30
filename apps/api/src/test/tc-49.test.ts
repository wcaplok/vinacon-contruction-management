import { beforeAll, describe, expect, it } from 'vitest';
import { COMMANDS, SCREENS } from '@vinacon/shared';
import { db } from '../db/kysely';
import { cmd, expectError, login, q, useTestDatabase, type Session } from './helpers';

useTestDatabase();

interface Created {
  ok: true;
  id: number;
}

interface AuditChange {
  field: string;
  fieldLabel: string;
  old: string | null;
  new: string | null;
}

interface AuditRow {
  id: number;
  occurredAt: string;
  deviceTime: string | null;
  actorId: number | null;
  actorName: string;
  actorRole: string | null;
  actorRoleLabel: string;
  action: string;
  actionLabel: string;
  objectType: string;
  objectTypeLabel: string;
  objectId: string;
  objectName: string | null;
  projectId: number | null;
  changes: AuditChange[];
  reason: string | null;
}

interface AuditPage {
  items: AuditRow[];
  total: number;
  page: number;
  pageSize: number;
  filterOptions: {
    actors: Array<{ id: number; label: string }>;
    actions: Array<{ value: string; label: string }>;
    objectTypes: Array<{ value: string; label: string }>;
  };
}

interface Setup {
  projectId: number;
  areaId: number;
  outsideAreaId: number;
  crewId: number;
  manager: Session;
  coordinator: Session;
  otherCoordinator: Session;
  qc: Session;
  leader: Session;
  admin: Session;
  workTypeId: number;
}

let setup: Setup;
let taskId: number;

describe('TC-49: Lịch sử thay đổi (FR-49)', () => {
  beforeAll(async () => {
    setup = await prepare();
  });

  it('hiển thị đủ giá trị cũ, mới và lý do khi đổi hạn, thu hồi, hủy Công việc', async () => {
    const created = await cmd<Created>(setup.coordinator, 'TASK_CREATE', {
      projectId: setup.projectId,
      areaId: setup.areaId,
      workTypeId: setup.workTypeId,
      name: `TC-49 lịch sử ${Date.now()}`,
      plannedStartDate: '2026-11-02',
      dueDate: '2026-11-10',
      predecessorIds: [],
    });
    expect(created.response.status).toBe(200);
    taskId = created.body.id;

    expect((await cmd(setup.coordinator, 'TASK_ASSIGN', { taskIds: [taskId], crewId: setup.crewId })).response.status).toBe(200);
    expect((await cmd(setup.coordinator, 'TASK_CHANGE_PLAN', {
      taskId,
      dueDate: '2026-11-15',
      reason: 'Chờ bê tông đạt cường độ',
    })).response.status).toBe(200);
    expect((await cmd(setup.coordinator, 'TASK_REVOKE', {
      taskId,
      reason: 'Tổ 1 điều chuyển sang hạng mục khác',
    })).response.status).toBe(200);
    expect((await cmd(setup.manager, 'TASK_CANCEL', {
      taskId,
      reason: 'Thay đổi thiết kế kết cấu',
    })).response.status).toBe(200);

    const history = await q<AuditPage>(setup.manager, 'AUDIT_LOG', {
      projectId: setup.projectId,
      objectType: 'task',
      objectId: String(taskId),
      page: 1,
      pageSize: 100,
    });
    expect(history.response.status).toBe(200);
    const eventTimes = history.body.items.map((item) => Date.parse(item.occurredAt));
    expect(eventTimes).toEqual([...eventTimes].sort((left, right) => right - left));

    const dueChange = history.body.items.find((row) => row.action === 'TASK_CHANGE_PLAN');
    expect(dueChange).toMatchObject({ actorName: 'Phạm Minh Đức', actorRole: 'COORDINATOR', reason: 'Chờ bê tông đạt cường độ' });
    expect(dueChange?.changes).toEqual(expect.arrayContaining([
      expect.objectContaining({ field: 'due_date', fieldLabel: 'Hạn', old: '10/11/2026', new: '15/11/2026' }),
    ]));

    const revoke = history.body.items.find((row) => row.action === 'REVOKE');
    expect(revoke).toMatchObject({ actionLabel: 'Thu hồi', reason: 'Tổ 1 điều chuyển sang hạng mục khác' });
    expect(revoke?.changes.length).toBeGreaterThan(0);

    const cancelled = history.body.items.find((row) => row.action === 'CANCEL');
    expect(cancelled).toMatchObject({ actionLabel: 'Hủy Công việc', reason: 'Thay đổi thiết kế kết cấu' });
    expect(cancelled?.changes).toEqual(expect.arrayContaining([
      expect.objectContaining({ field: 'status', fieldLabel: 'Trạng thái', new: 'Đã hủy' }),
    ]));
    for (const row of [dueChange, revoke, cancelled]) {
      expect(row).toMatchObject({
        occurredAt: expect.any(String),
        actorName: expect.any(String),
        actorRole: expect.any(String),
        objectType: expect.any(String),
        objectId: expect.any(String),
        changes: expect.any(Array),
      });
    }
    expect(history.body.filterOptions.objectTypes).toEqual(expect.arrayContaining([
      expect.objectContaining({ value: 'task', label: 'Công việc' }),
    ]));
  });

  it('giới hạn nhật ký theo vai trò và không cho sửa hoặc xóa', async () => {
    const screen = SCREENS.find((item) => item.code === 'MH-W05');
    expect(screen?.commands).toEqual([]);
    expect(Object.keys(COMMANDS)).not.toContain('AUDIT_LOG');

    const companyHistory = await q<AuditPage>(setup.admin, 'AUDIT_LOG', { page: 1, pageSize: 100 });
    expect(companyHistory.response.status).toBe(200);
    expect(companyHistory.body.items.every((row) => row.projectId === null || ['account', 'crew', 'crew_member', 'trade', 'project'].includes(row.objectType))).toBe(true);
    expect(JSON.stringify(companyHistory.body).toLowerCase()).not.toContain('password_hash');
    expect(JSON.stringify(companyHistory.body).toLowerCase()).not.toContain('token_hash');

    const adminProjectHistory = await q<AuditPage>(setup.admin, 'AUDIT_LOG', {
      projectId: setup.projectId,
      page: 1,
      pageSize: 100,
    });
    expect(adminProjectHistory.response.status).toBe(200);
    expect(adminProjectHistory.body.items.every((row) => row.projectId === setup.projectId)).toBe(true);
    expect(adminProjectHistory.body.items.every((row) => row.actorName.trim().length > 0)).toBe(true);
    await expectError(q(setup.qc, 'AUDIT_LOG', { projectId: setup.projectId }), 'FORBIDDEN');
    await expectError(q(setup.leader, 'AUDIT_LOG', { projectId: setup.projectId }), 'FORBIDDEN');

    await expect(db.updateTable('audit_log').set({ reason: 'không được sửa' }).where('id', '=', '-1').execute()).rejects.toBeDefined();
    await expect(db.deleteFrom('audit_log').where('id', '=', '-1').execute()).rejects.toBeDefined();
  });

  it('giới hạn lịch sử của Điều phối viên trong các khu vực được giao', async () => {
    const outsideAreaTask = await cmd<Created>(setup.otherCoordinator, 'TASK_CREATE', {
      projectId: setup.projectId,
      areaId: setup.outsideAreaId,
      workTypeId: setup.workTypeId,
      name: `TC-49 ngoài khu vực ${Date.now()}`,
      plannedStartDate: '2026-11-02',
      dueDate: '2026-11-10',
      predecessorIds: [],
    });
    expect(outsideAreaTask.response.status).toBe(200);

    const rows = await q<AuditPage>(setup.coordinator, 'AUDIT_LOG', {
      projectId: setup.projectId,
      objectType: 'task',
      page: 1,
      pageSize: 100,
    });
    expect(rows.response.status).toBe(200);
    expect(rows.body.items.every((row) => row.projectId === setup.projectId)).toBe(true);
    expect(rows.body.items.map((row) => row.objectId)).toContain(String(taskId));
    expect(rows.body.items.map((row) => row.objectId)).not.toContain(String(outsideAreaTask.body.id));
  });
});

async function prepare(): Promise<Setup> {
  const projectId = 1;
  const manager = await login('0900000002');
  const coordinator = await login('0900000003');
  const otherCoordinator = await login('0900000004');
  const qc = await login('0900000005');
  const leader = await login('0900000011', 'Vinacon2026', 'MOBILE');
  const admin = await login('0900000001');
  const area = await db.selectFrom('area').select('id')
    .where('project_id', '=', String(projectId)).where('code', '=', 'K1').executeTakeFirstOrThrow();
  const outsideArea = await db.selectFrom('area').select('id')
    .where('project_id', '=', String(projectId)).where('code', '=', 'K3').executeTakeFirstOrThrow();
  const crew = await db.selectFrom('project_crew as projectCrew')
    .innerJoin('crew', 'crew.id', 'projectCrew.crew_id')
    .innerJoin('crew_member as member', (join) => join.onRef('member.crew_id', '=', 'crew.id')
      .on('member.role', '=', 'LEADER').on('member.valid_to', 'is', null))
    .select('crew.id as id')
    .where('projectCrew.project_id', '=', String(projectId)).where('projectCrew.left_on', 'is', null)
    .where('crew.status', '=', 'ACTIVE').where('member.account_id', '=', String(leader.accountId))
    .executeTakeFirstOrThrow();

  const workType = await cmd<Created>(qc, 'WORK_TYPE_CREATE', {
    projectId,
    code: `TC49-${Date.now().toString().slice(-8)}`,
    name: 'Loại Công việc kiểm chứng lịch sử thay đổi',
  });
  expect(workType.response.status).toBe(200);
  const draft = await cmd<Created>(qc, 'CATALOG_DRAFT_CREATE', { workTypeId: workType.body.id });
  expect(draft.response.status).toBe(200);
  expect((await cmd(qc, 'CATALOG_DRAFT_SAVE', {
    versionId: draft.body.id,
    changeNote: 'Chuẩn bị danh mục có mục đích cho TC-49',
    checklistItems: [{ group: 'MATERIAL', content: 'Vật liệu đúng quy cách', isMandatory: true }],
    inspectionPoints: [{ name: 'Kiểm chứng hoàn thành', timing: 'AFTER', criteria: [{ content: 'Đúng bản vẽ' }] }],
  })).response.status).toBe(200);
  expect((await cmd(qc, 'CATALOG_SUBMIT', { versionId: draft.body.id })).response.status).toBe(200);
  expect((await cmd(manager, 'CATALOG_ISSUE', { versionId: draft.body.id })).response.status).toBe(200);

  return {
    projectId,
    areaId: Number(area.id),
    outsideAreaId: Number(outsideArea.id),
    crewId: Number(crew.id),
    manager,
    coordinator,
    otherCoordinator,
    qc,
    leader,
    admin,
    workTypeId: workType.body.id,
  };
}
