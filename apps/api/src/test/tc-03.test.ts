import { describe, expect, it } from 'vitest';
import bcrypt from 'bcryptjs';
import { db } from '../db/kysely';
import { cmd, expectError, login, q, uniquePhone, useTestDatabase } from './helpers';

useTestDatabase();

describe('TC-03: Đổi và đặt lại mật khẩu', () => {
  it('từ chối mật khẩu yếu, kiểm mật khẩu hiện tại và không ghi nội dung mật khẩu vào nhật ký', async () => {
    const admin = await login('0900000001');
    const phone = uniquePhone();
    const created = await cmd<{ id: number; data: { tempPassword: string } }>(admin, 'ACCOUNT_CREATE', { fullName: 'Người đổi mật khẩu', phone, isAdmin: false });
    const accountId = created.body.id;
    const firstTempPassword = created.body.data.tempPassword;
    const user = await login(phone, firstTempPassword);

    await expectError(cmd(user, 'AUTH_CHANGE_PASSWORD', {
      currentPassword: firstTempPassword,
      newPassword: 'Weak123',
      confirmPassword: 'Weak123',
    }), 'VALIDATION');
    await expectError(cmd(user, 'AUTH_CHANGE_PASSWORD', {
      currentPassword: 'MatKhauKhac8',
      newPassword: 'StrongPass8',
      confirmPassword: 'StrongPass8',
    }), 'VALIDATION');
    await expectError(cmd(user, 'AUTH_CHANGE_PASSWORD', {
      currentPassword: firstTempPassword,
      newPassword: 'StrongPass8',
      confirmPassword: 'StrongPass9',
    }), 'VALIDATION');

    const changed = await cmd(user, 'AUTH_CHANGE_PASSWORD', {
      currentPassword: firstTempPassword,
      newPassword: 'StrongPass8',
      confirmPassword: 'StrongPass8',
    });
    expect(changed.response.ok).toBe(true);
    const accountAfterChange = await db.selectFrom('account').select(['password_hash', 'must_change_password']).where('id', '=', String(accountId)).executeTakeFirstOrThrow();
    expect(accountAfterChange.must_change_password).toBe(false);
    expect(accountAfterChange.password_hash).not.toBe('StrongPass8');
    expect(await bcrypt.compare('StrongPass8', accountAfterChange.password_hash)).toBe(true);

    const mobile = await login(phone, 'StrongPass8', 'MOBILE');
    expect((await cmd(mobile, 'AUTH_SET_PUSH_TOKEN', {
      devicePlatform: 'ANDROID',
      pushToken: 'ExponentPushToken[TC03-reset-password]',
    })).response.ok).toBe(true);

    const reset = await cmd<{ data: { tempPassword: string } }>(admin, 'ACCOUNT_RESET_PASSWORD', { accountId });
    expect(reset.response.ok).toBe(true);
    const resetPassword = reset.body.data.tempPassword;
    expect(resetPassword).not.toBe(firstTempPassword);
    const accountAfterReset = await db.selectFrom('account').select(['password_hash', 'must_change_password']).where('id', '=', String(accountId)).executeTakeFirstOrThrow();
    expect(accountAfterReset.must_change_password).toBe(true);
    expect(await bcrypt.compare(resetPassword, accountAfterReset.password_hash)).toBe(true);

    const resetUser = await login(phone, resetPassword);
    const me = await q<{ mustChangePassword: boolean }>(resetUser, 'ME');
    expect(me.body.mustChangePassword).toBe(true);

    const mobileSessions = await db.selectFrom('auth_session')
      .select(['device_platform as devicePlatform', 'push_token as pushToken'])
      .where('account_id', '=', String(accountId))
      .where('channel', '=', 'MOBILE')
      .where('ended_at', 'is', null)
      .execute();
    expect(mobileSessions).toEqual([{ devicePlatform: null, pushToken: null }]);

    const auditRows = await db.selectFrom('audit_log').select(['old_values', 'new_values']).where('object_type', '=', 'account').where('object_id', '=', String(accountId)).execute();
    const audit = JSON.stringify(auditRows);
    expect(audit).not.toContain(firstTempPassword);
    expect(audit).not.toContain('StrongPass8');
    expect(audit).not.toContain(resetPassword);
  });
});
