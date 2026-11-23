import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Image, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { forgetLoginAccount, signInWithPassword } from '../src/api/auth';
import { ApiClientError } from '../src/api/client';
import { useSession } from '../src/session';
import { readLoginAccounts, type LoginAccount, type RememberedAccount } from '../src/session-storage';
import { Button } from '../src/ui/Button';
import { ConfirmDialog } from '../src/ui/ConfirmDialog';
import { LoginForm } from '../src/ui/LoginForm';
import { color } from '../src/ui/theme';

type LoginStep = { kind: 'choose' } | { kind: 'password'; account?: RememberedAccount };

function AccountIdentity({ account, action }: { account: RememberedAccount; action?: string }) {
  const initial = account.fullName.trim().split(/\s+/).pop()?.charAt(0).toLocaleUpperCase('vi') || '•';
  return <>
    <View aria-hidden style={styles.avatar}><Text style={styles.initial}>{initial}</Text></View>
    <View style={styles.identity}>
      <Text style={styles.name}>{account.fullName}</Text>
      <Text style={styles.phone}>{account.phone}</Text>
      {action ? <Text style={styles.action}>{action}</Text> : null}
    </View>
  </>;
}

// MH-C01
export default function LoginScreen() {
  const { isReady, acceptSession, resumeAccount, sessionNotice, clearSessionNotice } = useSession();
  const isWeb = Platform.OS === 'web';
  const [accounts, setAccounts] = useState<LoginAccount[] | null>(null);
  const [step, setStep] = useState<LoginStep>({ kind: 'choose' });
  const [checkingPhone, setCheckingPhone] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [selectionError, setSelectionError] = useState<string | null>(null);
  const [forgetTarget, setForgetTarget] = useState<LoginAccount | null>(null);
  const [justForgot, setJustForgot] = useState(false);
  const selecting = useRef(false);
  const selectedAccount = step.kind === 'password' ? step.account : undefined;

  useEffect(() => {
    if (!isReady) return;
    let active = true;
    void readLoginAccounts().catch(() => []).then((saved) => {
      if (active) setAccounts(saved);
    });
    return () => { active = false; };
  }, [isReady]);

  function openStep(next: LoginStep) {
    clearSessionNotice();
    setSelectionError(null);
    setJustForgot(false);
    setStep(next);
  }

  // Cần xác thực khi khảo sát thực tế: Sau khi đăng xuất, có cho tiếp tục bằng tài khoản khác còn phiên trên thiết bị cá nhân?
  async function chooseAccount(account: LoginAccount) {
    if (selecting.current) return;
    selecting.current = true;
    setCheckingPhone(account.phone);
    setSelectionError(null);
    setJustForgot(false);
    clearSessionNotice();
    try {
      if (await resumeAccount(account.phone)) {
        router.replace('/');
      } else {
        setAccounts((saved) => saved?.map((item) => item.phone === account.phone ? { ...item, hasSavedSession: false } : item) ?? []);
        setStep({ kind: 'password', account });
      }
    } catch (error) {
      setSelectionError(error instanceof ApiClientError ? error.message : 'Chưa kiểm tra được phiên. Kiểm tra kết nối rồi chọn lại tài khoản.');
    } finally {
      selecting.current = false;
      setCheckingPhone(null);
    }
  }

  async function forgetAccount(account: LoginAccount) {
    if (selecting.current) return;
    selecting.current = true;
    setForgetTarget(null);
    setCheckingPhone(account.phone);
    setSelectionError(null);
    setJustForgot(false);
    clearSessionNotice();
    try {
      if (await forgetLoginAccount(account.phone)) {
        setAccounts((saved) => saved?.filter((item) => item.phone !== account.phone) ?? []);
        openStep({ kind: 'choose' });
        setJustForgot(true);
      } else {
        setAccounts(await readLoginAccounts());
        setSelectionError('Tài khoản vừa được đăng nhập lại. Hãy chọn lại bản lưu cần xóa.');
      }
    } catch (error) {
      setSelectionError(error instanceof ApiClientError ? error.message : account.hasSavedSession
        ? 'Chưa xóa được thông tin đăng nhập. Kiểm tra kết nối rồi thử lại.'
        : 'Chưa gỡ được tên khỏi thiết bị. Vui lòng thử lại.');
    } finally {
      selecting.current = false;
      setCheckingPhone(null);
    }
  }

  async function submit(phone: string, password: string, remember: boolean) {
    const result = await signInWithPassword(phone, password);
    await acceptSession(result.token, result.me, remember);
    router.replace('/');
  }

  return (
    <View style={styles.page}>
      <Image
        source={require('../assets/login-background.jpg')}
        style={styles.backgroundImage}
        resizeMode="cover"
        accessible={false}
        importantForAccessibility="no"
      />
      <View pointerEvents="none" style={styles.backgroundTint} />
      <ScrollView
        contentContainerStyle={[styles.pageContent, isWeb ? styles.webPage : styles.mobilePage]}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
      >
        <View style={[styles.card, isWeb ? styles.webCard : styles.mobileCard]}>
          <Image
            source={require('../assets/vinacon-logo.png')}
            style={styles.brandLogo}
            resizeMode="contain"
            accessible
            accessibilityLabel="Logo VINACON Việt Nam"
          />
          <Text style={[styles.subtitle, isWeb ? styles.webSubtitle : styles.mobileSubtitle]}>Quản lý thi công và chất lượng</Text>
          {accounts === null ? <ActivityIndicator accessibilityLabel="Đang tải tài khoản đã ghi nhớ" color={color.primary} /> :
            step.kind !== 'password' && accounts.length > 0 ? <View style={styles.section}>
              <Text accessibilityRole="header" style={styles.title}>Chọn tài khoản</Text>
              <View style={styles.list}>
                {accounts.map((account) => {
                  const action = account.hasSavedSession ? 'Tiếp tục' : 'Nhập mật khẩu';
                  return <View key={account.phone} style={styles.row}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`${account.fullName}, ${account.phone}. ${action}`}
                      disabled={checkingPhone !== null}
                      onPress={() => void chooseAccount(account)}
                      style={({ pressed }) => [styles.accountButton, pressed && styles.pressed]}
                    >
                      <AccountIdentity account={account} action={action} />
                    </Pressable>
                    {checkingPhone === account.phone ? <ActivityIndicator accessibilityLabel="Đang xử lý" style={styles.removeButton} color={color.primary} /> :
                      <Pressable accessibilityRole="button" accessibilityLabel={`Xóa ${account.fullName} trên thiết bị này`}
                        disabled={checkingPhone !== null} onPress={() => setForgetTarget(account)}
                        style={({ pressed }) => [styles.removeButton, pressed && styles.pressed]}>
                        <Text style={styles.removeLabel}>Xóa</Text>
                      </Pressable>}
                  </View>;
                })}
              </View>
              {selectionError || sessionNotice ? <Text accessibilityRole="alert" style={styles.error}>{selectionError ?? sessionNotice}</Text> : null}
              <Button kind="secondary" label="Dùng tài khoản khác" disabled={checkingPhone !== null} onPress={() => openStep({ kind: 'password' })} />
            </View> : <View style={styles.section}>
              {selectedAccount ? <>
                <Text accessibilityRole="header" style={styles.title}>Đăng nhập lại</Text>
                <View style={styles.selectedIdentity}><AccountIdentity account={selectedAccount} /></View>
              </> : null}
              <LoginForm
                key={selectedAccount?.phone ?? 'new'}
                accountAction={selectedAccount ? { kind: 'remembered', phone: selectedAccount.phone } : undefined}
                onSubmit={submit}
                sessionNotice={sessionNotice}
                onInputChange={() => { clearSessionNotice(); setJustForgot(false); }}
                onBusyChange={setSubmitting}
              />
              {accounts.length > 0 ? <Button kind="secondary" label="Quay lại danh sách" disabled={submitting} onPress={() => openStep({ kind: 'choose' })} /> : null}
            </View>}
          {justForgot ? <Text accessibilityLiveRegion="polite" style={styles.notice}>Đã xóa thông tin đăng nhập trên thiết bị này.</Text> : null}
        </View>
      </ScrollView>
      {forgetTarget ? <ConfirmDialog
        visible
        title="Xóa trên thiết bị này?"
        message={`${forgetTarget.fullName} · ${forgetTarget.phone}\nLần sau bạn cần nhập lại thông tin đăng nhập.`}
        cancelLabel="Hủy"
        confirmLabel="Xóa"
        onCancel={() => setForgetTarget(null)}
        onConfirm={() => void forgetAccount(forgetTarget)}
      /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, minHeight: '100%', backgroundColor: '#A1AEBB' },
  backgroundImage: { ...StyleSheet.absoluteFill, width: '100%', height: '100%' },
  backgroundTint: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(15, 32, 51, 0.32)' },
  pageContent: { flexGrow: 1, padding: 24 },
  webPage: { alignItems: 'center', justifyContent: 'center' },
  mobilePage: { alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
  card: { width: '100%', maxWidth: 416, gap: 16 },
  webCard: { padding: 28, gap: 12, borderWidth: 1, borderColor: '#D4D4D4', borderRadius: 12, backgroundColor: '#FFFFFF' },
  mobileCard: { padding: 20, borderRadius: 12, backgroundColor: '#FFFFFF' },
  brandLogo: { width: 228, height: 56, alignSelf: 'flex-start' },
  subtitle: { color: '#5C5C5C', fontFamily: 'Arial', fontWeight: '400' },
  webSubtitle: { fontSize: 14, lineHeight: 20 },
  mobileSubtitle: { fontSize: 16, lineHeight: 24 },
  section: { gap: 14, borderTopWidth: 1, borderTopColor: color.border, paddingTop: 18 },
  title: { color: color.text, fontSize: 20, lineHeight: 26, fontWeight: '700' },
  list: { gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: color.border, borderRadius: 8, overflow: 'hidden' },
  accountButton: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12 },
  removeButton: { minHeight: 48, minWidth: 52, alignItems: 'center', justifyContent: 'center' },
  removeLabel: { color: color.textMuted, fontSize: 14 },
  pressed: { backgroundColor: color.primaryLight, borderColor: color.primary },
  avatar: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: color.primaryLight },
  initial: { fontSize: 15, fontWeight: '700', color: color.primary },
  identity: { flex: 1, gap: 2 },
  name: { fontSize: 15, lineHeight: 21, fontWeight: '600', color: color.text },
  phone: { fontSize: 13, lineHeight: 18, color: color.textMuted },
  action: { fontSize: 13, lineHeight: 18, fontWeight: '600', color: color.primary },
  selectedIdentity: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  notice: { color: color.textMuted, fontSize: 14, lineHeight: 20 },
  error: { color: '#991B1B', backgroundColor: '#FEE2E2', padding: 12, borderRadius: 8, fontSize: 14, lineHeight: 20 },
});
