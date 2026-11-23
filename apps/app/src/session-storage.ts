import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { z } from 'zod';

const tokenKey = 'vinacon.session';
const nativeTokenKey = 'vinacon.session.active';
const accountsKey = 'vinacon.remembered-accounts';
const rememberedAccountsSchema = z.array(z.object({ phone: z.string().regex(/^\d+$/), fullName: z.string(), accountId: z.number().optional() }));
export type RememberedAccount = z.infer<typeof rememberedAccountsSchema>[number];
export type LoginAccount = RememberedAccount & { hasSavedSession: boolean };

let activeToken: string | null | undefined;
let restore: Promise<string | null> | undefined;
let legacyNativeToken: string | null = null;
let writes = Promise.resolve();

async function readToken(): Promise<string | null> {
  if (Platform.OS === 'web') {
    const tab = globalThis.sessionStorage;
    const pinned = tab?.getItem(tokenKey);
    // Chuỗi rỗng đánh dấu thẻ đã đăng xuất, kể cả khi thiết bị còn tài khoản khác.
    if (pinned != null) return pinned || null;
    const remembered = globalThis.localStorage?.getItem(tokenKey) ?? null;
    if (remembered) tab?.setItem(tokenKey, remembered);
    return remembered;
  }
  const stored = await SecureStore.getItemAsync(nativeTokenKey);
  if (stored) return stored;
  legacyNativeToken = await SecureStore.getItemAsync(tokenKey);
  return legacyNativeToken;
}

export async function getStoredToken(): Promise<string | null> {
  if (activeToken !== undefined) return activeToken;
  // Ghim phiên của thẻ đang mở để đăng nhập ở thẻ khác không đổi danh tính của yêu cầu đang gửi.
  restore ??= readToken().then((stored) => {
    if (activeToken === undefined) activeToken = stored;
    return activeToken;
  }).finally(() => { restore = undefined; });
  return restore;
}

export function isLegacyNativeSession(token: string): boolean {
  return token === legacyNativeToken;
}

export async function isRememberedSession(token: string): Promise<boolean> {
  if (await getStoredToken() !== token) return false;
  if (Platform.OS === 'web') return globalThis.localStorage?.getItem(tokenKey) === token;
  return isLegacyNativeSession(token) || await SecureStore.getItemAsync(nativeTokenKey) === token;
}

export async function isRememberedNativeSession(token: string): Promise<boolean> {
  return Platform.OS !== 'web' && await isRememberedSession(token);
}

function writeSession<T>(write: () => Promise<T>): Promise<T> {
  const next = writes.then(write);
  writes = next.then(() => undefined, () => undefined);
  return next;
}

export function storeToken(token: string, remember: boolean, account?: RememberedAccount): Promise<void> {
  return writeSession(async () => {
    if (account) await writeRememberedAccount(account, remember ? token : null);
    if (Platform.OS === 'web') {
      const persistent = globalThis.localStorage;
      globalThis.sessionStorage?.setItem(tokenKey, token);
      if (remember) persistent?.setItem(tokenKey, token);
      else persistent?.removeItem(tokenKey);
    } else {
      if (remember) await SecureStore.setItemAsync(nativeTokenKey, token);
      else await SecureStore.deleteItemAsync(nativeTokenKey);
      await SecureStore.deleteItemAsync(tokenKey);
      legacyNativeToken = null;
    }
    activeToken = token;
  });
}

export async function clearStoredToken(token: string, phone?: string): Promise<void> {
  if (activeToken === token) activeToken = null;
  await writeSession(async () => {
    const phones = phone ? [phone] : (await readRememberedAccounts()).map((account) => account.phone);
    for (const savedPhone of phones) {
      if (await getRememberedToken(savedPhone) === token) await writeRememberedToken(savedPhone, null);
    }
    await clearActiveTokenCopies(token);
  });
}

async function clearActiveTokenCopies(token: string): Promise<void> {
  if (activeToken === token) activeToken = null;
  if (Platform.OS === 'web') {
    const tab = globalThis.sessionStorage;
    if (tab?.getItem(tokenKey) === token) tab.setItem(tokenKey, '');
    const persistent = globalThis.localStorage;
    if (persistent?.getItem(tokenKey) === token) persistent.removeItem(tokenKey);
    return;
  }
  for (const key of [nativeTokenKey, tokenKey]) {
    if (await SecureStore.getItemAsync(key) === token) await SecureStore.deleteItemAsync(key);
  }
  if (legacyNativeToken === token) legacyNativeToken = null;
}

