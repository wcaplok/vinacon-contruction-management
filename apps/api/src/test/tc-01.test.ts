import { describe, expect, it } from 'vitest';
import { MESSAGES } from '@vinacon/shared';
import { db } from '../db/kysely';
import { withAction } from '../db/withAction';
import { cmd, expectError, getError, login, q, request, sessionIdForToken, uniquePhone, useTestDatabase } from './helpers';

useTestDatabase();

describe('TC-01: Đăng nhập, phiên và quyền nền', () => {
  it.each([
    { platform: 'Web', phone: '0900000002', channel: 'WEB', expectedTitle: 'Chỉ huy trưởng' },
    { platform: 'Android', phone: '0900000011', channel: 'MOBILE', devicePlatform: 'ANDROID', expectedTitle: 'Tổ trưởng cốt thép' },
    { platform: 'iOS', phone: '0900000005', channel: 'MOBILE', devicePlatform: 'IOS', expectedTitle: 'Kỹ sư QA/QC' },
  ] as const)('trả chức danh của tài khoản khi đăng nhập và khôi phục phiên trên $platform', async ({
    platform: _platform, expectedTitle, ...input
  }) => {
    const signedIn = await cmd<{ token: string; me: { accountId: number; jobTitle: string | null } }>(
      null, 'AUTH_LOGIN', { ...input, password: 'Vinacon2026' },
    );
    expect(signedIn.response.status).toBe(200);
    expect(signedIn.body.me.jobTitle).toBe(expectedTitle);
    const me = await q<{ jobTitle: string | null }>({
      token: signedIn.body.token, channel: input.channel, accountId: signedIn.body.me.accountId,
    }, 'ME');
    expect(me.response.ok).toBe(true);
    expect(me.body.jobTitle).toBe(expectedTitle);
  });

  it('chỉ trả dự án được phân công và dùng chung thông báo khi sai thông tin', async () => {
    const manager = await login('0900000002');
    const me = await q<{ projects: Array<{ id: number }> }>(manager, 'ME');
    const projects = await q<Array<{ id: number }>>(manager, 'PROJECTS');
    expect(me.response.ok).toBe(true);
    expect(me.body.projects.length).toBeGreaterThan(0);
    expect(projects.body.map((project) => project.id).sort()).toEqual(me.body.projects.map((project) => project.id).sort());

    const wrongPassword = await cmd(null, 'AUTH_LOGIN', { phone: '0900000001', password: 'SaiMatKhau8', channel: 'WEB' });
    const unknownPhone = await cmd(null, 'AUTH_LOGIN', { phone: '0999999999', password: 'SaiMatKhau8', channel: 'WEB' });
    expect((await getError(wrongPassword)).message).toBe(MESSAGES.LOGIN_FAILED);
    expect((await getError(unknownPhone)).message).toBe(MESSAGES.LOGIN_FAILED);
  });

  it('từ chối sai kênh, bắt buộc đổi mật khẩu tạm và chặn tài khoản Đã khóa', async () => {
    const admin = await login('0900000001');
    const adminWrongChannel = await cmd(null, 'AUTH_LOGIN', { phone: '0900000001', password: 'Vinacon2026', channel: 'MOBILE', devicePlatform: 'ANDROID' });
    expect((await getError(adminWrongChannel)).message).toBe(MESSAGES.WRONG_CHANNEL_ADMIN);
    const leaderWrongChannel = await cmd(null, 'AUTH_LOGIN', { phone: '0900000011', password: 'Vinacon2026', channel: 'WEB' });
    expect((await getError(leaderWrongChannel)).message).toBe(MESSAGES.WRONG_CHANNEL_LEADER);

    const phone = uniquePhone();
    const created = await cmd<{ id: number; data: { tempPassword: string } }>(admin, 'ACCOUNT_CREATE', { fullName: 'Tài khoản kiểm thử', phone, isAdmin: false });
    expect(created.response.ok).toBe(true);
    const tempPassword = created.body.data.tempPassword;
    const newUser = await login(phone, tempPassword);
    const me = await q<{ mustChangePassword: boolean; jobTitle: string | null }>(newUser, 'ME');
    expect(me.body.mustChangePassword).toBe(true);
    expect(me.body.jobTitle).toBeNull();
    await expectError(q(newUser, 'PROJECTS'), 'PASSWORD_CHANGE_REQUIRED');

    const changed = await cmd(newUser, 'AUTH_CHANGE_PASSWORD', {
      currentPassword: tempPassword,
      newPassword: 'StrongPass8',
      confirmPassword: 'StrongPass8',
    });
    expect(changed.response.ok).toBe(true);

    const locked = await cmd(admin, 'ACCOUNT_LOCK', { accountId: created.body.id, reason: 'Kiểm thử khóa tài khoản' });
    expect(locked.response.ok).toBe(true);
    await expectError(q(newUser, 'ME'), 'UNAUTHENTICATED');
    const blockedLogin = await cmd(null, 'AUTH_LOGIN', { phone, password: 'StrongPass8', channel: 'WEB' });
    expect((await getError(blockedLogin)).message).toBe(MESSAGES.ACCOUNT_LOCKED);
  });

  it('khóa đăng nhập sau năm lần sai và giới hạn mười yêu cầu mỗi phút theo IP', async () => {
    const admin = await login('0900000001');
    const phone = uniquePhone();
    const created = await cmd<{ id: number; data: { tempPassword: string } }>(admin, 'ACCOUNT_CREATE', { fullName: 'Tài khoản giới hạn', phone, isAdmin: false });
    expect(created.response.ok).toBe(true);

    const ip = `198.51.100.${Math.floor(Math.random() * 200) + 20}`;
    for (let attempt = 1; attempt <= 4; attempt += 1) {
      const failure = await cmd(null, 'AUTH_LOGIN', { phone, password: 'SaiMatKhau8', channel: 'WEB' }, ip);
      expect((await getError(failure)).message).toBe(MESSAGES.LOGIN_FAILED);
    }
    const fifth = await cmd(null, 'AUTH_LOGIN', { phone, password: 'SaiMatKhau8', channel: 'WEB' }, ip);
    expect((await getError(fifth)).message).toBe(MESSAGES.LOGIN_THROTTLED);
    const account = await db.selectFrom('account').select(['failed_login_count', 'login_blocked_until']).where('id', '=', String(created.body.id)).executeTakeFirstOrThrow();
    expect(account.failed_login_count).toBe(0);
    expect(account.login_blocked_until?.getTime()).toBeGreaterThan(Date.now());

    const limitIp = `203.0.113.${Math.floor(Math.random() * 200) + 20}`;
    for (let attempt = 0; attempt < 10; attempt += 1) {
      const response = await cmd(null, 'AUTH_LOGIN', { phone: '0999999998', password: 'SaiMatKhau8', channel: 'WEB' }, limitIp);
      expect(response.response.status).toBe(401);
    }
    const limited = await cmd(null, 'AUTH_LOGIN', { phone: '0999999998', password: 'SaiMatKhau8', channel: 'WEB' }, limitIp);
    expect(limited.response.status).toBe(429);
  });

  it('phiên Web hết hạn sau tám giờ không thao tác, còn phiên Mobile', async () => {
    const web = await login('0900000002', 'Vinacon2026', 'WEB');
    const webSessionId = await sessionIdForToken(web.token);
    await withAction({ accountId: web.accountId, actingRole: 'SYSTEM' }, 'SESSION_ACTIVITY', async (trx) => {
      await trx.updateTable('auth_session').set({ last_activity_at: new Date(Date.now() - 9 * 60 * 60_000), expires_at: new Date(Date.now() - 1_000) }).where('id', '=', webSessionId).execute();
    });
    await expectError(q(web, 'ME'), 'SESSION_EXPIRED');
    const endedWeb = await db.selectFrom('auth_session').select(['ended_at', 'end_reason']).where('id', '=', webSessionId).executeTakeFirstOrThrow();
    expect(endedWeb.end_reason).toBe('EXPIRED');

    const mobile = await login('0900000002', 'Vinacon2026', 'MOBILE');
    const mobileSessionId = await sessionIdForToken(mobile.token);
    await withAction({ accountId: mobile.accountId, actingRole: 'SYSTEM' }, 'SESSION_ACTIVITY', async (trx) => {
      await trx.updateTable('auth_session').set({ last_activity_at: new Date(Date.now() - 9 * 60 * 60_000) }).where('id', '=', mobileSessionId).execute();
    });
    const stillActive = await q<{ accountId: number }>(mobile, 'ME');
    expect(stillActive.response.ok).toBe(true);
    expect(stillActive.body.accountId).toBe(mobile.accountId);
  });

  it('đăng xuất kết thúc đúng phiên, tài khoản khác đã đăng nhập trên cùng thiết bị vẫn dùng được', async () => {
    const manager = await login('0900000002');
    const coordinator = await login('0900000003');
    expect((await cmd(coordinator, 'AUTH_LOGOUT', {})).response.ok).toBe(true);
    await expectError(q(coordinator, 'ME'), 'UNAUTHENTICATED');
    const current = await q<{ accountId: number }>(manager, 'ME');
    expect(current.response.ok).toBe(true);
    expect(current.body.accountId).toBe(manager.accountId);
  });

  it('kết thúc phiên được quên ở Web, phiên Mobile của cùng tài khoản vẫn dùng được', async () => {
    const browser = await login('0900000003');
    const mobile = await login('0900000003', 'Vinacon2026', 'MOBILE');
    expect((await cmd(browser, 'AUTH_LOGOUT', {})).response.ok).toBe(true);
    await expectError(q(browser, 'ME'), 'UNAUTHENTICATED');
    expect((await q(mobile, 'ME')).response.ok).toBe(true);
  });

  it('từ chối gọi trực tiếp truy vấn quản trị từ người không có quyền', async () => {
    const manager = await login('0900000002');
    await expectError(q(manager, 'ACCOUNTS'), 'FORBIDDEN');
    const direct = await request('/api/v1/accounts', { session: manager });
    expect(direct.response.status).toBe(403);
  });
});
