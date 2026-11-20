import { useEffect, useState } from 'react';
import { router } from 'expo-router';
import { z } from 'zod';
import { Image, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { meSchema } from '@vinacon/shared';
import { ApiClientError, runCommand } from '../src/api/client';
import { useSession } from '../src/session';
import { readRememberedAccounts, type RememberedAccount } from '../src/session-storage';

// MH-C01: Đăng nhập theo hợp đồng SCREENS.
const loginResponseSchema = z.object({ token: z.string(), me: meSchema });

export default function LoginScreen() {
  const { acceptSession, sessionNotice, clearSessionNotice } = useSession();
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(false);
  const [rememberedAccounts, setRememberedAccounts] = useState<RememberedAccount[]>([]);
  const [showPassword, setShowPassword] = useState(false);
  const [focusedField, setFocusedField] = useState<'phone' | 'password' | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const isWeb = Platform.OS === 'web';

  useEffect(() => {
    let active = true;
    void readRememberedAccounts().then((accounts) => {
      if (active) setRememberedAccounts(accounts);
    }).catch(() => undefined);
    return () => { active = false; };
  }, []);

  function chooseAccount(account: RememberedAccount) {
    setPhone(account.phone);
    setPassword('');
    setShowPassword(false);
    setRemember(true);
    setMessage(null);
    clearSessionNotice();
  }

  async function submit() {
    if (busy) return;
    if (!phone.trim() || !password) {
      setMessage('Vui lòng nhập tên đăng nhập và mật khẩu.');
      return;
    }

    setBusy(true);
    setMessage(null);
    clearSessionNotice();
    try {
      const channel = isWeb ? 'WEB' : 'MOBILE';
      const devicePlatform = Platform.OS === 'android' ? 'ANDROID' : Platform.OS === 'ios' ? 'IOS' : undefined;
      const result = loginResponseSchema.parse(await runCommand('AUTH_LOGIN', {
        phone: phone.trim(),
        password,
        channel,
        ...(devicePlatform ? { devicePlatform } : {}),
      }));
      await acceptSession(result.token, result.me, remember);
      router.replace('/');
    } catch (error) {
      setMessage(error instanceof ApiClientError ? error.message : 'Không thể đăng nhập. Kiểm tra kết nối rồi thử lại.');
    } finally {
      setBusy(false);
    }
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
          {rememberedAccounts.length > 0 ? (
            <View style={styles.fieldGroup}>
              <Text style={styles.label}>Tài khoản đã ghi nhớ</Text>
              {rememberedAccounts.map((account) => (
                <Pressable
                  key={account.phone}
                  accessibilityRole="button"
                  accessibilityLabel={`Chọn ${account.fullName}, ${account.phone}`}
                  accessibilityState={{ selected: phone === account.phone, disabled: busy }}
                  disabled={busy}
                  onPress={() => chooseAccount(account)}
                  style={[styles.savedAccount, phone === account.phone && styles.savedAccountSelected]}
                >
                  <Text style={styles.accountName}>{account.fullName}</Text>
                  <Text style={styles.subtitle}>{account.phone}</Text>
                </Pressable>
              ))}
            </View>
          ) : null}
          <View style={styles.fieldGroup}>
            <Text style={[styles.label, isWeb ? styles.webLabel : styles.mobileLabel]}>Tên đăng nhập</Text>
            <TextInput
              value={phone}
              onChangeText={(value) => { setPhone(value); setMessage(null); clearSessionNotice(); }}
              onFocus={() => setFocusedField('phone')}
              onBlur={() => setFocusedField(null)}
              keyboardType="phone-pad"
              autoComplete="username"
              editable={!busy}
              autoCapitalize="none"
              accessibilityLabel="Tên đăng nhập"
              returnKeyType="next"
              style={[styles.input, isWeb ? styles.webInput : styles.mobileInput, focusedField === 'phone' && styles.inputFocused]}
            />
          </View>
          <View style={styles.fieldGroup}>
            <Text style={[styles.label, isWeb ? styles.webLabel : styles.mobileLabel]}>Mật khẩu</Text>
            <View style={styles.passwordField}>
              <TextInput
                value={password}
                onChangeText={(value) => { setPassword(value); setMessage(null); clearSessionNotice(); }}
                onFocus={() => setFocusedField('password')}
                onBlur={() => setFocusedField(null)}
                secureTextEntry={!showPassword}
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="current-password"
                editable={!busy}
                accessibilityLabel="Mật khẩu"
                onSubmitEditing={() => void submit()}
                returnKeyType="go"
                style={[styles.input, isWeb ? styles.webInput : styles.mobileInput, styles.passwordInput, focusedField === 'password' && styles.inputFocused]}
              />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                accessibilityState={{ expanded: showPassword }}
                onPress={() => setShowPassword((current) => !current)}
                style={styles.passwordToggle}
              >
                <View style={styles.eyeIcon} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                  <Image source={require('../assets/password-eye.png')} style={styles.eyeImage} resizeMode="contain" />
                  {showPassword ? <View style={styles.eyeSlash} /> : null}
                </View>
              </Pressable>
            </View>
          </View>
          <Pressable
            accessibilityRole="checkbox"
            accessibilityLabel="Ghi nhớ đăng nhập"
            accessibilityState={{ checked: remember, disabled: busy }}
            disabled={busy}
            onPress={() => setRemember((current) => !current)}
            style={styles.rememberControl}
          >
            <View style={[styles.checkbox, remember && styles.checkboxChecked]}>
              {remember ? <Text aria-hidden style={styles.checkmark}>✓</Text> : null}
            </View>
            <Text style={styles.label}>Ghi nhớ đăng nhập</Text>
          </Pressable>
          {message || sessionNotice ? <View accessibilityRole="alert" style={styles.errorBanner}><Text style={styles.error}>{message ?? sessionNotice}</Text></View> : null}
          <Pressable
            accessibilityRole="button"
            disabled={busy}
            onPress={() => void submit()}
            style={[styles.button, isWeb ? styles.webButton : styles.mobileButton, busy && styles.disabled]}
          >
            <Text style={[styles.buttonText, isWeb ? styles.webButtonText : styles.mobileButtonText]}>{busy ? 'Đang đăng nhập…' : 'Đăng nhập'}</Text>
          </Pressable>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, minHeight: '100%', backgroundColor: '#A1AEBB' },
  backgroundImage: { ...StyleSheet.absoluteFill, width: '100%', height: '100%' },
  backgroundTint: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(15, 32, 51, 0.32)' },
  pageContent: { flexGrow: 1, padding: 24 },
  webPage: { alignItems: 'center', justifyContent: 'center' },
  mobilePage: { alignItems: 'stretch', paddingHorizontal: 20, paddingTop: 112 },
  card: { width: '100%', gap: 16 },
  webCard: { maxWidth: 360, padding: 28, gap: 12, borderWidth: 1, borderColor: '#D4D4D4', borderRadius: 12, backgroundColor: '#FFFFFF' },
  mobileCard: { padding: 20, borderRadius: 12, backgroundColor: '#FFFFFF' },
  brandLogo: { width: 228, height: 56, alignSelf: 'flex-start' },
  subtitle: { color: '#5C5C5C', fontFamily: 'Arial', fontWeight: '400' },
  webSubtitle: { fontSize: 14, lineHeight: 20 },
  mobileSubtitle: { fontSize: 16, lineHeight: 24 },
  fieldGroup: { gap: 6 },
  savedAccount: { paddingHorizontal: 12, paddingVertical: 8, borderWidth: 1, borderColor: '#D4D4D4', borderRadius: 8 },
  savedAccountSelected: { borderColor: '#1D4ED8', backgroundColor: '#EFF6FF' },
  accountName: { color: '#1A1A1A', fontFamily: 'Arial', fontSize: 14, fontWeight: '600' },
  label: { color: '#1A1A1A', fontFamily: 'Arial', fontSize: 14, lineHeight: 20 },
  webLabel: { fontWeight: '400' },
  mobileLabel: { fontWeight: '500' },
  input: { width: '100%', borderWidth: 1, borderColor: '#D4D4D4', borderRadius: 8, color: '#1A1A1A', fontFamily: 'Arial', backgroundColor: '#FFFFFF', outlineWidth: 0 },
  inputFocused: { borderColor: '#1D4ED8' },
  webInput: { minHeight: 36, paddingHorizontal: 12, fontSize: 14, lineHeight: 20 },
  mobileInput: { minHeight: 48, paddingHorizontal: 12, fontSize: 16, lineHeight: 24 },
  passwordField: { position: 'relative' },
  passwordInput: { paddingRight: 64 },
  passwordToggle: { position: 'absolute', top: 0, bottom: 0, right: 0, minWidth: 56, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 },
  eyeIcon: { width: 24, height: 24, alignItems: 'center', justifyContent: 'center' },
  eyeImage: { width: 24, height: 24, tintColor: '#5C5C5C' },
  eyeSlash: { position: 'absolute', width: 27, height: 2, backgroundColor: '#5C5C5C', transform: [{ rotate: '45deg' }] },
  rememberControl: { flexDirection: 'row', alignItems: 'center', minHeight: 44, gap: 10 },
  checkbox: { width: 20, height: 20, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: '#6B7280', borderRadius: 4 },
  checkboxChecked: { borderColor: '#1D4ED8', backgroundColor: '#1D4ED8' },
  checkmark: { color: '#FFFFFF', fontSize: 14, lineHeight: 18, fontWeight: '700' },
  errorBanner: { padding: 12, borderRadius: 8, backgroundColor: '#FEE2E2' },
  error: { color: '#B91C1C', fontFamily: 'Arial', fontSize: 14, lineHeight: 20 },
  button: { alignItems: 'center', justifyContent: 'center', borderRadius: 8, backgroundColor: '#1D4ED8' },
  webButton: { minHeight: 36, paddingHorizontal: 12 },
  mobileButton: { minHeight: 48, paddingHorizontal: 16 },
  buttonText: { color: '#FFFFFF', fontFamily: 'Arial', fontWeight: '600' },
  webButtonText: { fontSize: 14, lineHeight: 20 },
  mobileButtonText: { fontSize: 16, lineHeight: 24 },
  disabled: { opacity: 0.65 },
});
