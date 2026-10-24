import { useEffect, useState } from 'react';
import { router } from 'expo-router';
import { Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { ERROR_CODES, MESSAGES } from '@vinacon/shared';
import { ApiClientError, runCommand } from '../src/api/client';
import { hasPendingOutbox } from '../src/offline/queue';
import { useSession } from '../src/session';

// MH-C02: Tài khoản của tôi theo hợp đồng SCREENS.
export default function AccountScreen() {
  const { me, refreshMe, signOut } = useSession();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pending, setPending] = useState(false);
  const [confirmLogout, setConfirmLogout] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!me) return;
    void hasPendingOutbox(me.accountId).then(setPending);
  }, [me]);

  async function changePassword() {
    setBusy(true);
    setMessage(null);
    try {
      await runCommand('AUTH_CHANGE_PASSWORD', { currentPassword, newPassword, confirmPassword });
      await refreshMe();
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setMessage('Đã đổi mật khẩu.');
      router.replace('/');
    } catch (error) {
      setMessage(error instanceof ApiClientError ? error.message : 'Không thể đổi mật khẩu. Thử lại sau.');
    } finally {
      setBusy(false);
    }
  }

  async function logout() {
    setBusy(true);
    try {
      await signOut();
      router.replace('/login');
    } catch (error) {
      setMessage(error instanceof ApiClientError ? error.message : 'Không thể đăng xuất khi chưa kết nối máy chủ.');
    } finally {
      setBusy(false);
      setConfirmLogout(false);
    }
  }

  if (!me) return null;

  return (
    <ScrollView contentContainerStyle={styles.page}>
      <View style={styles.card}>
        <Text style={styles.title}>Tài khoản của tôi</Text>
        <Text style={styles.name}>{me.fullName}</Text>
        <Text>{me.phone}</Text>
        {me.mustChangePassword ? <Text style={styles.notice}>{ERROR_CODES.PASSWORD_CHANGE_REQUIRED}</Text> : null}
        <Text style={styles.section}>Đổi mật khẩu</Text>
        <TextInput value={currentPassword} onChangeText={setCurrentPassword} secureTextEntry placeholder="Mật khẩu hiện tại" style={styles.input} />
        <TextInput value={newPassword} onChangeText={setNewPassword} secureTextEntry placeholder={MESSAGES.WEAK_PASSWORD} style={styles.input} />
        <TextInput value={confirmPassword} onChangeText={setConfirmPassword} secureTextEntry placeholder="Nhập lại mật khẩu mới" style={styles.input} />
        {message ? <Text accessibilityRole="alert" style={styles.error}>{message}</Text> : null}
        <Pressable disabled={busy || !currentPassword || !newPassword || !confirmPassword} onPress={() => void changePassword()} style={[styles.primaryButton, (busy || !currentPassword || !newPassword || !confirmPassword) && styles.disabled]}>
          <Text style={styles.primaryText}>{busy ? 'Đang xử lý…' : 'Đổi mật khẩu'}</Text>
        </Pressable>
        <Pressable disabled={busy} onPress={() => pending ? setConfirmLogout(true) : void logout()} style={styles.secondaryButton}>
          <Text style={styles.secondaryText}>Đăng xuất</Text>
        </Pressable>
      </View>
      <Modal transparent visible={confirmLogout} animationType="fade" onRequestClose={() => setConfirmLogout(false)}>
        <View style={styles.overlay}>
          <View style={styles.dialog}>
            <Text style={styles.dialogTitle}>Đăng xuất</Text>
            <Text>{MESSAGES.LOGOUT_WITH_QUEUE}</Text>
            <View style={styles.actions}>
              <Pressable onPress={() => setConfirmLogout(false)} style={styles.secondaryButton}><Text style={styles.secondaryText}>Quay lại</Text></Pressable>
              <Pressable onPress={() => void logout()} style={styles.primaryButton}><Text style={styles.primaryText}>Đăng xuất</Text></Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { flexGrow: 1, alignItems: 'center', padding: 24, backgroundColor: '#F9FAFB' },
  card: { width: '100%', maxWidth: 640, padding: 24, borderRadius: 12, backgroundColor: '#FFFFFF', gap: 12 },
  title: { color: '#111827', fontSize: 24, fontWeight: '700' },
  name: { color: '#111827', fontSize: 18, fontWeight: '600' },
  notice: { padding: 12, color: '#92400E', backgroundColor: '#FEF3C7', borderRadius: 8 },
  section: { marginTop: 16, color: '#111827', fontSize: 16, fontWeight: '600' },
  input: { minHeight: 48, borderColor: '#D1D5DB', borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, color: '#111827' },
  error: { color: '#991B1B' },
  primaryButton: { minHeight: 48, borderRadius: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: '#1D4ED8', paddingHorizontal: 16 },
  primaryText: { color: '#FFFFFF', fontWeight: '700' },
  secondaryButton: { minHeight: 48, borderRadius: 8, alignItems: 'center', justifyContent: 'center', borderColor: '#D1D5DB', borderWidth: 1, paddingHorizontal: 16 },
  secondaryText: { color: '#111827', fontWeight: '600' },
  disabled: { opacity: 0.55 },
  overlay: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: 'rgba(17,24,39,0.45)' },
  dialog: { width: '100%', maxWidth: 480, padding: 24, borderRadius: 12, backgroundColor: '#FFFFFF', gap: 16 },
  dialogTitle: { fontSize: 18, fontWeight: '700', color: '#111827' },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8 },
});
