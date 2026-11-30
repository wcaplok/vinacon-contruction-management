import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MESSAGES } from '@vinacon/shared';

vi.mock('react-native', () => ({ Platform: { OS: 'web' } }));
vi.mock('expo-constants', () => ({ default: {} }));
vi.mock('expo-file-system', () => ({ File: class {} }));
const saved = vi.hoisted(() => ({
  getRememberedToken: vi.fn<(phone: string) => Promise<string | null>>(),
  clearRememberedToken: vi.fn<(phone: string, token: string) => Promise<void>>(),
  removeRememberedAccount: vi.fn<(phone: string, token: string | null) => Promise<boolean>>(),
}));
vi.mock('../session-storage', () => ({ getStoredToken: async () => 'phien-hien-tai', ...saved }));

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it('hủy request API nếu máy chủ không phản hồi trong thời hạn', async () => {
  vi.useFakeTimers();
  vi.stubEnv('EXPO_PUBLIC_API_URL', 'http://localhost:3000/api/v1');
  const fetchMock = vi.fn((_input: RequestInfo | URL, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
    init?.signal?.addEventListener('abort', () => {
      const error = new Error('The operation was aborted.');
      error.name = 'AbortError';
      reject(error);
    }, { once: true });
  }));
  vi.stubGlobal('fetch', fetchMock);

  const { runCommand } = await import('./client');
  const pending = runCommand('AUTH_LOGIN', {
    phone: '0900000002', password: 'MatKhauSai', channel: 'WEB',
  });
  const rejection = expect(pending).rejects.toThrow('Máy chủ không phản hồi');
  await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
  const [, init] = fetchMock.mock.calls[0] ?? [];
  expect(init?.signal).toBeInstanceOf(AbortSignal);

  await vi.advanceTimersByTimeAsync(30_000);
  await rejection;
});

it('báo ảnh kiểm đã mất trước khi gửi request tải ảnh', async () => {
  vi.stubEnv('EXPO_PUBLIC_API_URL', 'https://vinacon-api.eszxcvfd.workers.dev/api/v1');
  const fetchMock = vi.fn<typeof fetch>();
  vi.stubGlobal('fetch', fetchMock);

  const { LocalPhotoUnavailableError, uploadInspectionPhoto } = await import('./client');
  await expect(uploadInspectionPhoto({
    localUri: 'file:///kiem/anh-da-mat.jpg',
    clientUuid: 'c00f48ac-2441-4f14-933d-6b315b55b82b',
    requestId: 37,
    deviceTime: '2026-11-30T15:00:00.000Z',
  })).rejects.toBeInstanceOf(LocalPhotoUnavailableError);
  expect(fetchMock).not.toHaveBeenCalled();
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

describe('TC-01: tiếp tục bằng tài khoản đã ghi nhớ', () => {
  const phone = '0900000002';
  const token = 'phien-da-ghi-nho';
  const me = { accountId: 2, phone, fullName: 'Trần Văn Quang', jobTitle: null, channel: 'WEB', projects: [], isAdmin: false, mustChangePassword: false };
  const request = vi.fn<typeof fetch>();

  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubEnv('EXPO_PUBLIC_API_URL', 'http://localhost:3000/api/v1');
    vi.stubGlobal('fetch', request);
    saved.getRememberedToken.mockResolvedValue(token);
  });

  it('dùng lại phiên sau khi máy chủ xác nhận đúng người, chỉ gọi ME một lần', async () => {
    const { restoreRememberedAccount } = await import('./auth');
    request.mockResolvedValue(Response.json(me));
    expect(await restoreRememberedAccount(phone)).toEqual({ token, me });
    expect(request).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledWith(expect.stringMatching(/\/me$/),
      expect.objectContaining({ headers: expect.objectContaining({ Authorization: `Bearer ${token}` }) }));
  });

  it('tài khoản chỉ còn tên thì chuyển tới mật khẩu ngay trên máy', async () => {
    const { restoreRememberedAccount } = await import('./auth');
    saved.getRememberedToken.mockResolvedValue(null);
    expect(await restoreRememberedAccount(phone)).toBeNull();
    expect(request).not.toHaveBeenCalled();
  });

  it.each(['SESSION_EXPIRED', 'UNAUTHENTICATED'])('yêu cầu mật khẩu khi máy chủ trả về %s', async (code) => {
    const { restoreRememberedAccount } = await import('./auth');
    request.mockResolvedValue(Response.json({ error: { code, message: MESSAGES.SESSION_ENDED } }, { status: 401 }));
    expect(await restoreRememberedAccount(phone)).toBeNull();
    expect(saved.clearRememberedToken).toHaveBeenCalledWith(phone, token);
  });

  it('yêu cầu mật khẩu nếu phiên lưu nhầm danh tính', async () => {
    const { restoreRememberedAccount } = await import('./auth');
    request.mockResolvedValue(Response.json({ ...me, phone: '0900000003' }));
    expect(await restoreRememberedAccount(phone)).toBeNull();
    expect(saved.clearRememberedToken).toHaveBeenCalledWith(phone, token);
  });

  it('bỏ kết quả trả về muộn nếu thẻ khác đã thay phiên', async () => {
    const { restoreRememberedAccount } = await import('./auth');
    saved.getRememberedToken.mockResolvedValueOnce(token).mockResolvedValue('phien-moi');
    request.mockResolvedValue(Response.json(me));
    expect(await restoreRememberedAccount(phone)).toBeNull();
    expect(saved.clearRememberedToken).not.toHaveBeenCalled();
  });

  it('giữ phiên để chọn lại sau khi mất mạng', async () => {
    const { restoreRememberedAccount } = await import('./auth');
    request.mockRejectedValueOnce(new TypeError('Mất kết nối')).mockResolvedValueOnce(Response.json(me));
    await expect(restoreRememberedAccount(phone)).rejects.toThrow('Mất kết nối');
    expect(saved.clearRememberedToken).not.toHaveBeenCalled();
    expect(await restoreRememberedAccount(phone)).toEqual({ token, me });
  });
});

