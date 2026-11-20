import { router } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MESSAGES, SESSION_END_REASON_LABEL } from '@vinacon/shared';
import { ApiClientError } from '../api/client';
import { useSession } from '../session';
import { Button } from './Button';
import { color } from './theme';

/**
 * Câu hướng dẫn cố định của màn hình chưa được phân công (issue 54).
 */
const CONTACT_HINT = 'Vui lòng liên hệ Quản trị viên hoặc Quản lý dự án để được phân công vào dự án.';

/**
 * Màn hình chặn khi tài khoản không có dự án nào dùng được (issue 54).
 * Dùng chung cho Web và Mobile: có safe-area để chữ không chạm thanh trạng thái,
 * luôn có nút Đăng xuất để không bị kẹt trong phiên không làm gì được.
 */
export function NoProjectScreen() {
  const { signOut } = useSession();
  const insets = useSafeAreaInsets();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function logout() {
    setBusy(true);
    setMessage(null);
    try {
      await signOut();
      router.replace('/login');
    } catch (error) {
      setMessage(error instanceof ApiClientError ? error.message : 'Không thể đăng xuất khi chưa kết nối máy chủ.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={[styles.page, { paddingTop: insets.top + 24, paddingBottom: insets.bottom + 24 }]}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text accessibilityRole="header" style={styles.title}>{MESSAGES.NO_PROJECT}</Text>
        <Text style={styles.hint}>{CONTACT_HINT}</Text>
        {message ? <Text accessibilityRole="alert" style={styles.error}>{message}</Text> : null}
        <Button label="Tài khoản của tôi" kind="secondary" disabled={busy} onPress={() => router.push('/account')} style={styles.action} />
        <Button
          label={SESSION_END_REASON_LABEL.LOGOUT}
          kind="secondary"
          disabled={busy}
          onPress={() => void logout()}
          style={styles.action}
        />
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: color.bg },
  content: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', gap: 16, paddingHorizontal: 24 },
  title: { color: color.text, fontSize: 18, lineHeight: 26, fontWeight: '600', textAlign: 'center' },
  hint: { color: color.textMuted, fontSize: 16, lineHeight: 24, textAlign: 'center' },
  error: { color: '#991B1B', fontSize: 16, lineHeight: 24, textAlign: 'center' },
  action: { minWidth: 160 },
});
