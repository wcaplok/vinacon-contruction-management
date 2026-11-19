import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { MESSAGES, SESSION_END_REASON_LABEL } from '@vinacon/shared';

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const noProjectScreen = 'apps/app/src/ui/NoProjectScreen.tsx';
const indexRoute = 'apps/app/app/index.tsx';

async function read(relativePath: string): Promise<string> {
  return await readFile(join(repositoryRoot, relativePath), 'utf8');
}

describe('Issue 54: tài khoản chưa được phân công dự án', () => {
  it('hợp đồng có câu chưa phân công và nhãn Đăng xuất', () => {
    expect(MESSAGES.NO_PROJECT).toBe('Bạn chưa được phân công vào dự án nào.');
    expect(SESSION_END_REASON_LABEL.LOGOUT).toBe('Đăng xuất');
  });

  it('màn hình chặn lấy câu từ hợp đồng thay vì gõ tay', async () => {
    const source = await read(noProjectScreen);
    expect(source).toContain('MESSAGES.NO_PROJECT');
    expect(source).toContain('SESSION_END_REASON_LABEL.LOGOUT');
    expect(source).toContain('Quản trị viên');
    expect(source).toContain('Quản lý dự án');
  });

  it('màn hình chặn có nút Đăng xuất gọi signOut rồi về MH-C01', async () => {
    const source = await read(noProjectScreen);
    expect(source).toContain('await signOut()');
    expect(source).toContain("router.replace('/login')");
    expect(source).toContain('disabled={busy}');
  });

  it('màn hình chặn chừa safe-area để chữ không chạm thanh trạng thái', async () => {
    const source = await read(noProjectScreen);
    expect(source).toContain('useSafeAreaInsets');
    expect(source).toContain('insets.top');
    expect(source).toContain('insets.bottom');
  });

  it('route gốc dùng màn hình chặn cho mọi nhánh không có dự án hoặc không có vai trò', async () => {
    const source = await read(indexRoute);
    expect(source).toContain("import { NoProjectScreen } from '../src/ui/NoProjectScreen';");
    expect(source).toContain('if (!project) return <NoProjectScreen />;');
    expect(source).toContain('if (!role) return <NoProjectScreen />;');
    expect(source).toContain('if (!route) return <NoProjectScreen />;');
  });

  it('route gốc không còn tự vẽ màn hình chưa phân công hay tự đăng xuất', async () => {
    const source = await read(indexRoute);
    expect(source).not.toContain('styles.noProject');
    expect(source).not.toContain('async function logout()');
    // Chỉ còn đúng một lần chuyển /account: nhánh buộc đổi mật khẩu (MH-C02), không phải nhánh chưa phân công.
    expect(source.match(/Redirect href="\/account"/g)).toHaveLength(1);
    expect(source).toContain('if (me.mustChangePassword) return <Redirect href="/account" />;');
  });
});
