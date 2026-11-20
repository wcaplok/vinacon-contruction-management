import { Platform } from 'react-native';
import { meSchema } from '@vinacon/shared';
import { z } from 'zod';
import { runCommand } from './client';

const loginResponseSchema = z.object({ token: z.string(), me: meSchema });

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
