import { beforeAll, describe, expect, it } from 'vitest';
import { COMMANDS, MESSAGES, SCREENS } from '@vinacon/shared';
import { randomUUID } from 'node:crypto';
import { sql } from 'kysely';
import { db } from '../db/kysely';
import { withAction, type Trx } from '../db/withAction';
import { cmd, login, q, request, uniquePhone, useTestDatabase, type Session } from './helpers';

useTestDatabase();

interface Created {
  ok: true;
  id: number;
  data?: { tempPassword: string };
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
  crewId: number;
  workTypeId: number;
  versionId: number;
  checklistItemId: number;
  inspectionPointId: number;
  criterionId: number;
  catalogChangeNote: string;
  manager: Session;
  coordinator: Session;
  qc: Session;
  qcMobile: Session;
  leader: Session;
  admin: Session;
}

let setup: Setup;

describe('TC-52: Ghi nhật ký truy vết tự động (FR-52)', () => {
  beforeAll(async () => {
    const projectId = 1;
    const [manager, coordinator, qc, qcMobile, leader, admin] = await Promise.all([
      login('0900000002'),
      login('0900000003'),
      login('0900000005'),
      login('0900000005', 'Vinacon2026', 'MOBILE'),
      login('0900000011', 'Vinacon2026', 'MOBILE'),
      login('0900000001'),
    ]);
    const area = await db.selectFrom('area').select('id')
      .where('project_id', '=', String(projectId)).where('code', '=', 'K1').executeTakeFirstOrThrow();
    const crew = await db.selectFrom('project_crew as projectCrew')
      .innerJoin('crew', 'crew.id', 'projectCrew.crew_id')
      .innerJoin('crew_member as member', (join) => join.onRef('member.crew_id', '=', 'crew.id')
        .on('member.role', '=', 'LEADER').on('member.valid_to', 'is', null))
      .select(['crew.id as id', 'crew.trade_id as tradeId'])
      .where('projectCrew.project_id', '=', String(projectId)).where('projectCrew.left_on', 'is', null)
      .where('crew.status', '=', 'ACTIVE').where('member.account_id', '=', String(leader.accountId))
      .executeTakeFirstOrThrow();

    const type = await cmd<Created>(qc, 'WORK_TYPE_CREATE', {
      projectId,
      code: `TC52-${Date.now().toString().slice(-8)}`,
      name: 'Loại Công việc phục vụ kiểm chứng FR-52',
      tradeId: Number(crew.tradeId),
    });
    expect(type.response.status).toBe(200);
    const draft = await cmd<Created>(qc, 'CATALOG_DRAFT_CREATE', { workTypeId: type.body.id });
    expect(draft.response.status).toBe(200);
    const catalogChangeNote = 'Danh mục phục vụ kiểm chứng FR-52';
    expect((await cmd(qc, 'CATALOG_DRAFT_SAVE', {
      versionId: draft.body.id,
      changeNote: catalogChangeNote,
      checklistItems: [
        { group: 'SITE', content: 'Mặt bằng sẵn sàng TC-52', isMandatory: true },
        { group: 'SAFETY', content: 'Điều kiện an toàn đầy đủ TC-52', isMandatory: true },
      ],
      inspectionPoints: [
        { name: 'Kiểm tra trước thi công 1 TC-52', timing: 'BEFORE', criteria: [{ content: 'Đúng hồ sơ TC-52' }] },
        { name: 'Kiểm tra trước thi công 2 TC-52', timing: 'BEFORE', criteria: [{ content: 'Đủ điều kiện TC-52' }] },
        { name: 'Kiểm tra sau thi công TC-52', timing: 'AFTER', criteria: [{ content: 'Đạt chất lượng TC-52' }] },
      ],
    })).response.status).toBe(200);
    expect((await cmd(qc, 'CATALOG_SUBMIT', { versionId: draft.body.id })).response.status).toBe(200);
    expect((await cmd(manager, 'CATALOG_ISSUE', { versionId: draft.body.id })).response.status).toBe(200);

    const checklistItem = await db.selectFrom('checklist_item').select('id')
      .where('version_id', '=', String(draft.body.id)).where('item_group', '=', 'SITE').executeTakeFirstOrThrow();
    const inspectionPoint = await db.selectFrom('inspection_point').select('id')
      .where('version_id', '=', String(draft.body.id)).where('timing', '=', 'BEFORE').executeTakeFirstOrThrow();
    const criterion = await db.selectFrom('inspection_criterion').select('id')
      .where('point_id', '=', inspectionPoint.id).executeTakeFirstOrThrow();

    setup = {
      projectId,
      areaId: Number(area.id),
      crewId: Number(crew.id),
      workTypeId: type.body.id,
      versionId: draft.body.id,
      checklistItemId: Number(checklistItem.id),
      inspectionPointId: Number(inspectionPoint.id),
      criterionId: Number(criterion.id),
      catalogChangeNote,
      manager,
      coordinator,
      qc,
      qcMobile,
      leader,
      admin,
    };
  });

  it('TC-52: hiện tên tham chiếu và giờ Việt Nam trong chi tiết phân khu phụ trách', async () => {
    const assignment = await db.selectFrom('area_assignment as assignment')
      .innerJoin('project_member as member', 'member.id', 'assignment.member_id')
      .innerJoin('account', 'account.id', 'member.account_id')
      .innerJoin('area', 'area.id', 'assignment.area_id')
      .select(['assignment.id', 'assignment.valid_from as validFrom', 'area.code', 'area.name', 'account.full_name as fullName'])
      .where('assignment.area_id', '=', String(setup.areaId))
      .where('member.account_id', '=', String(setup.coordinator.accountId)).executeTakeFirstOrThrow();
    const history = await q<AuditPage>(setup.manager, 'AUDIT_LOG', {
      projectId: setup.projectId, objectType: 'area_assignment', objectId: String(assignment.id),
    });
    expect(history.response.status).toBe(200);
    const row = history.body.items[0]!;
    expect(row.objectName).toBe(`${assignment.code} · ${assignment.name}`);
    expect(row.changes.find(change => change.field === 'area_id')?.new).toBe(`${assignment.code} · ${assignment.name}`);
    expect(row.changes.find(change => change.field === 'member_id')?.new).toBe(`${assignment.fullName} · Điều phối viên`);
    expect(row.changes.find(change => change.field === 'project_id')?.new).toBe('NXA · Nhà xưởng sản xuất Khu A');
    const time = new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour12: false, hour: '2-digit', minute: '2-digit' }).format(new Date(assignment.validFrom));
    expect(row.changes.find(change => change.field === 'valid_from')?.new).toContain(time);
    expect(row.changes.find(change => change.field === 'valid_from')?.new).not.toContain('T');
    const members = await q<AuditPage>(setup.manager, 'AUDIT_LOG', { projectId: setup.projectId, objectType: 'project_member' });
    expect(members.body.items.find(item => item.changes.some(change => change.field === 'account_id' && change.new === assignment.fullName))?.changes)
      .toEqual(expect.arrayContaining([expect.objectContaining({ field: 'role', new: 'Điều phối viên' })]));
  });

  it('giữ mã khu vực và tên thành viên theo bản ghi tại thời điểm thao tác', async () => {
    const originalName = `Thành viên TC-52 ${Date.now()}`;
    const updatedName = `${originalName} đã sửa`;
    const member = await cmd<Created>(setup.admin, 'CREW_MEMBER_ADD', {
      crewId: setup.crewId,
      fullName: originalName,
    });
    expect(member.response.status).toBe(200);
    expect((await cmd(setup.admin, 'CREW_MEMBER_EDIT', {
      crewMemberId: member.body.id,
      fullName: updatedName,
    })).response.status).toBe(200);

    const memberHistory = await q<AuditPage>(setup.admin, 'AUDIT_LOG', {
      objectType: 'crew_member',
      objectId: String(member.body.id),
      page: 1,
      pageSize: 100,
    });
    expect(memberHistory.response.status).toBe(200);
    expect(memberHistory.body.items.find((row) => row.action === 'CREW_MEMBER_ADD')?.objectName).toBe(originalName);
    expect(memberHistory.body.items.find((row) => row.action === 'CREW_MEMBER_EDIT')?.objectName).toBe(updatedName);

    const suffix = Date.now().toString().slice(-7);
    const sectionCode = `T52-H${suffix}`;
    const section = await cmd<Created>(setup.manager, 'SECTION_CREATE', {
      projectId: setup.projectId,
      code: sectionCode,
      name: `Hạng mục TC-52 ${suffix}`,
    });
    expect(section.response.status).toBe(200);
    const areaCode = `T52-K${suffix}`;
    const area = await cmd<Created>(setup.manager, 'AREA_CREATE', {
      sectionId: section.body.id,
      code: areaCode,
      name: `Khu vực TC-52 ${suffix}`,
    });
    expect(area.response.status).toBe(200);
    const locationDesc = 'Trục C-D, tầng 2';
    expect((await cmd(setup.manager, 'AREA_UPDATE', { areaId: area.body.id, locationDesc })).response.status).toBe(200);
    expect((await cmd(setup.manager, 'AREA_DELETE', { areaId: area.body.id })).response.status).toBe(200);

    const areaHistory = await q<AuditPage>(setup.manager, 'AUDIT_LOG', {
      projectId: setup.projectId,
      objectType: 'area',
      objectId: String(area.body.id),
      page: 1,
      pageSize: 100,
    });
    expect(areaHistory.response.status).toBe(200);
    expect(areaHistory.body.filterOptions.objectTypes).toEqual(expect.arrayContaining([
      expect.objectContaining({ value: 'project_section', label: 'Hạng mục' }),
      expect.objectContaining({ value: 'area', label: 'Khu vực' }),
    ]));
    expect(areaHistory.body.items.find((row) => row.action === 'AREA_DELETE')?.objectName).toBe(areaCode);
    expect(areaHistory.body.items.find((row) => row.action === 'AREA_UPDATE')?.changes).toEqual(expect.arrayContaining([
      expect.objectContaining({ field: 'location_desc', new: locationDesc }),
    ]));
    const sectionHistory = await q<AuditPage>(setup.manager, 'AUDIT_LOG', {
      projectId: setup.projectId,
      objectType: 'project_section',
      objectId: String(section.body.id),
      page: 1,
      pageSize: 100,
    });
    expect(sectionHistory.response.status).toBe(200);
    expect(sectionHistory.body.items.find((row) => row.action === 'SECTION_CREATE')?.objectName).toBe(sectionCode);
    expect(sectionHistory.body.items.find((row) => row.action === 'SECTION_CREATE')?.changes).toEqual(expect.arrayContaining([
      expect.objectContaining({ field: 'is_active', fieldLabel: 'Trạng thái sử dụng', new: 'Có' }),
    ]));
  });

  it('ghi lý do cho bản Nháp và suy ra đúng dự án cho các dòng danh mục con', async () => {
    const versionAudit = await db.selectFrom('audit_log').select(['reason', 'project_id as projectId'])
      .where('object_type', '=', 'catalog_version').where('object_id', '=', String(setup.versionId))
      .where('action', '=', 'CATALOG_DRAFT_SAVE').executeTakeFirstOrThrow();
    expect(versionAudit.reason).toBe(setup.catalogChangeNote);
    expect(versionAudit.projectId).toBeNull();

    for (const objectType of ['catalog_version', 'checklist_item', 'inspection_point', 'inspection_criterion']) {
      const history = await q<AuditPage>(setup.manager, 'AUDIT_LOG', {
        projectId: setup.projectId,
        objectType,
        page: 1,
        pageSize: 100,
      });
      expect(history.response.status).toBe(200);
      expect(history.body.items.length).toBeGreaterThan(0);
      expect(history.body.items.every((row) => row.projectId === setup.projectId)).toBe(true);
    }

    const companyHistory = await q<AuditPage>(setup.admin, 'AUDIT_LOG', {
      objectType: 'checklist_item',
      page: 1,
      pageSize: 100,
    });
    expect(companyHistory.response.status).toBe(200);
    expect(companyHistory.body.items).toHaveLength(0);
  });

  it('ghi lý do của ngoại lệ và truy vết được phạm vi dự án của mục ngoại lệ', async () => {
    const taskId = await createAssignedTask('TC-52 ngoại lệ');
    const reason = 'Thiếu một biên bản đầu vào';
    const requested = await cmd<Created>(setup.leader, 'EXCEPTION_REQUEST', {
      taskId,
      checklistItemIds: [setup.checklistItemId],
      predecessorTaskIds: [],
      reason,
      risk: 'Có nguy cơ sai điều kiện trước thi công',
      mitigation: 'Kiểm tra bổ sung trước khi bắt đầu',
    });
    expect(requested.response.status, JSON.stringify(requested.body)).toBe(200);

    const decisionNote = 'Đồng ý sau khi bổ sung biện pháp kiểm soát';
    const decided = await cmd(setup.manager, 'EXCEPTION_DECIDE', {
      exceptionId: requested.body.id,
      approve: true,
      note: decisionNote,
    });
    expect(decided.response.status).toBe(200);

    const itemAudits = await db.selectFrom('audit_log').select(['object_id as objectId', 'reason', 'project_id as projectId', 'new_values as newValues'])
      .where('object_type', '=', 'start_exception_item').where('action', '=', 'EXCEPTION_REQUEST')
      .execute();
    const itemAudit = itemAudits.find((row) => String(asRecord(row.newValues).exception_id) === String(requested.body.id));
    expect(itemAudit).toBeDefined();
    if (!itemAudit) throw new Error('TC-52 không tìm thấy nhật ký của mục ngoại lệ');
    expect(itemAudit.reason).toBe(reason);
    expect(itemAudit.projectId).toBeNull();

    const history = await q<AuditPage>(setup.manager, 'AUDIT_LOG', {
      projectId: setup.projectId,
      objectType: 'start_exception_item',
      objectId: itemAudit.objectId,
      page: 1,
      pageSize: 100,
    });
    expect(history.response.status).toBe(200);
    expect(history.body.items).toEqual(expect.arrayContaining([
      expect.objectContaining({ projectId: setup.projectId, reason }),
    ]));

    const decisionAudit = await db.selectFrom('audit_log').select('reason')
      .where('object_type', '=', 'start_exception').where('object_id', '=', String(requested.body.id))
      .where('action', '=', 'APPROVE_EXCEPTION').executeTakeFirstOrThrow();
    expect(decisionAudit.reason).toBe(decisionNote);
  });

  it('suy ra đúng dự án qua lần kiểm để lọc kết quả tiêu chí và ảnh', async () => {
    const taskId = await createAssignedTask('TC-52 lần kiểm');
    expect((await cmd(setup.leader, 'TASK_ACCEPT', { taskId })).response.status).toBe(200);
    const requestId = await withAction({ accountId: setup.qc.accountId, actingRole: 'QC' }, 'INSPECTION_REQUEST', async (trx) => {
      const request = await trx.insertInto('inspection_request').values({
        task_id: String(taskId),
        inspection_point_id: String(setup.inspectionPointId),
        version_id: String(setup.versionId),
        request_type: 'BEFORE',
        created_by: String(setup.qc.accountId),
      }).returning('id').executeTakeFirstOrThrow();
      return Number(request.id);
    });
    const photoKey = `tc52/${randomUUID()}.png`;
    const inspectionId = await withAction({ accountId: setup.qc.accountId, actingRole: 'QC' }, 'INSPECTION_RECORD', async (trx) => {
      const inspection = await trx.insertInto('inspection').values({
        request_id: String(requestId),
        task_id: String(taskId),
        inspection_point_id: String(setup.inspectionPointId),
        crew_id: String(setup.crewId),
        inspector_id: String(setup.qc.accountId),
        recorded_at: new Date(),
        conclusion: 'PASS',
      }).returning('id').executeTakeFirstOrThrow();
      const result = await trx.insertInto('criterion_result').values({
        inspection_id: inspection.id,
        criterion_id: String(setup.criterionId),
        result: 'PASS',
      }).returning('id').executeTakeFirstOrThrow();
      await trx.insertInto('inspection_photo').values({
        inspection_id: inspection.id,
        criterion_result_id: result.id,
        file_key: photoKey,
        file_sha256: 'a'.repeat(64),
        mime_type: 'image/png',
        size_bytes: 1,
        taken_at: new Date(),
        taken_by: String(setup.qc.accountId),
        client_uuid: randomUUID(),
      }).execute();
      return Number(inspection.id);
    });

    const criterionHistory = await q<AuditPage>(setup.manager, 'AUDIT_LOG', {
      projectId: setup.projectId, objectType: 'criterion_result', page: 1, pageSize: 100,
    });
    const photoHistory = await q<AuditPage>(setup.coordinator, 'AUDIT_LOG', {
      projectId: setup.projectId, objectType: 'inspection_photo', page: 1, pageSize: 100,
    });
    expect(criterionHistory.response.status).toBe(200);
    expect(photoHistory.response.status).toBe(200);
    expect(criterionHistory.body.items).toEqual(expect.arrayContaining([
      expect.objectContaining({ objectType: 'criterion_result', projectId: setup.projectId }),
    ]));
    expect(photoHistory.body.items).toEqual(expect.arrayContaining([
      expect.objectContaining({ objectType: 'inspection_photo', projectId: setup.projectId }),
    ]));
    expect(await db.selectFrom('inspection').select('id').where('id', '=', String(inspectionId)).executeTakeFirst()).toBeDefined();
  });

  it('ghi phản hồi và thời điểm thiết bị trên các thao tác xem xét, vướng mắc', async () => {
    const reviewTaskId = await createAssignedTask('TC-52 xem xét');
    const review = await cmd<Created>(setup.leader, 'REVIEW_REQUEST_CREATE', {
      taskId: reviewTaskId,
      reasonCode: 'OVERLOADED',
      proposal: 'CHANGE_CREW',
      note: 'Tổ đang dồn nhân lực',
    });
    expect(review.response.status).toBe(200);

    const response = 'Giữ Tổ hiện tại sau khi điều chỉnh nhân lực';
    const decided = await cmd(setup.coordinator, 'REVIEW_REQUEST_DECIDE', {
      reviewRequestId: review.body.id,
      decision: 'KEEP',
      response,
    });
    expect(decided.response.status).toBe(200);
    const reviewAudit = await db.selectFrom('audit_log').select('reason')
      .where('object_type', '=', 'review_request').where('object_id', '=', String(review.body.id))
      .where('action', '=', 'REVIEW_REQUEST_DECIDE').executeTakeFirstOrThrow();
    expect(reviewAudit.reason).toBe(response);

    const withdrawalTaskId = await createAssignedTask('TC-52 rút yêu cầu');
    const withdrawal = await cmd<Created>(setup.leader, 'REVIEW_REQUEST_CREATE', { taskId: withdrawalTaskId, reasonCode: 'OVERLOADED' });
    expect(withdrawal.response.status).toBe(200);
    expect((await cmd(setup.leader, 'REVIEW_REQUEST_WITHDRAW', { reviewRequestId: withdrawal.body.id })).response.status).toBe(200);
    const withdrawalAudit = await db.selectFrom('audit_log').select('reason')
      .where('object_type', '=', 'review_request').where('object_id', '=', String(withdrawal.body.id))
      .where('action', '=', 'REVIEW_REQUEST_WITHDRAW').executeTakeFirstOrThrow();
    expect(withdrawalAudit.reason).toBe(MESSAGES.LEADER_WITHDRAW_REASON);

    const issueTaskId = await createAssignedTask('TC-52 vướng mắc');
    const deviceTime = '2026-11-01T08:30:00+07:00';
    const issue = await cmd<Created>(setup.qcMobile, 'ISSUE_CREATE', {
      taskId: issueTaskId,
      category: 'LABOR',
      level: 'CREW',
      content: 'Thiếu nhân lực tại khu vực thi công TC-52',
      isBlocking: false,
      deviceTime,
    });
    expect(issue.response.status).toBe(200);
    const issueCreateAudit = await db.selectFrom('audit_log').select(['device_time as deviceTime', 'project_id as projectId'])
      .where('object_type', '=', 'issue').where('object_id', '=', String(issue.body.id))
      .where('action', '=', 'ISSUE_CREATE').executeTakeFirstOrThrow();
    expect(issueCreateAudit.deviceTime?.getTime()).toBe(new Date(deviceTime).getTime());
    expect(Number(issueCreateAudit.projectId)).toBe(setup.projectId);

    const resolution = 'Bố trí bổ sung công nhân vào ca chiều';
    expect((await cmd(setup.leader, 'ISSUE_RESOLVE', { issueId: issue.body.id, resolution })).response.status).toBe(200);
    const resolveAudit = await db.selectFrom('audit_log').select('reason')
      .where('object_type', '=', 'issue').where('object_id', '=', String(issue.body.id))
      .where('action', '=', 'ISSUE_RESOLVE').executeTakeFirstOrThrow();
    expect(resolveAudit.reason).toBe(resolution);
  });

  it('che mật khẩu theo Figma, chỉ cho xem và chặn sửa, xóa nhật ký', async () => {
    const phone = uniquePhone();
    const created = await cmd<Created>(setup.admin, 'ACCOUNT_CREATE', {
      fullName: 'Người kiểm chứng nhật ký TC-52',
      phone,
      isAdmin: false,
    });
    expect(created.response.status).toBe(200);
    const user = await login(phone, created.body.data!.tempPassword);
    const newPassword = 'StrongPass8';
    expect((await cmd(user, 'AUTH_CHANGE_PASSWORD', {
      currentPassword: created.body.data!.tempPassword,
      newPassword,
      confirmPassword: newPassword,
    })).response.status).toBe(200);

    const reset = await cmd<Created>(setup.admin, 'ACCOUNT_RESET_PASSWORD', { accountId: created.body.id });
    expect(reset.response.status).toBe(200);
    const resetPassword = reset.body.data!.tempPassword;

    const rawPasswordAudits = await db.selectFrom('audit_log').select(['action', 'old_values as oldValues', 'new_values as newValues'])
      .where('object_type', '=', 'account').where('object_id', '=', String(created.body.id))
      .where('action', 'in', ['CHANGE_PASSWORD', 'ACCOUNT_RESET_PASSWORD']).execute();
    expect(rawPasswordAudits).toHaveLength(2);
    expect(JSON.stringify(rawPasswordAudits)).not.toContain('password_hash');
    expect(JSON.stringify(rawPasswordAudits)).not.toContain(newPassword);
    expect(JSON.stringify(rawPasswordAudits)).not.toContain(resetPassword);
    expect(rawPasswordAudits.every((row) => asRecord(row.newValues).password_changed === true)).toBe(true);
    const changeAudit = rawPasswordAudits.find((row) => row.action === 'CHANGE_PASSWORD');
    const resetAudit = rawPasswordAudits.find((row) => row.action === 'ACCOUNT_RESET_PASSWORD');
    expect(asRecord(changeAudit?.newValues)).toHaveProperty('must_change_password', false);
    expect(asRecord(resetAudit?.newValues)).toHaveProperty('must_change_password', true);

    const history = await q<AuditPage>(setup.admin, 'AUDIT_LOG', {
      objectType: 'account', objectId: String(created.body.id), page: 1, pageSize: 100,
    });
    expect(history.response.status).toBe(200);
    expect(JSON.stringify(history.body)).not.toContain(newPassword);
    expect(JSON.stringify(history.body)).not.toContain(resetPassword);
    const passwordRows = history.body.items.filter((row) => ['CHANGE_PASSWORD', 'ACCOUNT_RESET_PASSWORD'].includes(row.action));
    expect(passwordRows).toHaveLength(2);
    expect(passwordRows.every((row) => row.changes.length === 1 && row.changes[0]?.field === 'password_changed'
      && row.changes[0]?.fieldLabel === 'Mật khẩu' && row.changes[0]?.old === null && row.changes[0]?.new === 'Đã thay đổi')).toBe(true);

    expect(Object.keys(COMMANDS)).not.toContain('AUDIT_LOG');
    expect(SCREENS.find((screen) => screen.code === 'MH-W05')?.commands).toEqual([]);
    const log = await db.selectFrom('audit_log').select('id').where('object_type', '=', 'account')
      .where('object_id', '=', String(created.body.id)).executeTakeFirstOrThrow();
    const logId = String(log.id);

    for (const session of [setup.admin, setup.manager, setup.coordinator]) {
      for (const method of ['PUT', 'PATCH', 'DELETE']) {
        const path = method === 'PUT' ? '/api/v1/audit-log' : `/api/v1/audit-log/${logId}`;
        const result = await request(path, { method, body: {}, session });
        expect(result.response.status).toBe(404);
      }
    }

    for (const role of ['ADMIN', 'SYSTEM'] as const) {
      await expectMutationBlocked(role, async (trx) => {
        await trx.updateTable('audit_log').set({ reason: 'Thử sửa nhật ký' }).where('id', '=', logId).execute();
      });
      await expectMutationBlocked(role, async (trx) => {
        await trx.deleteFrom('audit_log').where('id', '=', logId).execute();
      });
      await expectMutationBlocked(role, async (trx) => {
        await sql`TRUNCATE TABLE audit_log`.execute(trx);
      });
    }
  });
});

