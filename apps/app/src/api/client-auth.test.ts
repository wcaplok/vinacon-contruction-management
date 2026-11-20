import { afterEach, expect, it, vi } from 'vitest';
import { MESSAGES } from '@vinacon/shared';

vi.mock('react-native', () => ({ Platform: { OS: 'web' } }));
vi.mock('expo-constants', () => ({ default: {} }));
vi.mock('expo-file-system', () => ({ File: class {} }));
vi.mock('../session-storage', () => ({ getStoredToken: async () => 'phien-hien-tai' }));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it('đăng nhập sai mật khẩu từ hộp thoại chuyển tài khoản vẫn giữ phiên đang dùng', async () => {
  vi.stubEnv('EXPO_PUBLIC_API_URL', 'http://localhost:3000/api/v1');
  const fetchMock = vi.fn(async () => new Response(JSON.stringify({
    error: { code: 'UNAUTHENTICATED', message: MESSAGES.LOGIN_FAILED },
  }), { status: 401 }));
  vi.stubGlobal('fetch', fetchMock);

  const { registerSessionInvalidHandler, runCommand } = await import('./client');
  const reset = vi.fn();
  const unregister = registerSessionInvalidHandler(reset);
  try {
    await expect(runCommand('AUTH_LOGIN', {
      phone: '0900000002', password: 'MatKhauSai', channel: 'WEB',
    })).rejects.toThrow(MESSAGES.LOGIN_FAILED);
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/auth/login'),
      expect.objectContaining({ headers: expect.not.objectContaining({ Authorization: expect.anything() }) }),
    );
    expect(reset).not.toHaveBeenCalled();
  } finally {
    unregister();
  }
});

it('kiểm tra tài khoản đã ghi nhớ bằng phiên của chính tài khoản đó', async () => {
  vi.stubEnv('EXPO_PUBLIC_API_URL', 'http://localhost:3000/api/v1');
  const fetchMock = vi.fn(async () => new Response('{}'));
  vi.stubGlobal('fetch', fetchMock);

  const { runQuery } = await import('./client');
  await runQuery('ME', {}, undefined, 'phien-da-ghi-nho');
  expect(fetchMock).toHaveBeenCalledWith(
    expect.stringMatching(/\/me$/),
    expect.objectContaining({ headers: expect.objectContaining({ Authorization: 'Bearer phien-da-ghi-nho' }) }),
  );
});
