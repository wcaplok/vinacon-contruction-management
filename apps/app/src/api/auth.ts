import { Platform } from 'react-native';
import { meSchema } from '@vinacon/shared';
import { z } from 'zod';
import { clearRememberedToken, getRememberedToken, removeRememberedAccount } from '../session-storage';
import { ApiClientError, runCommand, runQuery } from './client';

const loginResponseSchema = z.object({ token: z.string(), me: meSchema });

export async function endSessionToken(token: string): Promise<void> {
  try {
    await runCommand('AUTH_LOGOUT', {}, token);
  } catch (error) {
    if (!(error instanceof ApiClientError) || error.status !== 401) throw error;
  }
}

export async function forgetLoginAccount(phone: string): Promise<boolean> {
  const token = await getRememberedToken(phone);
  // Cần xác thực khi khảo sát thực tế: Khi máy còn lưu phiên, có cần cho quên ngay cả khi mất mạng?
  if (token) await endSessionToken(token);
  return removeRememberedAccount(phone, token);
}

export async function signInWithPassword(phone: string, password: string) {
  const channel = Platform.OS === 'web' ? 'WEB' : 'MOBILE';
  const devicePlatform = Platform.OS === 'android' ? 'ANDROID' : Platform.OS === 'ios' ? 'IOS' : undefined;
  return loginResponseSchema.parse(await runCommand('AUTH_LOGIN', {
    phone,
    password,
    channel,
    ...(devicePlatform ? { devicePlatform } : {}),
  }));
}

export async function restoreRememberedAccount(phone: string) {
  const token = await getRememberedToken(phone);
  if (!token) return null;
  try {
    const me = meSchema.parse(await runQuery('ME', {}, undefined, token));
    if (me.phone === phone) {
      // Một thẻ khác có thể đã đăng xuất hoặc thay phiên trong lúc chờ máy chủ.
      return await getRememberedToken(phone) === token ? { token, me } : null;
    }
  } catch (error) {
    if (!(error instanceof ApiClientError) || error.status !== 401) throw error;
  }
  await clearRememberedToken(phone, token);
  return null;
}
