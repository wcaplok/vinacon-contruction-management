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

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('FR-01: Ghi nhớ đăng nhập theo thiết bị', () => {
  it.each(['web', 'android', 'ios'])('TP-09: nhớ đúng dự án theo tài khoản và xóa cùng bản lưu trên %s', async (os) => {
    platform.OS = os;
    const app = await reload();
    const manager = { phone: '0900000002', fullName: 'Trần Văn Quang', accountId: 2 };
    await app.storeToken('phien-quang', true, manager);
    await Promise.all([app.saveLastProject(2, 3), app.saveLastProject(2, 4), app.saveLastProject(5, 7)]);
    const reopened = await reload();
    expect(await reopened.readLastProject(2)).toBe(4);
    expect(await reopened.readLastProject(5)).toBe(7);
    await reopened.removeRememberedAccount(manager.phone, 'phien-quang');
    expect(await reopened.readLastProject(2)).toBeNull();
    expect(await reopened.readLastProject(5)).toBe(7);
  });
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

  it('tải lại thẻ giữ đúng người, đăng xuất ở thẻ đó không tự chuyển sang người dùng của thẻ khác', async () => {
    localStorage.setItem('vinacon.session', 'phien-quang');
    const managerTab = sessionStorage;
    expect(await (await reload()).getStoredToken()).toBe('phien-quang');

    vi.stubGlobal('sessionStorage', storage());
    await (await reload()).storeToken('phien-duc', true);
    vi.stubGlobal('sessionStorage', managerTab);
    const reopened = await reload();
    expect(await reopened.getStoredToken()).toBe('phien-quang');
    await reopened.clearStoredToken('phien-quang');
    expect(await (await reload()).getStoredToken()).toBeNull();

    vi.stubGlobal('sessionStorage', storage());
    expect(await (await reload()).getStoredToken()).toBe('phien-duc');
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
    await app.storeToken('phien-quang', true, first);
    await app.storeToken('phien-duc', true, second);
    await app.storeToken('phien-hien-tai', true, first);
    await app.clearStoredToken('phien-hien-tai');
    const restored = await reload();
    expect(await restored.getStoredToken()).toBeNull();
    expect(await restored.readRememberedAccounts()).toEqual([first, second]);
    await restored.storeToken('phien-quang-moi', false, first);
    expect(await restored.readRememberedAccounts()).toEqual([second]);
  });

  it.each(['web', 'android', 'ios'])('phân biệt tài khoản chỉ lưu tên với tài khoản có phiên trên %s', async (os) => {
    platform.OS = os;
    const app = await reload();
    const manager = { phone: '0900000002', fullName: 'Trần Văn Quang' };
    const coordinator = { phone: '0900000003', fullName: 'Phạm Minh Đức' };
    await app.storeToken('phien-quang', true, manager);
    await app.storeToken('phien-duc', true, coordinator);
    await app.clearStoredToken('phien-duc', coordinator.phone);
    expect(await (await reload()).readLoginAccounts()).toEqual([
      { ...coordinator, hasSavedSession: false }, { ...manager, hasSavedSession: true },
    ]);
  });

  it.each(['web', 'android', 'ios'])('khôi phục tài khoản đã đồng bộ trên %s mà không ghi lại danh sách và mã phiên', async (os) => {
    platform.OS = os;
    const app = await reload();
    const manager = { phone: '0900000002', fullName: 'Trần Văn Quang' };
    await app.storeToken('phien-quang', true, manager);
    const restored = await reload();
    const write = os === 'web' ? vi.spyOn(localStorage, 'setItem') : vi.spyOn(secure, 'set');
    await restored.rememberActiveAccount(manager, 'phien-quang');
    expect(write).not.toHaveBeenCalled();
    await restored.rememberActiveAccount({ ...manager, fullName: 'Trần Quang' }, 'phien-quang');
    expect((await restored.readRememberedAccounts())[0]?.fullName).toBe('Trần Quang');
  });

  it.each(['web', 'android', 'ios'])('giữ phiên từng tài khoản đã ghi nhớ trên %s', async (os) => {
    platform.OS = os;
    const app = await reload();
    const first = { phone: '0900000002', fullName: 'Trần Văn Quang' };
    const second = { phone: '0900000003', fullName: 'Phạm Minh Đức' };
    await app.storeToken('phien-quang', true, first);
    await app.storeToken('phien-duc', true, second);

    const restored = await reload();
    expect(await restored.getStoredToken()).toBe('phien-duc');
    expect(await restored.getRememberedToken(first.phone)).toBe('phien-quang');
    await restored.clearStoredToken('phien-quang', first.phone);
    expect(await restored.getRememberedToken(first.phone)).toBeNull();
    expect(await restored.getStoredToken()).toBe('phien-duc');
    expect(await restored.readRememberedAccounts()).toEqual([second, first]);
    await restored.clearStoredToken('phien-duc', second.phone);
    expect(await (await reload()).getStoredToken()).toBeNull();
    expect(await restored.getRememberedToken(second.phone)).toBeNull();
  });

  it.each(['web', 'android', 'ios'])('quên đúng tên và phiên đã chọn, kể cả sau khi mở lại trên %s', async (os) => {
    platform.OS = os;
    const app = await reload();
    const manager = { phone: '0900000002', fullName: 'Trần Văn Quang' };
    const coordinator = { phone: '0900000003', fullName: 'Phạm Minh Đức' };
    await app.storeToken('phien-quang', true, manager);
    await app.storeToken('phien-duc', true, coordinator);
    expect(await app.removeRememberedAccount(manager.phone, 'phien-quang')).toBe(true);
    const reopened = await reload();
    expect(await reopened.getRememberedToken(manager.phone)).toBeNull();
    expect(await reopened.getStoredToken()).toBe('phien-duc');
    expect(await reopened.readRememberedAccounts()).toEqual([coordinator]);
    expect(await reopened.removeRememberedAccount(coordinator.phone, 'phien-duc')).toBe(true);
    expect(await reopened.getStoredToken()).toBeNull();
    const empty = await reload();
    expect(await empty.getStoredToken()).toBeNull();
    expect(await empty.readLoginAccounts()).toEqual([]);
    expect(await empty.getRememberedToken(coordinator.phone)).toBeNull();
  });

  it('quên được tên đã đăng xuất, giữ phiên mới nếu một thẻ vừa đăng nhập lại', async () => {
    const account = { phone: '0900000003', fullName: 'Phạm Minh Đức' };
    const app = await reload();
    await app.storeToken('phien-cu', true, account);
    await app.clearStoredToken('phien-cu', account.phone);
    await app.storeToken('phien-moi', true, account);
    expect(await app.removeRememberedAccount(account.phone, 'phien-cu')).toBe(false);
    expect(await app.removeRememberedAccount(account.phone, null)).toBe(false);
    expect(await app.getRememberedToken(account.phone)).toBe('phien-moi');
    await app.clearStoredToken('phien-moi', account.phone);
    expect(await app.removeRememberedAccount(account.phone, null)).toBe(true);
    expect(await (await reload()).readLoginAccounts()).toEqual([]);
  });
});
