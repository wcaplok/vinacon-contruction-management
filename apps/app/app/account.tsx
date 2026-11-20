import { useEffect, useState } from 'react';
import { router, Stack } from 'expo-router';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { COMMANDS, ERROR_CODES, MESSAGES, SESSION_END_REASON_LABEL } from '@vinacon/shared';
import { ApiClientError, runCommand } from '../src/api/client';
import { hasPendingOutbox } from '../src/offline/queue';
import { useSession } from '../src/session';
import { readRememberedAccounts, type RememberedAccount } from '../src/session-storage';
import { Button } from '../src/ui/Button';
import { ConfirmDialog } from '../src/ui/ConfirmDialog';
import { Field } from '../src/ui/Field';
import { LoginForm } from '../src/ui/LoginForm';
import { color } from '../src/ui/theme';

// MH-C02: Tài khoản của tôi theo hợp đồng SCREENS.
const accountActionLabels = { logout: SESSION_END_REASON_LABEL.LOGOUT, add: 'Thêm tài khoản', switch: 'Chuyển tài khoản' };
type AccountAction = { kind: 'logout' | 'add' } | { kind: 'switch'; account: RememberedAccount };
type Panel = 'summary' | 'add' | 'reauthenticate' | 'password';

export default function AccountScreen() {
  const { me, refreshMe, signOut, signInToAccount, resumeAccount } = useSession();
  const [selectedPanel, setPanel] = useState<Panel>('summary');
  const panel = me?.mustChangePassword ? 'password' : selectedPanel;
  const [accounts, setAccounts] = useState<RememberedAccount[]>([]);
  const [accountToReauthenticate, setAccountToReauthenticate] = useState<RememberedAccount | null>(null);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordFieldErrors, setPasswordFieldErrors] = useState<{ newPassword?: string; confirmPassword?: string }>({});
  const [confirmExit, setConfirmExit] = useState<AccountAction | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (panel !== 'summary') return;
    let active = true;
    void readRememberedAccounts().then((saved) => {
      if (active) setAccounts(saved);
    }).catch(() => {
      if (active) setMessage('Không thể tải danh sách tài khoản đã ghi nhớ.');
    });
    return () => { active = false; };
  }, [me?.accountId, panel]);

  async function changePassword() {
    if (busy || !me) return;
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
    setSuccess(null);
    try {
      await runCommand('AUTH_CHANGE_PASSWORD', { currentPassword, newPassword, confirmPassword });
      await refreshMe();
      openPanel('summary');
      setSuccess('Đã đổi mật khẩu.');
      if (me.mustChangePassword) router.replace('/');
    } catch (error) {
      setMessage(error instanceof ApiClientError ? error.message : 'Không thể đổi mật khẩu. Thử lại sau.');
    } finally {
      setBusy(false);
    }
  }

  function openPanel(next: Panel) {
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
    setPasswordFieldErrors({});
    setMessage(null);
    setSuccess(null);
    setPanel(next);
  }

  async function startAccountAction(action: AccountAction, confirmed = false) {
    if (!me || busy) return;
    setBusy(true);
    setMessage(null);
    setSuccess(null);
    setConfirmExit(null);
    try {
      if (Platform.OS !== 'web' && !confirmed && await hasPendingOutbox(me.accountId)) {
        setConfirmExit(action);
        return;
      }
      if (action.kind === 'add') {
        openPanel('add');
        return;
      }
      if (action.kind === 'switch') {
        if (await resumeAccount(action.account.phone)) {
          openHome();
        } else {
          setAccountToReauthenticate(action.account);
          openPanel('reauthenticate');
        }
        return;
      }
      await signOut();
      router.replace('/login');
    } catch (error) {
      const label = accountActionLabels[action.kind].toLowerCase();
      setMessage(error instanceof ApiClientError ? error.message : `Không thể ${label}. Vui lòng kiểm tra kết nối rồi thử lại.`);
    } finally {
      setBusy(false);
    }
  }

  function openHome() {
    if (router.canDismiss()) router.dismissAll();
    router.replace('/');
  }

  async function submitAccount(phone: string, password: string) {
    await signInToAccount(phone, password);
    openHome();
  }

  function closeAccount() {
    if (busy) return;
    if (router.canGoBack()) router.back();
    else router.replace('/');
  }

  if (!me) return null;

  const changeDisabled = busy || !currentPassword || !newPassword || !confirmPassword;
  const passwordTitle = COMMANDS.AUTH_CHANGE_PASSWORD.title;
  const otherAccounts = accounts.filter((account) => account.phone !== me.phone);
  const title = {
    summary: 'Tài khoản của tôi',
    add: accountActionLabels.add,
    reauthenticate: 'Đăng nhập lại',
    password: passwordTitle,
  }[panel];

  return (
    <>
      <Stack.Screen options={{ presentation: 'transparentModal', animation: 'fade', contentStyle: styles.transparentScreen }} />
      <View style={styles.overlay}>
        <Pressable accessibilityLabel="Đóng cửa sổ tài khoản" style={StyleSheet.absoluteFill} onPress={closeAccount} />
        <View style={styles.dialog} onStartShouldSetResponder={() => true}>
          <ScrollView keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets contentContainerStyle={styles.dialogContent}>
            <View style={styles.headingRow}>
              <View style={styles.identity}>
                <Text accessibilityRole="header" style={styles.title}>{title}</Text>
                {panel === 'summary' ? <>
                  <Text style={styles.name}>{me.fullName}</Text>
                  <Text style={styles.identityDetail}>{me.phone}</Text>
                  <Text style={styles.identityDetail}>{`Chức danh: ${me.jobTitle?.trim() || MESSAGES.EMPTY}`}</Text>
                </> : null}
              </View>
              <Pressable accessibilityRole="button" accessibilityLabel="Đóng" onPress={closeAccount} hitSlop={8} style={styles.closeButton}>
                <Text style={styles.closeText}>×</Text>
              </Pressable>
            </View>

            {me.mustChangePassword ? <Text style={styles.notice}>{ERROR_CODES.PASSWORD_CHANGE_REQUIRED}</Text> : null}
            {panel === 'summary' ? <>
              {success ? <Text accessibilityLiveRegion="polite" style={styles.identityDetail}>{success}</Text> : null}
              {message ? <Text accessibilityRole="alert" style={styles.error}>{message}</Text> : null}
              <View style={styles.accounts}>
                <Text accessibilityRole="header" style={styles.accountName}>Tài khoản đã ghi nhớ</Text>
                {otherAccounts.length ? otherAccounts.map((account) => (
                  <Pressable
                    key={account.phone}
                    accessibilityRole="button"
                    accessibilityLabel={`Chuyển sang ${account.fullName}, ${account.phone}`}
                    disabled={busy}
                    style={({ pressed }) => [styles.savedAccount, pressed && styles.savedAccountPressed]}
                    onPress={() => void startAccountAction({ kind: 'switch', account })}
                  >
                    <View style={styles.identity}>
                      <Text style={styles.accountName}>{account.fullName}</Text>
                      <Text style={styles.identityDetail}>{account.phone}</Text>
                    </View>
                    <Text aria-hidden style={styles.chevron}>›</Text>
                  </Pressable>
                )) : <Text style={styles.identityDetail}>Chưa có tài khoản khác.</Text>}
              </View>
              <Button label={accountActionLabels.add} kind="secondary" disabled={busy} onPress={() => void startAccountAction({ kind: 'add' })} />
              <Button label={passwordTitle} kind="secondary" disabled={busy} onPress={() => openPanel('password')} />
              <View style={styles.divider} />
              <Button label={accountActionLabels.logout} kind="secondary" disabled={busy} onPress={() => void startAccountAction({ kind: 'logout' })} />
            </> : null}

            {panel === 'add' ? (
              <LoginForm
                accountAction={{ kind: 'add', existingPhones: [me.phone, ...otherAccounts.map((account) => account.phone)] }}
                onBusyChange={setBusy}
                onSubmit={submitAccount}
              />
            ) : null}
            {panel === 'reauthenticate' && accountToReauthenticate ? <>
              <Text style={styles.identityDetail}>{`${accountToReauthenticate.fullName} cần xác thực lại để chuyển tài khoản.`}</Text>
              <LoginForm
                accountAction={{ kind: 'reauthenticate', phone: accountToReauthenticate.phone }}
                onBusyChange={setBusy}
                onSubmit={submitAccount}
              />
            </> : null}

            {panel === 'password' ? <>
              <Field
                label={me.mustChangePassword ? 'Mật khẩu tạm' : 'Mật khẩu hiện tại'}
                required
                autoComplete="current-password"
                value={currentPassword}
                onChangeText={(value) => { setCurrentPassword(value); setMessage(null); }}
                editable={!busy}
                secureTextEntry
              />
              <Field
                label="Mật khẩu mới"
                required
                autoComplete="new-password"
                value={newPassword}
                onChangeText={(value) => { setNewPassword(value); setPasswordFieldErrors({}); setMessage(null); }}
                editable={!busy}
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
                editable={!busy}
                secureTextEntry
                error={passwordFieldErrors.confirmPassword}
              />
              {message ? <Text accessibilityRole="alert" style={styles.error}>{message}</Text> : null}
              <Button
                label={busy ? 'Đang xử lý…' : 'Lưu mật khẩu'}
                kind={changeDisabled ? 'disabled' : 'primary'}
                disabled={changeDisabled}
                onPress={() => void changePassword()}
              />
            </> : null}
            {panel !== 'summary' && !me.mustChangePassword ? (
              <Button label="Quay lại" kind="secondary" disabled={busy} onPress={() => openPanel('summary')} />
            ) : null}
          </ScrollView>
        </View>
      </View>
      <ConfirmDialog
        visible={confirmExit !== null}
        title={accountActionLabels[confirmExit?.kind ?? 'logout']}
        message={confirmExit?.kind !== 'logout'
          ? 'Còn dữ liệu chưa gửi. Dữ liệu vẫn được giữ trên thiết bị và sẽ tiếp tục gửi khi bạn đăng nhập lại tài khoản này.'
          : MESSAGES.LOGOUT_WITH_QUEUE}
        onCancel={() => setConfirmExit(null)}
        onConfirm={() => { if (confirmExit) void startAccountAction(confirmExit, true); }}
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
  accounts: { gap: 8, borderTopWidth: 1, borderColor: color.border, paddingTop: 12 },
  accountName: { color: color.text, fontSize: 15, lineHeight: 21, fontWeight: '600' },
  savedAccount: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 48, paddingHorizontal: 12, paddingVertical: 8, borderWidth: 1, borderColor: color.border, borderRadius: 8 },
  savedAccountPressed: { backgroundColor: color.primaryLight },
  chevron: { color: color.primary, fontSize: 25, lineHeight: 28 },
  helper: { marginTop: -6, color: color.textMuted, fontSize: 13, lineHeight: 18 },
  error: { color: '#991B1B', fontSize: 14, lineHeight: 20 },
  divider: { height: 1, marginVertical: 4, backgroundColor: color.border },
});