export async function readRememberedAccounts(): Promise<RememberedAccount[]> {
  const raw = Platform.OS === 'web'
    ? globalThis.localStorage?.getItem(accountsKey)
    : await SecureStore.getItemAsync(accountsKey);
  if (!raw) return [];
  try {
    const result = rememberedAccountsSchema.safeParse(JSON.parse(raw));
    return result.success ? result.data : [];
  } catch {
    return [];
  }
}

export async function readLoginAccounts(): Promise<LoginAccount[]> {
  const accounts = await readRememberedAccounts();
  return Promise.all(accounts.map(async (account) => ({
    ...account,
    hasSavedSession: Boolean(await getRememberedToken(account.phone)),
  })));
}

function accountTokenKey(phone: string): string {
  return `vinacon.session.account.${phone}`;
}

export async function getRememberedToken(phone: string): Promise<string | null> {
  const key = accountTokenKey(phone);
  return Platform.OS === 'web' ? globalThis.localStorage?.getItem(key) ?? null : SecureStore.getItemAsync(key);
}

async function writeRememberedToken(phone: string, token: string | null): Promise<void> {
  const key = accountTokenKey(phone);
  if (Platform.OS === 'web') {
    if (token) globalThis.localStorage?.setItem(key, token);
    else globalThis.localStorage?.removeItem(key);
  } else if (token) {
    await SecureStore.setItemAsync(key, token);
  } else {
    await SecureStore.deleteItemAsync(key);
  }
}

async function writeRememberedAccount(account: RememberedAccount, token: string | null): Promise<void> {
  const savedAccounts = await readRememberedAccounts();
  const recent = savedAccounts[0];
  if (token && recent?.phone === account.phone && recent.fullName === account.fullName && recent.accountId === account.accountId
    && await getRememberedToken(account.phone) === token) return;
  const accounts = savedAccounts.filter((saved) => saved.phone !== account.phone);
  if (token) accounts.unshift({ phone: account.phone, fullName: account.fullName, accountId: account.accountId });
  // Giới hạn danh sách gần đây để phù hợp dung lượng lưu của SecureStore trên thiết bị.
  const limit = 5;
  await writeRememberedToken(account.phone, token);
  for (const evicted of accounts.slice(limit)) await writeRememberedToken(evicted.phone, null);
  await saveAccountList(accounts.slice(0, limit));
}

async function saveAccountList(accounts: RememberedAccount[]): Promise<void> {
  const value = JSON.stringify(accounts);
  if (Platform.OS === 'web') globalThis.localStorage?.setItem(accountsKey, value);
  else await SecureStore.setItemAsync(accountsKey, value);
}

export function removeRememberedAccount(phone: string, expectedToken: string | null): Promise<boolean> {
  return writeSession(async () => {
    if (expectedToken) await clearActiveTokenCopies(expectedToken);
    const current = await getRememberedToken(phone);
    // Trong lúc kết thúc phiên, một thẻ khác có thể đã ghi nhớ một phiên mới của cùng tài khoản.
    if (current && current !== expectedToken) return false;
    if (current) await writeRememberedToken(phone, null);
    const accounts = await readRememberedAccounts();
    const accountId = accounts.find(account => account.phone === phone)?.accountId;
    if (accountId !== undefined) {
      const key = projectKey(accountId);
      if (Platform.OS === 'web') globalThis.localStorage?.removeItem(key);
      else await SecureStore.deleteItemAsync(key);
    }
    await saveAccountList(accounts.filter((account) => account.phone !== phone));
    return true;
  });
}

function projectKey(accountId: number) {
  return `vinacon.project.${accountId}`;
}

export async function readLastProject(accountId: number): Promise<number | null> {
  await writes;
  const key = projectKey(accountId);
  const raw = Platform.OS === 'web' ? globalThis.localStorage?.getItem(key) : await SecureStore.getItemAsync(key);
  return raw && Number.isSafeInteger(Number(raw)) ? Number(raw) : null;
}

export function saveLastProject(accountId: number, projectId: number): Promise<void> {
  return writeSession(async () => {
    const key = projectKey(accountId);
    if (Platform.OS === 'web') globalThis.localStorage?.setItem(key, String(projectId));
    else await SecureStore.setItemAsync(key, String(projectId));
  });
}

export function rememberActiveAccount(account: RememberedAccount, token: string): Promise<void> {
  return writeSession(async () => {
    if (await isRememberedSession(token)) await writeRememberedAccount(account, token);
  });
}

export function clearRememberedToken(phone: string, token: string): Promise<void> {
  return writeSession(async () => {
    if (await getRememberedToken(phone) === token) await writeRememberedToken(phone, null);
  });
}
