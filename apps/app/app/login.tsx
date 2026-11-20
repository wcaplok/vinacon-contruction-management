import { router } from 'expo-router';
import { Image, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { signInWithPassword } from '../src/api/auth';
import { useSession } from '../src/session';
import { LoginForm } from '../src/ui/LoginForm';

// MH-C01
export default function LoginScreen() {
  const { acceptSession, sessionNotice, clearSessionNotice } = useSession();
  const isWeb = Platform.OS === 'web';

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
          <LoginForm onSubmit={submit} sessionNotice={sessionNotice} onInputChange={clearSessionNotice} />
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
});
