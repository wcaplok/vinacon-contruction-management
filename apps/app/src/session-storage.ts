import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { z } from 'zod';

const tokenKey = 'vinacon.session';
const nativeTokenKey = 'vinacon.session.active';
const accountsKey = 'vinacon.remembered-accounts';
const rememberedAccountsSchema = z.array(z.object({ phone: z.string().regex(/^\d+$/), fullName: z.string() }));
export type RememberedAccount = z.infer<typeof rememberedAccountsSchema>[number];

let activeToken: string | null | undefined;
let restore: Promise<string | null> | undefined;
let legacyNativeToken: string | null = null;
let writes = Promise.resolve();

async function readToken(): Promise<string | null> {
  if (Platform.OS === 'web') {
    return globalThis.sessionStorage?.getItem(tokenKey) ?? globalThis.localStorage?.getItem(tokenKey) ?? null;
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

function writeSession(write: () => Promise<void>): Promise<void> {
  const next = writes.then(write);
  writes = next.catch(() => undefined);
  return next;
}

export function storeToken(token: string, remember: boolean, account?: RememberedAccount): Promise<void> {
  return writeSession(async () => {
    if (account) await writeRememberedAccount(account, remember ? token : null);
    if (Platform.OS === 'web') {
      const persistent = globalThis.localStorage;
      const temporary = globalThis.sessionStorage;
      const target = remember ? persistent : temporary;
      const other = remember ? temporary : persistent;
      target?.setItem(tokenKey, token);
      other?.removeItem(tokenKey);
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
    if (Platform.OS === 'web') {
      for (const storage of [globalThis.localStorage, globalThis.sessionStorage]) {
        if (storage?.getItem(tokenKey) === token) storage.removeItem(tokenKey);
      }
      return;
    }
    for (const key of [nativeTokenKey, tokenKey]) {
      if (await SecureStore.getItemAsync(key) === token) await SecureStore.deleteItemAsync(key);
    }
    if (legacyNativeToken === token) legacyNativeToken = null;
  });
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
  const accounts = (await readRememberedAccounts()).filter((saved) => saved.phone !== account.phone);
  if (token) accounts.unshift({ phone: account.phone, fullName: account.fullName });
  // Giới hạn danh sách gần đây để phù hợp dung lượng lưu của SecureStore trên thiết bị.
  const limit = 5;
  await writeRememberedToken(account.phone, token);
  for (const evicted of accounts.slice(limit)) await writeRememberedToken(evicted.phone, null);
  const value = JSON.stringify(accounts.slice(0, limit));
  if (Platform.OS === 'web') globalThis.localStorage?.setItem(accountsKey, value);
  else await SecureStore.setItemAsync(accountsKey, value);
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
