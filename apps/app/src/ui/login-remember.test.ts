import { readFile } from 'node:fs/promises';
import { URL } from 'node:url';
import { describe, expect, it } from 'vitest';

describe('TC-01: lựa chọn ghi nhớ và xóa bản lưu trên thiết bị', () => {
  it('ghi rõ phạm vi thiết bị ngay trong nhãn của ô ghi nhớ', async () => {
    const form = await readFile(new URL('./LoginForm.tsx', import.meta.url), 'utf8');
    expect(form).toContain('accessibilityLabel="Ghi nhớ đăng nhập trên thiết bị này"');
    expect(form).not.toContain('Chỉ chọn trên thiết bị cá nhân');
  });

  it('phân biệt chọn tài khoản và xóa bản lưu, xác nhận đúng danh tính', async () => {
    const screen = await readFile(new URL('../../app/login.tsx', import.meta.url), 'utf8');
    expect(screen).toContain('Xóa trên thiết bị này?');
    expect(screen).toContain('confirmLabel="Xóa"');
    expect(screen).toContain('cancelLabel="Hủy"');
    expect(screen).toContain('forgetTarget.fullName');
    expect(screen).toContain('forgetTarget.phone');
  });
});