async function createAssignedTask(label: string): Promise<number> {
  const created = await cmd<Created>(setup.coordinator, 'TASK_CREATE', {
    projectId: setup.projectId,
    areaId: setup.areaId,
    workTypeId: setup.workTypeId,
    name: `${label} ${Date.now()}`,
    plannedStartDate: '2026-11-02',
    dueDate: '2026-11-10',
    predecessorIds: [],
  });
  expect(created.response.status).toBe(200);
  expect((await cmd(setup.coordinator, 'TASK_ASSIGN', { taskIds: [created.body.id], crewId: setup.crewId })).response.status).toBe(200);
  return created.body.id;
}

async function expectMutationBlocked(role: 'ADMIN' | 'SYSTEM', mutate: (trx: Trx) => Promise<unknown>): Promise<void> {
  let failure: unknown;
  try {
    await withAction({ accountId: role === 'SYSTEM' ? null : setup.admin.accountId, actingRole: role }, 'ACCOUNT_RESET_PASSWORD', async (trx) => {
      await mutate(trx);
      throw new Error('AUDIT_MUTATION_WAS_NOT_BLOCKED');
    });
  } catch (error) {
    failure = error;
  }
  expect(failure).toBeDefined();
  expect(String(failure)).not.toContain('AUDIT_MUTATION_WAS_NOT_BLOCKED');
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}
