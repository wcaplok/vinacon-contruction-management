import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { platform, secure } = vi.hoisted(() => ({
  platform: { OS: 'web' },
  secure: new Map<string, string>(),
}));
vi.mock('react-native', () => ({ Platform: platform }));
vi.mock('expo-secure-store', () => ({
  getItemAsync: async (key: string) => secure.get(key) ?? null,
  setItemAsync: async (key: string, value: string) => { secure.set(key, value); },
  deleteItemAsync: async (key: string) => { secure.delete(key); },
}));

function storage() {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, value); },
    removeItem: (key: string) => { data.delete(key); },
  };
}

async function reload() {
  vi.resetModules();
  return import('./session-storage');
}

beforeEach(() => {
  platform.OS = 'web';
  secure.clear();
  vi.stubGlobal('localStorage', storage());
  vi.stubGlobal('sessionStorage', storage());
});

afterEach(() => vi.unstubAllGlobals());

describe('FR-01: Ghi nhớ đăng nhập theo thiết bị', () => {
  it('giữ phiên cũ khi nâng cấp và ghim phiên của trang đang mở', async () => {
    localStorage.setItem('vinacon.session', 'phien-cu');
    const firstTab = await reload();
    expect(await firstTab.getStoredToken()).toBe('phien-cu');
    const secondTab = await reload();
    await secondTab.storeToken('phien-khac', true);
    expect(await firstTab.getStoredToken()).toBe('phien-cu');
    await firstTab.clearStoredToken('phien-cu');
    expect(await (await reload()).getStoredToken()).toBe('phien-khac');
  });

  it('chỉ giữ phiên Web chưa ghi nhớ trong thẻ trình duyệt', async () => {
    const app = await reload();
    await app.storeToken('phien-ghi-nho', true);
    await app.storeToken('phien-the', false);
    expect(await (await reload()).getStoredToken()).toBe('phien-the');
    vi.stubGlobal('sessionStorage', storage());
    expect(await (await reload()).getStoredToken()).toBeNull();
  });

  it.each(['android', 'ios'])('chỉ khôi phục phiên đã ghi nhớ trên %s', async (os) => {
    platform.OS = os;
    secure.set('vinacon.session', 'phien-cu');
    const app = await reload();
    expect(await app.getStoredToken()).toBe('phien-cu');
    expect(await app.isRememberedNativeSession('phien-cu')).toBe(true);
    await app.storeToken('phien-ghi-nho', true);
    const restored = await reload();
    expect(await restored.getStoredToken()).toBe('phien-ghi-nho');
    expect(await restored.isRememberedNativeSession('phien-ghi-nho')).toBe(true);
    await restored.storeToken('phien-tam', false);
    expect(await restored.getStoredToken()).toBe('phien-tam');
    expect(await restored.isRememberedNativeSession('phien-tam')).toBe(false);
    expect(await (await reload()).getStoredToken()).toBeNull();
  });

  it('giữ danh sách tên đăng nhập đã chọn ghi nhớ sau khi đăng xuất', async () => {
    const app = await reload();
    const first = { phone: '0900000002', fullName: 'Trần Văn Quang' };
    const second = { phone: '0900000003', fullName: 'Phạm Minh Đức' };
    await app.saveRememberedAccount(first, true);
    await app.saveRememberedAccount(second, true);
    await app.saveRememberedAccount(first, true);
    await app.storeToken('phien-hien-tai', true);
    await app.clearStoredToken('phien-hien-tai');
    const restored = await reload();
    expect(await restored.getStoredToken()).toBeNull();
    expect(await restored.readRememberedAccounts()).toEqual([first, second]);
    await restored.saveRememberedAccount(first, false);
    expect(await restored.readRememberedAccounts()).toEqual([second]);
  });
});
