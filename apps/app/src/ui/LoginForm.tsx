import { useEffect, useRef, useState } from 'react';
import { Image, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { COMMANDS } from '@vinacon/shared';
import { ApiClientError } from '../api/client';
import { readRememberedAccounts, type RememberedAccount } from '../session-storage';

interface LoginFormProps {
  accountAction?: { kind: 'add'; existingPhones: readonly string[] } | { kind: 'reauthenticate'; phone: string };
  sessionNotice?: string | null;
  onInputChange?(): void;
  onBusyChange?(busy: boolean): void;
  onSubmit(phone: string, password: string, remember: boolean): Promise<void>;
}

export function LoginForm({ accountAction, sessionNotice, onInputChange, onBusyChange, onSubmit }: LoginFormProps) {
  const showRememberOptions = !accountAction;
  const phoneLocked = accountAction?.kind === 'reauthenticate';
  const [phone, setPhone] = useState(() => phoneLocked ? accountAction.phone : '');
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(!showRememberOptions);
  const [rememberedAccounts, setRememberedAccounts] = useState<RememberedAccount[]>([]);
  const [showPassword, setShowPassword] = useState(false);
  const [focusedField, setFocusedField] = useState<'phone' | 'password' | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const isWeb = Platform.OS === 'web';
  const submission = useRef(false);
  const passwordInput = useRef<TextInput>(null);

  useEffect(() => {
    if (!showRememberOptions) return;
    let active = true;
    void readRememberedAccounts().then((accounts) => {
      if (active) setRememberedAccounts(accounts);
    }).catch(() => undefined);
    return () => { active = false; };
  }, [showRememberOptions]);

  function chooseAccount(account: RememberedAccount) {
    setPhone(account.phone);
    setPassword('');
    setShowPassword(false);
    setRemember(true);
    setMessage(null);
    onInputChange?.();
  }

  async function submit() {
    if (submission.current) return;
    if (!phone.trim() || !password) {
      setMessage('Vui lòng nhập tên đăng nhập và mật khẩu.');
      return;
    }

    if (accountAction?.kind === 'add' && accountAction.existingPhones.includes(phone.trim())) {
      setMessage('Tài khoản này đã có trong danh sách. Chọn tài khoản ở mục Tài khoản của tôi.');
      return;
    }

    submission.current = true;
    setBusy(true);
    onBusyChange?.(true);
    setMessage(null);
    onInputChange?.();
    try {
      await onSubmit(phone.trim(), password, remember);
    } catch (error) {
      setMessage(error instanceof ApiClientError ? error.message : 'Không thể đăng nhập. Kiểm tra kết nối rồi thử lại.');
    } finally {
      submission.current = false;
      setBusy(false);
      onBusyChange?.(false);
    }
  }

  return (
    <View style={[styles.form, isWeb && styles.webForm]}>
      {showRememberOptions && rememberedAccounts.length > 0 ? (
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
          onChangeText={(value) => { setPhone(value); setMessage(null); onInputChange?.(); }}
          onFocus={() => setFocusedField('phone')}
          onBlur={() => setFocusedField(null)}
          keyboardType="phone-pad"
          autoComplete="username"
          editable={!busy && !phoneLocked}
          autoCapitalize="none"
          accessibilityLabel="Tên đăng nhập"
          returnKeyType="next"
          onSubmitEditing={() => passwordInput.current?.focus()}
          style={[styles.input, isWeb ? styles.webInput : styles.mobileInput, focusedField === 'phone' && styles.inputFocused]}
        />
      </View>
      <View style={styles.fieldGroup}>
        <Text style={[styles.label, isWeb ? styles.webLabel : styles.mobileLabel]}>Mật khẩu</Text>
        <View style={styles.passwordField}>
          <TextInput
            ref={passwordInput}
            value={password}
            onChangeText={(value) => { setPassword(value); setMessage(null); onInputChange?.(); }}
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
              <Image source={require('../../assets/password-eye.png')} style={styles.eyeImage} resizeMode="contain" />
              {showPassword ? <View style={styles.eyeSlash} /> : null}
            </View>
          </Pressable>
        </View>
      </View>
      {showRememberOptions ? <Pressable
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
      </Pressable> : null}
      {message || sessionNotice ? <View accessibilityRole="alert" style={styles.errorBanner}><Text style={styles.error}>{message ?? sessionNotice}</Text></View> : null}
      <Pressable
        accessibilityRole="button"
        disabled={busy}
        onPress={() => void submit()}
        style={[styles.button, isWeb ? styles.webButton : styles.mobileButton, busy && styles.disabled]}
      >
        <Text style={[styles.buttonText, isWeb ? styles.webButtonText : styles.mobileButtonText]}>
          {busy ? 'Đang đăng nhập…' : COMMANDS.AUTH_LOGIN.title}
        </Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  form: { gap: 16 },
  webForm: { gap: 12 },
  subtitle: { color: '#5C5C5C', fontFamily: 'Arial', fontWeight: '400' },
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
