import { describe, expect, it } from 'vitest';
import { sql } from 'kysely';
import { db } from '../db/kysely';
import { withAction } from '../db/withAction';
import { cmd, expectError, login, q, request, uniquePhone, useTestDatabase } from './helpers';

useTestDatabase();

describe('TC-05: Quản lý Tổ', () => {
  it('TC-05: tạo Tổ cùng Tổ trưởng hiệu lực, xem danh mục và ánh xạ mã trùng', async () => {
    const admin = await login('0900000001');
    const tradesResult = await q<Array<{ id: number; name: string }>>(admin, 'TRADES');
    const optionsResult = await q<Array<{ id: number; fullName: string; jobTitle: string | null }>>(admin, 'ACCOUNT_OPTIONS');
    expect(tradesResult.response.ok).toBe(true);
    expect(tradesResult.body.length).toBeGreaterThan(0);
    expect(optionsResult.response.ok).toBe(true);
    expect(optionsResult.body.length).toBeGreaterThan(0);
    expect(optionsResult.body[0]).not.toHaveProperty('phone');
    expect(optionsResult.body[0]).not.toHaveProperty('email');

    const leader = await db.selectFrom('account').select('id').where('phone', '=', '0900000011').executeTakeFirstOrThrow();
    const trade = tradesResult.body[0]!;
    const code = `TC05-${Date.now()}`;
    const created = await cmd<{ id: number }>(admin, 'CREW_CREATE', {
      code,
      name: 'Tổ kiểm thử FR-05',
      tradeId: trade.id,
      leaderAccountId: Number(leader.id),
      note: 'Ca kiểm thử tạo Tổ',
    });
    expect(created.response.status).toBe(200);

    const crew = await db.selectFrom('crew').select(['id', 'status']).where('id', '=', String(created.body.id)).executeTakeFirstOrThrow();
    const members = await db
      .selectFrom('crew_member')
        .select(['role', 'account_id', sql<string>`valid_from::text`.as('valid_from'), sql<string | null>`valid_to::text`.as('valid_to')])
      .where('crew_id', '=', String(created.body.id))
      .where('role', '=', 'LEADER')
      .where('valid_to', 'is', null)
      .execute();
    const audit = await db
      .selectFrom('audit_log')
      .select(['action'])
      .where('object_type', '=', 'crew')
      .where('object_id', '=', String(created.body.id))
      .executeTakeFirstOrThrow();
      const today = await sql<{ today: string }>`SELECT vinacon.vn_today()::text AS today`.execute(db);
    expect(crew.status).toBe('ACTIVE');
    expect(members).toHaveLength(1);
    expect(Number(members[0]?.account_id)).toBe(Number(leader.id));
      expect(members[0]?.valid_from).toBe(today.rows[0]?.today);
      expect(members[0]?.valid_to).toBeNull();
    expect(audit.action).toBe('CREW_CREATE');

    const duplicate = await expectError(
      cmd(admin, 'CREW_CREATE', {
        code: 'TCT-01',
        name: 'Tổ trùng mã',
        tradeId: trade.id,
        leaderAccountId: Number(leader.id),
      }),
      'CONFLICT',
      'uq_crew_code',
    );
    expect(duplicate.message).toBe('Mã đã có, chọn mã khác');
  });

  it('TC-05: yêu cầu Tổ trưởng đang Hoạt động và từ chối thiếu hoặc tài khoản đã khóa', async () => {
    const admin = await login('0900000001');
    const trade = await db.selectFrom('trade').select('id').executeTakeFirstOrThrow();
    await expectError(
      cmd(admin, 'CREW_CREATE', { code: `TC05-${Date.now()}`, name: 'Thiếu Tổ trưởng', tradeId: Number(trade.id) }),
      'VALIDATION',
    );

    const account = await cmd<{ id: number; data: { tempPassword: string } }>(admin, 'ACCOUNT_CREATE', {
      fullName: 'Tổ trưởng kiểm thử đã khóa',
      phone: uniquePhone(),
      isAdmin: false,
    });
    await cmd(admin, 'ACCOUNT_LOCK', { accountId: account.body.id, reason: 'Ca kiểm thử FR-05' });
    await expectError(
      cmd(admin, 'CREW_CREATE', {
        code: `TC05-${Date.now()}`,
        name: 'Tổ chọn tài khoản đã khóa',
        tradeId: Number(trade.id),
        leaderAccountId: account.body.id,
      }),
      'RULE',
      'FR-05',
    );
  });

  it('TC-05: cập nhật thông tin và ghi nhật ký thay đổi', async () => {
    const admin = await login('0900000001');
    const leader = await db.selectFrom('account').select('id').where('phone', '=', '0900000011').executeTakeFirstOrThrow();
    const trades = await db.selectFrom('trade').select(['id', 'name']).orderBy('id').execute();
    const code = `TC05-${Date.now()}`;
    const created = await cmd<{ id: number }>(admin, 'CREW_CREATE', {
      code,
      name: 'Tổ trước khi sửa',
      tradeId: Number(trades[0]!.id),
      leaderAccountId: Number(leader.id),
    });
    const updated = await cmd<{ id: number }>(admin, 'CREW_UPDATE', {
      crewId: created.body.id,
      name: 'Tổ sau khi sửa',
      tradeId: Number(trades[1]!.id),
      note: 'Ghi chú đã sửa',
    });
    expect(updated.response.ok).toBe(true);

    const list = await q<{ items: Array<{ id: number; name: string; tradeName: string; note: string | null }>; total: number }>(
      admin,
      'CREWS',
      { q: code, page: 1, pageSize: 10 },
    );
    expect(list.response.ok).toBe(true);
    expect(list.body.items).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: created.body.id, name: 'Tổ sau khi sửa', tradeName: trades[1]!.name, note: 'Ghi chú đã sửa' }),
    ]));
    const audit = await db
      .selectFrom('audit_log')
      .select(['action', 'old_values', 'new_values'])
      .where('object_type', '=', 'crew')
      .where('object_id', '=', String(created.body.id))
      .where('action', '=', 'CREW_UPDATE')
      .executeTakeFirstOrThrow();
    expect(audit.old_values).toBeTruthy();
    expect(audit.new_values).toBeTruthy();
  });

  it('TC-05: không ngừng hoạt động được khi còn Công việc mở và trả blockers theo dự án', async () => {
    const admin = await login('0900000001');
    const coordinator = await login('0900000003');
    const crew = await db.selectFrom('crew').select('id').where('code', '=', 'TCT-01').executeTakeFirstOrThrow();
    const project = await db.selectFrom('project').select('id').where('code', '=', 'NXA').executeTakeFirstOrThrow();
    const area = await db.selectFrom('area').select('id').where('project_id', '=', project.id).where('code', '=', 'K1').executeTakeFirstOrThrow();
    const workType = await db.selectFrom('work_type').select('id').where('project_id', '=', project.id).where('code', '=', 'LCV-02').executeTakeFirstOrThrow();
    const catalogVersion = await db
      .selectFrom('catalog_version')
      .select('id')
      .where('work_type_id', '=', workType.id)
      .where('status', '=', 'EFFECTIVE')
      .executeTakeFirstOrThrow();
    const task = await withAction({ accountId: coordinator.accountId, actingRole: 'COORDINATOR' }, 'TASK_CREATE', async (trx) => {
      const created = await trx
        .insertInto('task')
        .values({
          project_id: project.id,
          area_id: area.id,
          work_type_id: workType.id,
          catalog_version_id: catalogVersion.id,
          code: `TC05-${Date.now()}`,
          name: 'Công việc mở dùng cho TC-05',
          planned_start_date: '2026-10-26',
          due_date: '2026-10-30',
          created_by: coordinator.accountId,
        })
        .returning('id')
        .executeTakeFirstOrThrow();
      return Number(created.id);
    });
    await withAction({ accountId: coordinator.accountId, actingRole: 'COORDINATOR' }, 'ASSIGN', async (trx) => {
      await trx.insertInto('crew_assignment').values({ task_id: String(task), crew_id: String(crew.id), assigned_by: String(coordinator.accountId) }).execute();
      await trx.updateTable('task').set({ status: 'AWAITING_ACCEPTANCE' }).where('id', '=', String(task)).execute();
    });

    const expectedRows = await db
      .selectFrom('project')
      .select(['id', 'code', 'name'])
      .where('id', '=', project.id)
      .executeTakeFirstOrThrow();
    const result = await cmd<{ error: { code: string; message: string; rule?: string; blockers?: Array<{ kind: string; refId: number | null; description: string; todo?: string }> } }>(
      admin,
      'CREW_DEACTIVATE',
      { crewId: Number(crew.id) },
    );
    expect(result.response.status).toBe(422);
    expect(result.body.error.code).toBe('BLOCKED');
    expect(result.body.error.rule).toBe('FR-05');
    expect(result.body.error.blockers).toEqual([
      expect.objectContaining({
        kind: 'OPEN_TASK',
        refId: Number(expectedRows.id),
        description: `${expectedRows.code} ${expectedRows.name}: còn 1 Công việc đang mở`,
      }),
    ]);
    const unchanged = await db.selectFrom('crew').select('status').where('id', '=', String(crew.id)).executeTakeFirstOrThrow();
    expect(unchanged.status).toBe('ACTIVE');
  });

  it('TC-05: ngừng hoạt động Tổ không còn Công việc mở và CSDL chặn chọn lại vào dự án', async () => {
    const admin = await login('0900000001');
    const leader = await db.selectFrom('account').select('id').where('phone', '=', '0900000012').executeTakeFirstOrThrow();
    const project = await db.selectFrom('project').select('id').where('code', '=', 'NXA').executeTakeFirstOrThrow();
    const trade = await db.selectFrom('trade').select('id').executeTakeFirstOrThrow();
    const created = await cmd<{ id: number }>(admin, 'CREW_CREATE', {
      code: `TC05-${Date.now()}`,
      name: 'Tổ không có Công việc mở',
      tradeId: Number(trade.id),
      leaderAccountId: Number(leader.id),
    });
    expect((await cmd(admin, 'CREW_DEACTIVATE', { crewId: created.body.id })).response.ok).toBe(true);
    const crew = await db.selectFrom('crew').select('status').where('id', '=', String(created.body.id)).executeTakeFirstOrThrow();
    expect(crew.status).toBe('INACTIVE');

    await expect(
      withAction({ accountId: admin.accountId, actingRole: 'ADMIN' }, 'PROJECT_CREW_ADD', (trx) =>
        trx.insertInto('project_crew').values({ project_id: project.id, crew_id: String(created.body.id) }).execute(),
      ),
    ).rejects.toMatchObject({ code: 'RULE', rule: 'FR-12' });
  });

  it('TC-05: chỉ kích hoạt lại khi Tổ trưởng hiện tại đang Hoạt động', async () => {
    const admin = await login('0900000001');
    const trade = await db.selectFrom('trade').select('id').executeTakeFirstOrThrow();
    const account = await cmd<{ id: number }>(admin, 'ACCOUNT_CREATE', {
      fullName: 'Tổ trưởng kiểm thử kích hoạt',
      phone: uniquePhone(),
      isAdmin: false,
    });
    const created = await cmd<{ id: number }>(admin, 'CREW_CREATE', {
      code: `TC05-${Date.now()}`,
      name: 'Tổ thử kích hoạt lại',
      tradeId: Number(trade.id),
      leaderAccountId: account.body.id,
    });
    expect((await cmd(admin, 'CREW_DEACTIVATE', { crewId: created.body.id })).response.ok).toBe(true);
    await cmd(admin, 'ACCOUNT_LOCK', { accountId: account.body.id, reason: 'Ca kiểm thử FR-05' });
    await expectError(cmd(admin, 'CREW_REACTIVATE', { crewId: created.body.id }), 'RULE', 'FR-05');
    await cmd(admin, 'ACCOUNT_UNLOCK', { accountId: account.body.id });
    expect((await cmd(admin, 'CREW_REACTIVATE', { crewId: created.body.id })).response.ok).toBe(true);
    const crew = await db.selectFrom('crew').select('status').where('id', '=', String(created.body.id)).executeTakeFirstOrThrow();
    expect(crew.status).toBe('ACTIVE');
  });

  it('TC-05: không có lệnh xóa Tổ và quyền ghi chỉ dành cho Quản trị viên', async () => {
    const admin = await login('0900000001');
    const manager = await login('0900000002');
    const coordinator = await login('0900000003');
    const crew = await db.selectFrom('crew').select('id').where('code', '=', 'TCT-01').executeTakeFirstOrThrow();

    const deletion = await request(`/api/v1/crews/${crew.id}`, { method: 'DELETE', session: admin });
    expect(deletion.response.status).toBe(404);
      await expect(
        withAction({ accountId: admin.accountId, actingRole: 'ADMIN' }, 'CREW_DEACTIVATE', (trx) =>
          trx.deleteFrom('crew').where('id', '=', String(crew.id)).execute(),
        ),
      ).rejects.toMatchObject({ code: 'RULE', rule: 'NFR-16' });

    const commands = [
      ['CREW_CREATE', { code: `TC05-${Date.now()}`, name: 'Tổ không được tạo', tradeId: 1, leaderAccountId: 1 }],
      ['CREW_UPDATE', { crewId: Number(crew.id), name: 'Không được sửa' }],
      ['CREW_DEACTIVATE', { crewId: Number(crew.id) }],
      ['CREW_REACTIVATE', { crewId: Number(crew.id) }],
    ] as const;
    for (const session of [manager, coordinator]) {
      for (const [code, input] of commands) await expectError(cmd(session, code, input), 'FORBIDDEN');
    }
  });

  it('TC-05: tra cứu Tổ theo bộ lọc, phạm vi dự án và phân trang', async () => {
    const admin = await login('0900000001');
    const manager = await login('0900000002');
    const project = await db.selectFrom('project').select('id').where('code', '=', 'NXA').executeTakeFirstOrThrow();
    const result = await q<{ items: Array<{ projectCodes: string[] }>; total: number }>(admin, 'CREWS', {
      page: 1,
      pageSize: 2,
      status: 'ACTIVE',
      projectId: Number(project.id),
    });
    expect(result.response.ok).toBe(true);
    expect(result.body.items).toHaveLength(2);
    expect(result.body.total).toBeGreaterThanOrEqual(6);
    expect(result.body.items.every((item) => item.projectCodes.includes('NXA'))).toBe(true);

    const scoped = await q<{ items: Array<{ projectCodes: string[] }> }>(manager, 'CREWS', {
      page: 1,
      pageSize: 10,
      projectId: Number(project.id),
    });
    expect(scoped.response.ok).toBe(true);
    expect(scoped.body.items.every((item) => item.projectCodes.includes('NXA'))).toBe(true);
  });

  it('TC-05: Quản trị viên quản lý danh mục nghề dùng chung, tên mới theo khóa ngoại và chỉ xóa nghề chưa dùng', async () => {
    const admin = await login('0900000001');
    const qc = await login('0900000005');
    const project = await db.selectFrom('project').select('id').where('code', '=', 'NXA').executeTakeFirstOrThrow();
    const suffix = Date.now();
    const tradeName = `Nghề TC-05 ${suffix}`;
    const created = await cmd<{ ok: true; id: number }>(admin, 'TRADE_CREATE', { name: tradeName });
    expect(created.response.status).toBe(200);

    const trades = await q<Array<{ id: number; name: string }>>(admin, 'TRADES');
    expect(trades.body).toContainEqual({ id: created.body.id, name: tradeName });

    const duplicate = await expectError(cmd(admin, 'TRADE_CREATE', { name: tradeName }), 'CONFLICT', 'uq_trade_name');
    expect(duplicate.message).toBe('Tên nghề đã tồn tại.');
    await expectError(cmd(admin, 'TRADE_CREATE', { name: 'x'.repeat(51) }), 'VALIDATION');

    const leader = await db.selectFrom('account').select('id').where('phone', '=', '0900000011').executeTakeFirstOrThrow();
    const crewCode = `TC05-${suffix}`;
    const crew = await cmd<{ ok: true; id: number }>(admin, 'CREW_CREATE', {
      code: crewCode,
      name: 'Tổ kiểm chứng danh mục nghề',
      tradeId: created.body.id,
      leaderAccountId: Number(leader.id),
    });
    const workType = await cmd<{ ok: true; id: number }>(qc, 'WORK_TYPE_CREATE', {
      projectId: Number(project.id),
      code: `TC05${suffix}`,
      name: 'Loại công việc kiểm chứng nghề',
      tradeId: created.body.id,
    });

    const renamed = `Nghề đã sửa TC-05 ${suffix}`;
    const updated = await cmd(admin, 'TRADE_UPDATE', { tradeId: created.body.id, name: renamed });
    expect(updated.response.status).toBe(200);
    const crewList = await q<{ items: Array<{ id: number; tradeName: string }> }>(admin, 'CREWS', { q: crewCode });
    expect(crewList.body.items).toContainEqual(expect.objectContaining({ id: crew.body.id, tradeName: renamed }));
    const workTypes = await q<Array<{ id: number; tradeId: number | null }>>(qc, 'WORK_TYPES', { projectId: Number(project.id) });
    expect(workTypes.body).toContainEqual(expect.objectContaining({ id: workType.body.id, tradeId: created.body.id }));

    const blocked = await expectError(cmd(admin, 'TRADE_DELETE', { tradeId: created.body.id }), 'BLOCKED', 'FR-05');
    expect(blocked.message).toContain('1 Tổ');
    expect(blocked.message).toContain('1 Loại công việc');
    await expectError(cmd(qc, 'TRADE_UPDATE', { tradeId: created.body.id, name: 'Không đủ quyền' }), 'FORBIDDEN');

    const unused = await cmd<{ ok: true; id: number }>(admin, 'TRADE_CREATE', { name: `Nghề chưa dùng ${suffix}` });
    expect((await cmd(admin, 'TRADE_DELETE', { tradeId: unused.body.id })).response.ok).toBe(true);
    const afterDelete = await q<Array<{ id: number; name: string }>>(admin, 'TRADES');
    expect(afterDelete.body.some((trade) => trade.id === unused.body.id)).toBe(false);
  });
});
