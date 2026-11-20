import { describe, expect, it } from 'vitest';
import { db } from '../db/kysely';
import { withAction } from '../db/withAction';
import { scopeAllows } from '../authz/scopes';
import { loadProjectAccess } from '../auth/session';
import type { RequestCtx } from '../authz/context';
import {
  cmd,
  expectError,
  getError,
  login,
  q,
  useTestDatabase,
  type ApiErrorBody,
  type Session,
} from './helpers';

useTestDatabase();

interface ProjectMember {
  memberId: number;
  accountId: number;
  role: string;
  fullName: string;
  phone: string | null;
  areaIds: number[];
  validFrom: string;
  validTo: string | null;
}

interface ProjectStructure {
  sections: Array<{
    id: number;
    code: string;
    name: string;
    areas: Array<{
      id: number;
      code: string;
      name: string;
      coordinatorNames: string[];
    }>;
  }>;
}

interface ApiErrorWithBlockers extends ApiErrorBody {
  blockers?: Array<{ kind: string; refId: number | null; screen?: string; description?: string; todo?: string }>;
}

async function createOpenTask(
  projectId: number,
  areaId: number,
  actorId: number,
  code = `TC11-${Date.now()}`,
): Promise<number> {
  const workType = await db
    .selectFrom('work_type')
    .select('id')
    .where('project_id', '=', String(projectId))
    .where('code', '=', 'LCV-04')
    .executeTakeFirstOrThrow();
  const version = await db
    .selectFrom('catalog_version')
    .select('id')
    .where('work_type_id', '=', workType.id)
    .where('status', '=', 'EFFECTIVE')
    .executeTakeFirstOrThrow();

  return withAction({ accountId: actorId, actingRole: 'COORDINATOR' }, 'TASK_CREATE', async (trx) => {
    const task = await trx
      .insertInto('task')
      .values({
        project_id: String(projectId),
        area_id: String(areaId),
        work_type_id: String(workType.id),
        catalog_version_id: String(version.id),
        code,
        name: 'Công việc kiểm thử TC-11',
        planned_start_date: '2026-10-25',
        due_date: '2026-10-30',
        created_by: String(actorId),
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    return Number(task.id);
  });
}

describe('TC-11: Quản lý thành viên dự án và vai trò', () => {
  it('1. thêm thành viên và một người giữ được hai vai trò (MEMBER_ADD, RL-05)', async () => {
    const manager = await login('0900000002'); // Trần Văn Quang (PM NXA)
    const coordinator = await login('0900000003'); // Phạm Minh Đức (CO NXA)
    const qc = await login('0900000005'); // Nguyễn Văn Bình (QC NXA)
    const crewLeader = await login('0900000011', 'Vinacon2026', 'MOBILE');

    // Không phải Quản lý dự án gọi MEMBER_ADD -> 403 FORBIDDEN
    await expectError(
      cmd(coordinator, 'MEMBER_ADD', { projectId: 1, accountId: 6, role: 'QC', areaIds: [] }),
      'FORBIDDEN',
    );
    await expectError(
      cmd(qc, 'MEMBER_ADD', { projectId: 1, accountId: 6, role: 'QC', areaIds: [] }),
      'FORBIDDEN',
    );
    await expectError(
      cmd(crewLeader, 'MEMBER_ADD', { projectId: 1, accountId: 6, role: 'QC', areaIds: [] }),
      'FORBIDDEN',
    );

    // Thêm thành viên với vai trò không phải COORDINATOR nhưng lại truyền areaIds -> từ chối RULE FR-11
    const k1Area = await db.selectFrom('area').select('id').where('code', '=', 'K1').executeTakeFirstOrThrow();
    await expectError(
      cmd(manager, 'MEMBER_ADD', { projectId: 1, accountId: 6, role: 'QC', areaIds: [Number(k1Area.id)] }),
      'RULE',
      'FR-11',
    );

    // Phạm Minh Đức (accountId = 3) đang là COORDINATOR của dự án 1.
    // Quản lý dự án thêm Phạm Minh Đức giữ thêm vai trò thứ hai là QC trong cùng dự án 1 (RL-05)
    const addQcRes = await cmd<{ ok: true; id: number }>(manager, 'MEMBER_ADD', {
      projectId: 1,
      accountId: coordinator.accountId,
      role: 'QC',
      areaIds: [],
    });
    expect(addQcRes.response.status).toBe(200);
    expect(addQcRes.body.ok).toBe(true);

    // Kiểm tra PROJECT_MEMBERS trả đủ cả 2 vai trò của Phạm Minh Đức
    const membersRes = await q<ProjectMember[]>(manager, 'PROJECT_MEMBERS', { projectId: 1 });
    expect(membersRes.response.status).toBe(200);
    const ducMembers = membersRes.body.filter((m) => m.accountId === coordinator.accountId);
    expect(ducMembers.length).toBe(2);
    expect(ducMembers.some((m) => m.role === 'COORDINATOR')).toBe(true);
    expect(ducMembers.some((m) => m.role === 'QC')).toBe(true);

    // Thêm trùng vai trò đang hiệu lực (Phạm Minh Đức đã là QC) -> 409 CONFLICT (uq_member_active)
    await expectError(
      cmd(manager, 'MEMBER_ADD', {
        projectId: 1,
        accountId: coordinator.accountId,
        role: 'QC',
        areaIds: [],
      }),
      'CONFLICT',
      'uq_member_active',
    );

    // Thêm tài khoản đang LOCKED vào dự án -> 422 RULE (FR-11)
    const admin = await login('0900000001');
    const newAcc = await cmd<{ ok: true; id: number }>(admin, 'ACCOUNT_CREATE', {
      phone: '0900000099',
      fullName: 'Tài Khoản Thử Khóa',
      jobTitle: 'Kỹ sư',
      isAdmin: false,
    });
    expect(newAcc.response.status).toBe(200);
    const lockedAccountId = newAcc.body.id;
    await cmd(admin, 'ACCOUNT_LOCK', { accountId: lockedAccountId, reason: 'Khóa để kiểm tra thêm thành viên' });

    await expectError(
      cmd(manager, 'MEMBER_ADD', {
        projectId: 1,
        accountId: lockedAccountId,
        role: 'COORDINATOR',
        areaIds: [],
      }),
      'RULE',
      'FR-11',
    );
  });

  it('2. gán và cập nhật khu vực phụ trách cho Điều phối viên (MEMBER_SET_AREAS)', async () => {
    const manager = await login('0900000002');
    const coordinator = await login('0900000003'); // Phạm Minh Đức (memberId = 2 trong seed)
    const coordinator2 = await login('0900000004'); // Hoàng Thu Trang (memberId = 3 trong seed)

    const members = (await q<ProjectMember[]>(manager, 'PROJECT_MEMBERS', { projectId: 1 })).body;
    const ducCo = members.find((m) => m.accountId === coordinator.accountId && m.role === 'COORDINATOR')!;
    const trangCo = members.find((m) => m.accountId === coordinator2.accountId && m.role === 'COORDINATOR')!;
    expect(ducCo).toBeDefined();
    expect(trangCo).toBeDefined();

    const k1Area = await db.selectFrom('area').select('id').where('code', '=', 'K1').executeTakeFirstOrThrow();
    const k2Area = await db.selectFrom('area').select('id').where('code', '=', 'K2').executeTakeFirstOrThrow();
    const k3Area = await db.selectFrom('area').select('id').where('code', '=', 'K3').executeTakeFirstOrThrow();

    // 2.1. Quản lý dự án cập nhật thêm K3 cho Phạm Minh Đức
    const updateRes = await cmd<{ ok: true; id: number }>(manager, 'MEMBER_SET_AREAS', {
      memberId: ducCo.memberId,
      areaIds: [Number(k1Area.id), Number(k2Area.id), Number(k3Area.id)],
    });
    expect(updateRes.response.status).toBe(200);

    // PROJECT_MEMBERS và PROJECT_STRUCTURE phản ánh K3 có Phạm Minh Đức
    const membersAfter = (await q<ProjectMember[]>(manager, 'PROJECT_MEMBERS', { projectId: 1 })).body;
    const ducAfter = membersAfter.find((m) => m.memberId === ducCo.memberId)!;
    expect(ducAfter.areaIds).toContain(Number(k3Area.id));

    const structure = (await q<ProjectStructure>(manager, 'PROJECT_STRUCTURE', { projectId: 1 })).body;
    const k3StructureArea = structure.sections.flatMap((s) => s.areas).find((a) => a.code === 'K3');
    expect(k3StructureArea?.coordinatorNames).toContain('Phạm Minh Đức');

    // 2.2. Tạo 1 Công việc mở và 1 vướng mắc tại K1 do Phạm Minh Đức phụ trách
    const taskId = await createOpenTask(1, Number(k1Area.id), coordinator.accountId, 'K1-TC11-TASK');
    const issue = await withAction({ accountId: coordinator.accountId, actingRole: 'COORDINATOR' }, 'ISSUE_CREATE', async (trx) => {
      const row = await trx
        .insertInto('issue')
        .values({
          task_id: String(taskId),
          category: 'MATERIAL',
          level: 'COORDINATION',
          content: 'Vướng mắc phối hợp tại K1',
          reporter_id: String(coordinator.accountId),
          handler_id: String(coordinator.accountId),
          recorded_at: new Date(),
        })
        .returning('id')
        .executeTakeFirstOrThrow();
      return Number(row.id);
    });

    // Bỏ khu vực K1 khỏi Phạm Minh Đức khi K1 chưa có ĐPV nào khác -> 422 BLOCKED (FR-11) kèm blockers
    const blockRes = await cmd(manager, 'MEMBER_SET_AREAS', {
      memberId: ducCo.memberId,
      areaIds: [Number(k2Area.id), Number(k3Area.id)],
    });
    expect(blockRes.response.status).toBe(422);
    const blockError = (await getError(blockRes)) as ApiErrorWithBlockers;
    expect(blockError.code).toBe('BLOCKED');
    expect(blockError.rule).toBe('FR-11');
    expect(blockError.blockers).toBeDefined();
    expect(blockError.blockers!.some((b) => b.kind === 'OPEN_TASK' && b.refId === taskId)).toBe(true);
    expect(blockError.blockers!.some((b) => b.kind === 'OPEN_ISSUE' && b.refId === issue)).toBe(true);

    // 2.3. Gán thêm Hoàng Thu Trang cùng phụ trách K1
    const trangCurrentAreas = trangCo.areaIds;
    const assignTrangK1 = await cmd(manager, 'MEMBER_SET_AREAS', {
      memberId: trangCo.memberId,
      areaIds: [...new Set([...trangCurrentAreas, Number(k1Area.id)])],
    });
    expect(assignTrangK1.response.status).toBe(200);

    // Giờ bỏ K1 khỏi Phạm Minh Đức -> Thành công vì K1 đã có Hoàng Thu Trang phụ trách
    const unassignDucK1 = await cmd(manager, 'MEMBER_SET_AREAS', {
      memberId: ducCo.memberId,
      areaIds: [Number(k2Area.id), Number(k3Area.id)],
    });
    expect(unassignDucK1.response.status).toBe(200);

    // Vướng mắc cấp COORDINATION tại K1 do Phạm Minh Đức giữ được chuyển sang Hoàng Thu Trang
    const updatedIssue = await db
      .selectFrom('issue')
      .select('handler_id')
      .where('id', '=', String(issue))
      .executeTakeFirstOrThrow();
    expect(Number(updatedIssue.handler_id)).toBe(coordinator2.accountId);
  });

  it('3. kết thúc vai trò và các điều kiện chặn (MEMBER_END)', async () => {
    const manager = await login('0900000002');
    const members = (await q<ProjectMember[]>(manager, 'PROJECT_MEMBERS', { projectId: 1 })).body;

    const pmMember = members.find((m) => m.role === 'PROJECT_MANAGER' && m.validTo === null)!;
    expect(pmMember).toBeDefined();

    // 3.1. Kết thúc Quản lý dự án duy nhất -> 422 BLOCKED (FR-11, LAST_MANAGER)
    const endPmRes = await cmd(manager, 'MEMBER_END', { memberId: pmMember.memberId });
    expect(endPmRes.response.status).toBe(422);
    const endPmError = (await getError(endPmRes)) as ApiErrorWithBlockers;
    expect(endPmError.code).toBe('BLOCKED');
    expect(endPmError.rule).toBe('FR-11');
    expect(endPmError.blockers?.some((b) => b.kind === 'LAST_MANAGER')).toBe(true);

    // 3.2. Kết thúc QC: Dự án 1 (ACTIVE) có 2 QC: Nguyễn Văn Bình và Đỗ Thị Lan (hoặc Phạm Minh Đức được thêm ở test trước)
    // Tìm các QC đang hiệu lực
    const currentQcs = (await q<ProjectMember[]>(manager, 'PROJECT_MEMBERS', { projectId: 1 })).body.filter(
      (m) => m.role === 'QC' && m.validTo === null,
    );
    expect(currentQcs.length).toBeGreaterThanOrEqual(2);

    const firstQc = currentQcs[0]!;
    const lastQc = currentQcs[currentQcs.length - 1]!;

    // Kết thúc các QC cho đến khi chỉ còn đúng 1 QC cuối cùng
    for (let i = 0; i < currentQcs.length - 1; i++) {
      const qcToFinish = currentQcs[i]!;
      const endQcRes = await cmd(manager, 'MEMBER_END', { memberId: qcToFinish.memberId });
      expect(endQcRes.response.status).toBe(200);
    }

    // Kết thúc QC duy nhất còn lại của dự án ACTIVE -> 422 BLOCKED (FR-11, LAST_QC)
    const endLastQcRes = await cmd(manager, 'MEMBER_END', { memberId: lastQc.memberId });
    expect(endLastQcRes.response.status).toBe(422);
    const endLastQcError = (await getError(endLastQcRes)) as ApiErrorWithBlockers;
    expect(endLastQcError.code).toBe('BLOCKED');
    expect(endLastQcError.rule).toBe('FR-11');
    expect(endLastQcError.blockers?.some((b) => b.kind === 'LAST_QC')).toBe(true);

    // Kiểm tra includeEnded: dòng QC đã kết thúc có validTo !== null nhưng không bị xóa (RL-19)
    const allMembersWithEnded = (await q<ProjectMember[]>(manager, 'PROJECT_MEMBERS', { projectId: 1, includeEnded: true })).body;
    const endedQc = allMembersWithEnded.find((m) => m.memberId === firstQc.memberId);
    expect(endedQc).toBeDefined();
    expect(endedQc?.validTo).not.toBeNull();
  });

  it('4. Quản trị viên thay được Quản lý dự án (PROJECT_REPLACE_MANAGER)', async () => {
    const admin = await login('0900000001');
    const manager = await login('0900000002');
    const coordinator = await login('0900000003');

    const membersBefore = (await q<ProjectMember[]>(admin, 'PROJECT_MEMBERS', { projectId: 1 })).body;
    const oldPm = membersBefore.find((m) => m.role === 'PROJECT_MANAGER' && m.validTo === null)!;
    expect(oldPm).toBeDefined();

    // Thay Quản lý dự án bằng tài khoản Phạm Minh Đức
    const replaceRes = await cmd(admin, 'PROJECT_REPLACE_MANAGER', {
      projectId: 1,
      newManagerAccountId: coordinator.accountId,
      endMemberId: oldPm.memberId,
    });
    expect(replaceRes.response.status).toBe(200);

    const membersAfter = (await q<ProjectMember[]>(admin, 'PROJECT_MEMBERS', { projectId: 1, includeEnded: true })).body;
    const oldPmAfter = membersAfter.find((m) => m.memberId === oldPm.memberId);
    expect(oldPmAfter?.validTo).not.toBeNull();

    const newPm = membersAfter.find((m) => m.accountId === coordinator.accountId && m.role === 'PROJECT_MANAGER' && m.validTo === null);
    expect(newPm).toBeDefined();
  });

  it('5. Khu vực có Điều phối viên duy nhất bị khóa tài khoản không lập được Công việc', async () => {
    const admin = await login('0900000001');
    const pm = await login('0900000003'); // Phạm Minh Đức đã được thay làm PM ở bước 4
    const coordinatorTrang = await login('0900000004'); // Hoàng Thu Trang phụ trách BN

    const bnArea = await db.selectFrom('area').select('id').where('code', '=', 'BN').executeTakeFirstOrThrow();

    // Khóa tài khoản của Hoàng Thu Trang
    const lockRes = await cmd(admin, 'ACCOUNT_LOCK', {
      accountId: coordinatorTrang.accountId,
      reason: 'Khóa tài khoản để kiểm tra khu vực mất người phụ trách',
    });
    expect(lockRes.response.status).toBe(200);

    // Phiên của Hoàng Thu Trang bị kết thúc (401 UNAUTHENTICATED)
    const failReq = await cmd(coordinatorTrang, 'AREA_UPDATE', { areaId: Number(bnArea.id), name: 'Đổi tên thử' });
    expect(failReq.response.status).toBe(401);

    // PROJECT_STRUCTURE tại BN không còn liệt kê Hoàng Thu Trang (coordinatorNames: [])
    const structure = (await q<ProjectStructure>(pm, 'PROJECT_STRUCTURE', { projectId: 1 })).body;
    const bnStructureArea = structure.sections.flatMap((s) => s.areas).find((a) => a.code === 'BN');
    expect(bnStructureArea?.coordinatorNames).not.toContain('Hoàng Thu Trang');

    // Điều phối viên khác (Phạm Minh Đức, không phụ trách BN) không có quyền AREA trên BN
    const ctxDuc: RequestCtx = {
      accountId: 3,
      fullName: 'Phạm Minh Đức',
      phone: '0900000003',
      jobTitle: null,
      isAdmin: false,
      mustChangePassword: false,
      channel: 'WEB',
      sessionId: 'test-session',
      projects: await loadProjectAccess(3),
    };
    const hasAreaScope = await scopeAllows(ctxDuc, 'COORDINATOR', 'AREA', { projectId: 1, areaId: Number(bnArea.id) });
    expect(hasAreaScope).toBe(false);
  });
});
