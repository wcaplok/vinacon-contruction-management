import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { z } from 'zod';

const tokenKey = 'vinacon.session';
const nativeTokenKey = 'vinacon.session.active';
const accountsKey = 'vinacon.remembered-accounts';
const rememberedAccountsSchema = z.array(z.object({ phone: z.string(), fullName: z.string() }));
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

export async function isRememberedNativeSession(token: string): Promise<boolean> {
  if (Platform.OS === 'web' || await getStoredToken() !== token) return false;
  return isLegacyNativeSession(token) || await SecureStore.getItemAsync(nativeTokenKey) === token;
}

function writeSession(write: () => Promise<void>): Promise<void> {
  const next = writes.then(write);
  writes = next.catch(() => undefined);
  return next;
}

export function storeToken(token: string, remember: boolean): Promise<void> {
  return writeSession(async () => {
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

export async function clearStoredToken(token: string): Promise<void> {
  if (activeToken === token) activeToken = null;
  await writeSession(async () => {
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

export async function saveRememberedAccount(account: RememberedAccount, remember: boolean): Promise<void> {
  const accounts = (await readRememberedAccounts()).filter((saved) => saved.phone !== account.phone);
  if (remember) accounts.unshift({ phone: account.phone, fullName: account.fullName });
  // Giới hạn danh sách gần đây để phù hợp dung lượng lưu của SecureStore trên thiết bị.
  const value = JSON.stringify(accounts.slice(0, 5));
  if (Platform.OS === 'web') globalThis.localStorage?.setItem(accountsKey, value);
  else await SecureStore.setItemAsync(accountsKey, value);
}
