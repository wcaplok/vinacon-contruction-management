import { describe, expect, it } from 'vitest';
import { db } from '../db/kysely';
import { withAction, type ActorCtx } from '../db/withAction';
import { cmd, expectError, getError, login, q, useTestDatabase, type ApiErrorBody, type Session } from './helpers';

useTestDatabase();

describe('TC-09: Quản lý dự án', () => {
  it('TP-09 ưu tiên thời điểm tạo và chỉ dùng ID để phân thứ tự khi trùng thời điểm', async () => {
    const admin = await login('0900000001');
    const manager = await login('0900000002');
    const [first, second, older] = await withAction({ accountId: admin.accountId, actingRole: 'ADMIN' }, 'PROJECT_CREATE', async (trx) => {
      const rows = await trx.insertInto('project').values([
        { code: 'TP09-A', name: 'Khu A', created_at: '2026-10-10T08:00:00Z', created_by: String(admin.accountId) },
        { code: 'TP09-B', name: 'Khu B', created_at: '2026-10-10T08:00:00Z', created_by: String(admin.accountId) },
        { code: 'TP09-C', name: 'Khu C', created_at: '2026-10-09T08:00:00Z', created_by: String(admin.accountId) },
      ]).returning('id').execute();
      await trx.insertInto('project_member').values(rows.map(row => ({
        project_id: row.id, account_id: String(manager.accountId), role: 'PROJECT_MANAGER',
      }))).execute();
      return rows.map(row => Number(row.id));
    });
    const expected = [second, first, older];
    const response = await q<{ projects: { id: number }[] }>(manager, 'ME');
    expect(response.body.projects.map(p => p.id).filter(id => expected.includes(id))).toEqual(expected);
  });

  it('tạo, cập nhật, kích hoạt, tạm dừng, tiếp tục, kết thúc và mở lại dự án', async () => {
    const admin = await login('0900000001');
    const manager = await login('0900000002');
    const qc = await login('0900000005');

    const created = await cmd<{ ok: true; id: number }>(admin, 'PROJECT_CREATE', {
      code: 'DA-09',
      name: 'Nhà máy Cơ khí Khu B',
      managerAccountId: manager.accountId,
    });
    expect(created.response.status).toBe(200);
    expect(created.body.ok).toBe(true);
    const projectId = created.body.id;
    const activeView = await q<{ items: Array<{ id: number; status: string }>; total: number; viewCounts: { open: number; processed: number; total: number } }>(admin, 'PROJECTS', {
      page: 1, pageSize: 1, view: 'OPEN', q: 'DA-09',
    });
    expect(activeView.body.items.map(({ id, status }) => ({ id, status }))).toEqual([{ id: projectId, status: 'PREPARING' }]);
    expect(activeView.body.viewCounts).toEqual({ open: 1, processed: 0, total: 1 });
    const newest = (await q<{ projects: { id: number }[] }>(manager, 'ME')).body.projects;
    expect(newest[0]?.id).toBe(projectId);
    const mobileLogin = await cmd<{ me: { projects: { id: number }[] } }>(null, 'AUTH_LOGIN', {
      phone: '0900000002', password: 'Vinacon2026', channel: 'MOBILE', devicePlatform: 'ANDROID',
    });
    expect(mobileLogin.body.me.projects.map(project => project.id)).toEqual(newest.map(project => project.id));

    const projectRow = await db.selectFrom('project').select(['status', 'created_by']).where('id', '=', String(projectId)).executeTakeFirstOrThrow();
    expect(projectRow.status).toBe('PREPARING');
    expect(Number(projectRow.created_by)).toBe(admin.accountId);
    const assignedManager = await db.selectFrom('project_member').select(['account_id', 'role', 'valid_to']).where('project_id', '=', String(projectId)).executeTakeFirstOrThrow();
    expect(Number(assignedManager.account_id)).toBe(manager.accountId);
    expect(assignedManager.role).toBe('PROJECT_MANAGER');
    expect(assignedManager.valid_to).toBeNull();
    const thresholds = await db.selectFrom('project_threshold').selectAll().where('project_id', '=', String(projectId)).executeTakeFirstOrThrow();
    expect([
      thresholds.acceptance_wait_hours,
      thresholds.due_soon_days,
      thresholds.issue_resolve_hours,
      thresholds.review_wait_hours,
      thresholds.inspection_wait_hours,
      thresholds.consecutive_fail_limit,
    ]).toEqual([24, 2, 48, 24, 24, 3]);
    const audit = await db.selectFrom('audit_log').select('id').where('object_type', '=', 'project').where('object_id', '=', String(projectId)).execute();
    expect(audit.length).toBeGreaterThan(0);

    await expectError(cmd(admin, 'PROJECT_CREATE', { code: 'DA-09', name: 'Trùng mã', managerAccountId: manager.accountId }), 'CONFLICT', 'uq_project_code');
    await expectError(cmd(manager, 'PROJECT_CREATE', { code: 'DA-09-X', name: 'Không có quyền', managerAccountId: manager.accountId }), 'FORBIDDEN');

    const list = await q<Array<{ id: number; investor: string | null; plannedStartDate: string | null; managerName: string | null }>>(admin, 'PROJECTS');
    const row = list.body.find((item) => item.id === projectId);
    expect(row).toMatchObject({ id: projectId, managerName: 'Trần Văn Quang' });

    const updated = await cmd(manager, 'PROJECT_UPDATE', {
      projectId,
      location: 'Khu công nghiệp B',
      investor: 'Công ty Minh Phát',
      plannedStartDate: '2026-10-25',
      plannedEndDate: '2027-04-30',
      description: 'Dự án phục vụ kịch bản TC-09',
    });
    expect(updated.response.ok).toBe(true);
    await expectError(cmd(manager, 'PROJECT_UPDATE', {
      projectId,
      plannedStartDate: '2027-01-01',
      plannedEndDate: '2026-12-31',
    }), 'VALIDATION', 'ck_project_dates');

    const info = await q<ProjectInfo>(manager, 'PROJECT', { projectId });
    expect(info.response.ok).toBe(true);
    expect(info.body.project).toMatchObject({ code: 'DA-09', status: 'PREPARING', investor: 'Công ty Minh Phát' });
    expect(info.body.thresholds.acceptanceWaitHours).toBe(24);
    expect(info.body.allowedProjectActions).toEqual(['PROJECT_UPDATE', 'PROJECT_ACTIVATE']);

    const missingQc = await cmd(manager, 'PROJECT_ACTIVATE', { projectId });
    const missingQcError = await getError(missingQc);
    expect(missingQc.response.status).toBe(422);
    expect(missingQcError).toMatchObject({ code: 'RULE', rule: 'FR-09', message: 'Dự án chưa có QC hiệu lực' });
    expect((missingQcError as ApiErrorWithBlockers).blockers).toEqual([
      expect.objectContaining({ kind: 'MISSING_QC', refId: projectId, screen: 'MH-W08' }),
    ]);

    const project = await db.selectFrom('project').select('id').where('code', '=', 'NXA').executeTakeFirstOrThrow();
    const area = await db.selectFrom('area').select('id').where('project_id', '=', project.id).executeTakeFirstOrThrow();
    const workType = await db.selectFrom('work_type').select('id').where('project_id', '=', project.id).where('code', '=', 'LCV-04').executeTakeFirstOrThrow();
    const version = await db.selectFrom('catalog_version').select('id').where('work_type_id', '=', workType.id).where('status', '=', 'EFFECTIVE').executeTakeFirstOrThrow();
    const taskRefs = { areaId: Number(area.id), workTypeId: Number(workType.id), versionId: Number(version.id) };
    await expectTaskCreationBlocked(projectId, manager, taskRefs);

    await withAction({ accountId: admin.accountId, actingRole: 'ADMIN' }, 'MEMBER_ADD', (trx) =>
      trx.insertInto('project_member').values({ project_id: String(projectId), account_id: String(qc.accountId), role: 'QC' }).execute().then(() => undefined),
    );
    const activated = await cmd(manager, 'PROJECT_ACTIVATE', { projectId });
    expect(activated.response.ok).toBe(true);
    expect((await db.selectFrom('project').select('status').where('id', '=', String(projectId)).executeTakeFirstOrThrow()).status).toBe('ACTIVE');

    await expectError(cmd(manager, 'PROJECT_SUSPEND', { projectId, reason: '' }), 'VALIDATION');
    const suspended = await cmd(manager, 'PROJECT_SUSPEND', { projectId, reason: 'Tạm dừng theo kịch bản TC-09' });
    expect(suspended.response.ok).toBe(true);
    await expectTaskCreationBlocked(projectId, manager, taskRefs);
    expect((await q<ProjectInfo>(manager, 'PROJECT', { projectId })).body.allowedProjectActions).toEqual(['PROJECT_UPDATE', 'PROJECT_RESUME', 'PROJECT_CLOSE']);

    const resumed = await cmd(manager, 'PROJECT_RESUME', { projectId });
    expect(resumed.response.ok).toBe(true);
    const closed = await cmd(manager, 'PROJECT_CLOSE', { projectId, reason: 'Kết thúc dự án kiểm chứng TC-09' });
    expect(closed.response.ok).toBe(true);
    const processedView = await q<{ items: Array<{ id: number; status: string }>; total: number; viewCounts: { open: number; processed: number; total: number } }>(admin, 'PROJECTS', {
      page: 1, pageSize: 1, view: 'PROCESSED', q: 'DA-09',
    });
    expect(processedView.body.items.map(({ id, status }) => ({ id, status }))).toEqual([{ id: projectId, status: 'CLOSED' }]);
    expect(processedView.body.viewCounts).toEqual({ open: 0, processed: 1, total: 1 });
    expect((await q<ProjectInfo>(manager, 'PROJECT', { projectId })).body.allowedProjectActions).toEqual(['PROJECT_REOPEN']);
    await expectError(cmd(manager, 'PROJECT_UPDATE', { projectId, location: 'Không được sửa sau khi kết thúc' }), 'RULE', 'FR-09');
    await expectError(cmd(manager, 'PROJECT_REOPEN', { projectId, reason: '' }), 'VALIDATION');
    const reopened = await cmd(manager, 'PROJECT_REOPEN', { projectId, reason: 'Mở lại theo kịch bản TC-09' });
    expect(reopened.response.ok).toBe(true);
    expect((await db.selectFrom('project').select('status').where('id', '=', String(projectId)).executeTakeFirstOrThrow()).status).toBe('ACTIVE');
  });

  it('chặn kết thúc khi còn Công việc hoặc vướng mắc, rồi chuyển người xử lý khi thay Quản lý dự án', async () => {
    const admin = await login('0900000001');
    const manager = await login('0900000002');
    const coordinator = await login('0900000003');
    const project = await db.selectFrom('project').select('id').where('code', '=', 'NXA').executeTakeFirstOrThrow();
    const area = await db.selectFrom('area').select('id').where('project_id', '=', project.id).where('code', '=', 'K1').executeTakeFirstOrThrow();
    const workType = await db.selectFrom('work_type').select('id').where('project_id', '=', project.id).where('code', '=', 'LCV-04').executeTakeFirstOrThrow();
    const version = await db.selectFrom('catalog_version').select('id').where('work_type_id', '=', workType.id).where('status', '=', 'EFFECTIVE').executeTakeFirstOrThrow();
    const taskId = await createOpenTask(Number(project.id), Number(area.id), Number(workType.id), Number(version.id), coordinator.accountId);
    const issue = await withAction({ accountId: manager.accountId, actingRole: 'PROJECT_MANAGER' }, 'ISSUE_CREATE', async (trx) =>
      trx.insertInto('issue').values({
        task_id: String(taskId),
        category: 'MATERIAL',
        level: 'PROJECT',
        content: 'Thiếu vật liệu theo kịch bản TC-09',
        reporter_id: String(manager.accountId),
        handler_id: String(manager.accountId),
        recorded_at: new Date(),
      }).returning('id').executeTakeFirstOrThrow(),
    );

    const failure = await cmd(manager, 'PROJECT_CLOSE', { projectId: Number(project.id), reason: 'Đóng thử khi còn mục mở' });
    expect(failure.response.status).toBe(422);
    const error = await getError(failure) as ApiErrorWithBlockers;
    expect(error).toMatchObject({ code: 'BLOCKED', rule: 'FR-09' });
    expect(error.blockers).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'OPEN_TASK', refId: taskId, screen: 'MH-W16' }),
      expect.objectContaining({ kind: 'OPEN_ISSUE', refId: Number(issue.id), screen: 'MH-W19' }),
    ]));
    expect((await db.selectFrom('project').select('status').where('id', '=', project.id).executeTakeFirstOrThrow()).status).toBe('ACTIVE');

    const members = await q<ProjectMember[]>(admin, 'PROJECT_MEMBERS', { projectId: Number(project.id) });
    const currentManager = members.body.find((member) => member.role === 'PROJECT_MANAGER');
    expect(currentManager).toBeDefined();
    const replaced = await cmd(admin, 'PROJECT_REPLACE_MANAGER', {
      projectId: Number(project.id),
      newManagerAccountId: coordinator.accountId,
      endMemberId: currentManager!.memberId,
    });
    expect(replaced.response.ok).toBe(true);

    const endedManager = await db.selectFrom('project_member').select('valid_to').where('id', '=', String(currentManager!.memberId)).executeTakeFirstOrThrow();
    expect(endedManager.valid_to).not.toBeNull();
    const transferredIssue = await db.selectFrom('issue').select('handler_id').where('id', '=', String(issue.id)).executeTakeFirstOrThrow();
    expect(Number(transferredIssue.handler_id)).toBe(coordinator.accountId);
    const transferAudit = await db.selectFrom('audit_log').select('id').where('object_type', '=', 'issue').where('object_id', '=', String(issue.id)).where('action', '=', 'ISSUE_TRANSFER').execute();
    expect(transferAudit.length).toBeGreaterThan(0);
  });
});