describe('TC-01: quên tài khoản trên thiết bị này', () => {
  const phone = '0900000003';
  const token = 'phien-can-quen';
  const request = vi.fn<typeof fetch>();

  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubEnv('EXPO_PUBLIC_API_URL', 'http://localhost:3000/api/v1');
    vi.stubGlobal('fetch', request);
    saved.getRememberedToken.mockResolvedValue(token);
    saved.removeRememberedAccount.mockResolvedValue(true);
  });

  it('chỉ còn tên thì quên được ngay khi mất mạng', async () => {
    const { forgetLoginAccount } = await import('./auth');
    saved.getRememberedToken.mockResolvedValue(null);
    expect(await forgetLoginAccount(phone)).toBe(true);
    expect(request).not.toHaveBeenCalled();
    expect(saved.removeRememberedAccount).toHaveBeenCalledWith(phone, null);
  });

  it.each([200, 401])('gỡ bản lưu sau khi kết thúc phiên hoặc phiên đã hết hiệu lực, HTTP %s', async (status) => {
    const { forgetLoginAccount } = await import('./auth');
    request.mockResolvedValue(Response.json(status === 200 ? { ok: true }
      : { error: { code: 'UNAUTHENTICATED', message: MESSAGES.SESSION_ENDED } }, { status }));
    expect(await forgetLoginAccount(phone)).toBe(true);
    expect(request).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledWith(expect.stringMatching(/\/auth\/logout$/), expect.objectContaining({
      method: 'POST', headers: expect.objectContaining({ Authorization: `Bearer ${token}` }),
    }));
    expect(saved.removeRememberedAccount).toHaveBeenCalledWith(phone, token);
  });

  it('còn mã phiên thì cho thử lại nếu chưa liên lạc được với máy chủ', async () => {
    const { forgetLoginAccount } = await import('./auth');
    request.mockRejectedValueOnce(new TypeError('Mất kết nối')).mockResolvedValueOnce(Response.json({ ok: true }));
    await expect(forgetLoginAccount(phone)).rejects.toThrow('Mất kết nối');
    expect(saved.removeRememberedAccount).not.toHaveBeenCalled();
    expect(await forgetLoginAccount(phone)).toBe(true);
  });
});
