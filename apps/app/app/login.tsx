import { useState } from 'react';
import { router } from 'expo-router';
import { z } from 'zod';
import { Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { meSchema } from '@vinacon/shared';
import { ApiClientError, runCommand } from '../src/api/client';
import { useSession } from '../src/session';

// MH-C01: Đăng nhập theo hợp đồng SCREENS.
const loginResponseSchema = z.object({ token: z.string(), me: meSchema });

export default function LoginScreen() {
  const { acceptSession } = useSession();
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    setBusy(true);
    setMessage(null);
    try {
      const channel = Platform.OS === 'web' ? 'WEB' : 'MOBILE';
      const devicePlatform = Platform.OS === 'android' ? 'ANDROID' : Platform.OS === 'ios' ? 'IOS' : undefined;
      const result = loginResponseSchema.parse(await runCommand('AUTH_LOGIN', {
        phone,
        password,
        channel,
        ...(devicePlatform ? { devicePlatform } : {}),
      }));
      await acceptSession(result.token, result.me);
      router.replace('/');
    } catch (error) {
      setMessage(error instanceof ApiClientError ? error.message : 'Không thể đăng nhập. Kiểm tra kết nối rồi thử lại.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={styles.page}>
      <View style={styles.card}>
        <Text style={styles.brand}>VINACON</Text>
        <Text style={styles.title}>Đăng nhập</Text>
        <Text style={styles.label}>Số điện thoại</Text>
        <TextInput
          value={phone}
          onChangeText={setPhone}
          keyboardType="phone-pad"
          autoComplete="tel"
          placeholder="Nhập số điện thoại"
          style={styles.input}
        />
        <Text style={styles.label}>Mật khẩu</Text>
        <TextInput
          value={password}
          onChangeText={setPassword}
          secureTextEntry
          autoComplete="current-password"
          placeholder="Nhập mật khẩu"
          onSubmitEditing={() => void submit()}
          style={styles.input}
        />
        {message ? <Text accessibilityRole="alert" style={styles.error}>{message}</Text> : null}
        <Pressable disabled={busy || !phone || !password} onPress={() => void submit()} style={[styles.button, (busy || !phone || !password) && styles.disabled]}>
          <Text style={styles.buttonText}>{busy ? 'Đang đăng nhập…' : 'Đăng nhập'}</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, minHeight: '100%', alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: '#F9FAFB' },
  card: { width: '100%', maxWidth: 420, padding: 24, borderRadius: 12, backgroundColor: '#FFFFFF', gap: 12 },
  brand: { color: '#1D4ED8', fontSize: 14, fontWeight: '700', letterSpacing: 1 },
  title: { color: '#111827', fontSize: 24, fontWeight: '700', marginBottom: 8 },
  label: { color: '#111827', fontSize: 14, fontWeight: '600' },
  input: { minHeight: 48, borderColor: '#D1D5DB', borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, color: '#111827' },
  error: { color: '#991B1B', fontSize: 14 },
  button: { minHeight: 48, borderRadius: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: '#1D4ED8' },
  disabled: { opacity: 0.55 },
  buttonText: { color: '#FFFFFF', fontWeight: '700' },
});