interface ProjectInfo {
  project: { code: string; status: 'PREPARING' | 'ACTIVE' | 'SUSPENDED' | 'CLOSED'; investor: string | null };
  thresholds: { acceptanceWaitHours: number };
  allowedProjectActions: string[];
}

interface ProjectMember {
  memberId: number;
  accountId: number;
  role: string;
}

interface ApiErrorWithBlockers extends ApiErrorBody {
  blockers?: Array<{ kind: string; refId: number | null; screen?: string; description?: string }>;
}

async function expectTaskCreationBlocked(
  projectId: number,
  actor: Session,
  refs: { areaId: number; workTypeId: number; versionId: number },
): Promise<void> {
  await expect(withAction({ accountId: actor.accountId, actingRole: 'PROJECT_MANAGER' }, 'TASK_CREATE', async (trx) => {
    await trx.insertInto('task').values({
      project_id: String(projectId),
      area_id: String(refs.areaId),
      work_type_id: String(refs.workTypeId),
      catalog_version_id: String(refs.versionId),
      code: `TC09-${Date.now()}`,
      name: 'Công việc dùng để kiểm tra trạng thái dự án',
      planned_start_date: '2026-10-25',
      due_date: '2026-10-30',
      created_by: String(actor.accountId),
    }).execute();
  })).rejects.toMatchObject({ rule: 'FR-16', message: 'Chỉ lập Công việc trong dự án Đang thực hiện' });
}

async function createOpenTask(projectId: number, areaId: number, workTypeId: number, versionId: number, actorId: number): Promise<number> {
  return withAction({ accountId: actorId, actingRole: 'COORDINATOR' }, 'TASK_CREATE', async (trx) => {
    const task = await trx.insertInto('task').values({
      project_id: String(projectId),
      area_id: String(areaId),
      work_type_id: String(workTypeId),
      catalog_version_id: String(versionId),
      code: `TC09-${Date.now()}`,
      name: 'Công việc mở theo kịch bản kết thúc dự án',
      planned_start_date: '2026-10-25',
      due_date: '2026-10-30',
      created_by: String(actorId),
    }).returning('id').executeTakeFirstOrThrow();
    return Number(task.id);
  });
}

