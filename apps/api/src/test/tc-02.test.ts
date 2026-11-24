import { describe, expect, it } from 'vitest';
import { db } from '../db/kysely';
import { cmd, expectError, login, q, request, uniquePhone, useTestDatabase } from './helpers';

useTestDatabase();

describe('TC-02: Quản lý tài khoản', () => {
  it('đưa tài khoản vừa tạo lên đầu trước khi phân trang', async () => {
    const admin = await login('0900000001');
    const phone = uniquePhone();
    const created = await cmd<{ id: number }>(admin, 'ACCOUNT_CREATE', {
      fullName: 'Võ Kiểm Thử', phone, isAdmin: false,
    });
    expect(created.response.ok).toBe(true);
    const first = await q<{ items: { id: number }[] }>(admin, 'ACCOUNTS', { page: 1, pageSize: 1 });
    expect(first.body.items.map((row) => row.id)).toEqual([created.body.id]);

    const open = await q<{ items: { id: number }[]; total: number; viewCounts: { open: number; processed: number; total: number } }>(admin, 'ACCOUNTS', {
      page: 1, pageSize: 1, q: phone, isAdmin: false, view: 'OPEN',
    });
    expect(open.body.items.map((row) => row.id)).toEqual([created.body.id]);
    expect(open.body.viewCounts).toEqual({ open: 1, processed: 0, total: 1 });
  });

  it('tạo, tìm, cập nhật, khóa và mở khóa mà vẫn giữ vai trò và dữ liệu cũ', async () => {
    const admin = await login('0900000001');
    const phone = uniquePhone();
    const created = await cmd<{ id: number; data: { tempPassword: string } }>(admin, 'ACCOUNT_CREATE', {
      fullName: 'Tài khoản quản trị thử',
      phone,
      email: 'kiemthu@vinacon.example',
      jobTitle: 'Kỹ sư thi công',
      isAdmin: false,
    });
    expect(created.response.ok).toBe(true);
    const accountId = created.body.id;
    const tempPassword = created.body.data.tempPassword;

    const duplicate = await cmd(admin, 'ACCOUNT_CREATE', { fullName: 'Số trùng', phone: '0900000001', isAdmin: false });
    expect(duplicate.response.ok).toBe(false);
    await expectError(cmd(admin, 'ACCOUNT_UPDATE', { accountId, phone: '0900000001' }), 'CONFLICT');

    const updatedPhone = uniquePhone();
    const updated = await cmd(admin, 'ACCOUNT_UPDATE', {
      accountId,
      fullName: 'Tài khoản đã cập nhật',
      phone: updatedPhone,
      email: 'da.cap.nhat@vinacon.example',
      jobTitle: 'Chỉ huy trưởng',
    });
    expect(updated.response.ok).toBe(true);
    const accounts = await q<{ items: Array<{ id: number; fullName: string; phone: string }> }>(admin, 'ACCOUNTS', { q: updatedPhone });
    expect(accounts.response.ok, JSON.stringify(accounts.body)).toBe(true);
    expect(accounts.body.items).toContainEqual({ id: accountId, fullName: 'Tài khoản đã cập nhật', phone: updatedPhone, email: 'da.cap.nhat@vinacon.example', jobTitle: 'Chỉ huy trưởng', isAdmin: false, status: 'ACTIVE', lockReason: null });

    const leaderSession = await login('0900000011', 'Vinacon2026', 'MOBILE');
    const leaderId = leaderSession.accountId;
    const holdings = await q<{
      leaderOf: Array<{ crewId: number; name: string }>;
      memberships: Array<{ projectId: number; role: string }>;
      openIssues: Array<{ projectId: number; count: number }>;
    }>(admin, 'ACCOUNT_HOLDINGS', { accountId: leaderId });
    expect(holdings.body.leaderOf.length).toBeGreaterThan(0);

    const rosterBefore = await db.selectFrom('crew_member').select('id').where('account_id', '=', String(leaderId)).where('role', '=', 'LEADER').where('valid_to', 'is', null).execute();
    const membershipsBefore = await db.selectFrom('project_member').select('id').where('account_id', '=', String(leaderId)).where('valid_to', 'is', null).execute();
    const locked = await cmd<{ data: { holdings: { leaderOf: Array<{ crewId: number }>; transferredIssues: Array<unknown> } } }>(admin, 'ACCOUNT_LOCK', { accountId: leaderId, reason: 'Tạm nghỉ theo ca kiểm TC-02' });
    expect(locked.response.ok).toBe(true);
    expect(locked.body.data.holdings.leaderOf.length).toBe(holdings.body.leaderOf.length);
    expect(locked.body.data.holdings.transferredIssues).toBeDefined();
    await expectError(q(leaderSession, 'ME'), 'UNAUTHENTICATED');

    const session = await db.selectFrom('auth_session').select(['ended_at', 'end_reason']).where('account_id', '=', String(leaderId)).where('end_reason', '=', 'ACCOUNT_LOCKED').executeTakeFirst();
    expect(session?.ended_at).toBeInstanceOf(Date);
    expect(session?.end_reason).toBe('ACCOUNT_LOCKED');
    const rosterAfter = await db.selectFrom('crew_member').select('id').where('account_id', '=', String(leaderId)).where('role', '=', 'LEADER').where('valid_to', 'is', null).execute();
    const membershipsAfter = await db.selectFrom('project_member').select('id').where('account_id', '=', String(leaderId)).where('valid_to', 'is', null).execute();
    expect(rosterAfter.map((row) => row.id)).toEqual(rosterBefore.map((row) => row.id));
    expect(membershipsAfter.map((row) => row.id)).toEqual(membershipsBefore.map((row) => row.id));

    const unlocked = await cmd(admin, 'ACCOUNT_UNLOCK', { accountId: leaderId });
    expect(unlocked.response.ok).toBe(true);
    const leaderAfterUnlock = await db.selectFrom('account').select(['status', 'failed_login_count', 'login_blocked_until']).where('id', '=', String(leaderId)).executeTakeFirstOrThrow();
    expect(leaderAfterUnlock.status).toBe('ACTIVE');
    expect(leaderAfterUnlock.failed_login_count).toBe(0);
    expect(leaderAfterUnlock.login_blocked_until).toBeNull();
    expect((await login('0900000011', 'Vinacon2026', 'MOBILE')).accountId).toBe(leaderId);

    const deletion = await request(`/api/v1/accounts/${accountId}`, { method: 'DELETE', session: admin });
    expect(deletion.response.status).toBe(404);
    const retained = await db.selectFrom('account').select(['id', 'phone']).where('id', '=', String(accountId)).executeTakeFirst();
    expect(retained?.phone).toBe(updatedPhone);
    expect(tempPassword.length).toBeGreaterThan(0);
  });
});
