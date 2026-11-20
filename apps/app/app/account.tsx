import { useEffect, useState } from 'react';
import { router, Stack } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { COMMANDS, ERROR_CODES, MESSAGES } from '@vinacon/shared';
import { ApiClientError, runCommand } from '../src/api/client';
import { hasPendingOutbox } from '../src/offline/queue';
import { useSession } from '../src/session';
import { Button } from '../src/ui/Button';
import { ConfirmDialog } from '../src/ui/ConfirmDialog';
import { Field } from '../src/ui/Field';
import { color } from '../src/ui/theme';

// MH-C02: Tài khoản của tôi theo hợp đồng SCREENS.
export default function AccountScreen() {
  const { me, refreshMe, signOut } = useSession();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordFieldErrors, setPasswordFieldErrors] = useState<{ newPassword?: string; confirmPassword?: string }>({});
  const [pending, setPending] = useState(false);
  const [confirmLogout, setConfirmLogout] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!me) return;
    void hasPendingOutbox(me.accountId).then(setPending);
  }, [me?.accountId]);

  async function changePassword() {
    const validation = COMMANDS.AUTH_CHANGE_PASSWORD.input.safeParse({ currentPassword, newPassword, confirmPassword });
    if (!validation.success) {
      setMessage(null);
      setPasswordFieldErrors({
        newPassword: validation.error.issues.find((issue) => issue.path[0] === 'newPassword')?.message,
        confirmPassword: validation.error.issues.find((issue) => issue.path[0] === 'confirmPassword')?.message,
      });
      return;
    }
    setPasswordFieldErrors({});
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

  function closeAccount() {
    if (router.canGoBack()) router.back();
    else router.replace('/');
  }

  if (!me) return null;

  const changeDisabled = busy || !currentPassword || !newPassword || !confirmPassword;

  return (
    <>
      <Stack.Screen options={{ presentation: 'transparentModal', animation: 'fade', contentStyle: styles.transparentScreen }} />
      <View style={styles.overlay}>
        <Pressable accessibilityLabel="Đóng cửa sổ tài khoản" style={StyleSheet.absoluteFill} onPress={closeAccount} />
        <View style={styles.dialog} onStartShouldSetResponder={() => true}>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.dialogContent}>
            <View style={styles.headingRow}>
              <View style={styles.identity}>
                <Text style={styles.title}>Tài khoản của tôi</Text>
                <Text style={styles.name}>{me.fullName}</Text>
                <Text style={styles.identityDetail}>{me.phone}</Text>
                <Text style={styles.identityDetail}>{`Chức danh: ${me.jobTitle?.trim() || MESSAGES.EMPTY}`}</Text>
              </View>
              <Pressable accessibilityRole="button" accessibilityLabel="Đóng" onPress={closeAccount} hitSlop={8} style={styles.closeButton}>
                <Text style={styles.closeText}>×</Text>
              </Pressable>
            </View>

            {me.mustChangePassword ? <Text style={styles.notice}>{ERROR_CODES.PASSWORD_CHANGE_REQUIRED}</Text> : null}

            <Text style={styles.section}>Đổi mật khẩu</Text>
            <Field
              label={me.mustChangePassword ? 'Mật khẩu tạm' : 'Mật khẩu hiện tại'}
              required
              autoComplete="current-password"
              value={currentPassword}
              onChangeText={(value) => { setCurrentPassword(value); setMessage(null); }}
              secureTextEntry
            />
            <Field
              label="Mật khẩu mới"
              required
              autoComplete="new-password"
              value={newPassword}
              onChangeText={(value) => { setNewPassword(value); setPasswordFieldErrors({}); setMessage(null); }}
              secureTextEntry
              error={passwordFieldErrors.newPassword}
            />
            <Text style={styles.helper}>{MESSAGES.WEAK_PASSWORD}</Text>
            <Field
              label="Nhập lại mật khẩu mới"
              required
              autoComplete="new-password"
              value={confirmPassword}
              onChangeText={(value) => { setConfirmPassword(value); setPasswordFieldErrors({}); setMessage(null); }}
              secureTextEntry
              error={passwordFieldErrors.confirmPassword}
            />
            {message ? <Text accessibilityRole="alert" style={styles.error}>{message}</Text> : null}
            <Button
              label={busy ? 'Đang xử lý…' : 'Đổi mật khẩu'}
              kind={changeDisabled ? 'disabled' : 'primary'}
              disabled={changeDisabled}
              onPress={() => void changePassword()}
            />
            <View style={styles.divider} />
            <Button
              label="Đăng xuất"
              kind="secondary"
              disabled={busy}
              onPress={() => pending ? setConfirmLogout(true) : void logout()}
            />
          </ScrollView>
        </View>
      </View>
      <ConfirmDialog
        visible={confirmLogout}
        title="Đăng xuất"
        message={MESSAGES.LOGOUT_WITH_QUEUE}
        onCancel={() => setConfirmLogout(false)}
        onConfirm={() => void logout()}
      />
    </>
  );
}

const styles = StyleSheet.create({
  transparentScreen: { backgroundColor: 'transparent' },
  overlay: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 20, backgroundColor: color.overlay },
  dialog: { width: '100%', maxWidth: 480, maxHeight: '92%', borderWidth: 1, borderColor: color.border, borderRadius: 12, backgroundColor: color.bg, overflow: 'hidden' },
  dialogContent: { gap: 12, padding: 24 },
  headingRow: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 },
  identity: { flex: 1, gap: 4 },
  title: { color: color.text, fontSize: 24, lineHeight: 32, fontWeight: '700' },
  name: { marginTop: 4, color: color.text, fontSize: 18, lineHeight: 24, fontWeight: '600' },
  identityDetail: { color: color.textMuted, fontSize: 14, lineHeight: 20 },
  closeButton: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center', borderRadius: 16 },
  closeText: { color: color.textMuted, fontSize: 28, lineHeight: 30 },
  notice: { padding: 12, color: '#92400E', backgroundColor: '#FEF3C7', borderRadius: 8 },
  section: { marginTop: 8, color: color.text, fontSize: 16, lineHeight: 24, fontWeight: '600' },
  helper: { marginTop: -6, color: color.textMuted, fontSize: 13, lineHeight: 18 },
  error: { color: '#991B1B', fontSize: 14, lineHeight: 20 },
  divider: { height: 1, marginVertical: 4, backgroundColor: color.border },
});
