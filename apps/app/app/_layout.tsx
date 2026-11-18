import { Stack } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Platform, StatusBar, StyleSheet, View } from 'react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { SessionProvider, useSession } from '../src/session';
import { OfflineSyncService } from '../src/offline/OfflineSyncService';
import { PushNotificationService } from '../src/notifications/PushNotificationService';
import { QueryActivityService } from '../src/api/QueryActivityService';
import { RealtimeQueryService } from '../src/api/RealtimeQueryService';
import { KeyboardInset } from '../src/ui/KeyboardInset';

export default function RootLayout() {
  const [queryClient] = useState(() => new QueryClient());

  useEffect(() => {
    if (Platform.OS === 'web' && typeof document !== 'undefined') {
      const styleId = 'vinacon-global-web-styles';
      if (!document.getElementById(styleId)) {
        const style = document.createElement('style');
        style.id = styleId;
        style.textContent = `
          input, textarea, select {
            outline: none !important;
          }
          input:focus, textarea:focus, select:focus {
            outline: none !important;
          }
        `;
        document.head.appendChild(style);
      }
    }
  }, []);

  return (
      <SafeAreaProvider>
        <StatusBar barStyle="dark-content" backgroundColor="#ffffff" translucent={false} />
        <QueryClientProvider client={queryClient}>
          <QueryActivityService />
          <SessionProvider>
            <RealtimeQueryService />
            <OfflineSyncService />
              <PushNotificationService />
            <AppNavigator />
          </SessionProvider>
        </QueryClientProvider>
      </SafeAreaProvider>
  );
}

function AppNavigator() {
  const { isReady, token, me } = useSession();
  const authenticated = Boolean(token && me);

  return (
    <KeyboardInset style={styles.root}>
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Protected guard={!isReady || !authenticated}>
          <Stack.Screen name="login" />
        </Stack.Protected>
        <Stack.Protected guard={!isReady || authenticated}>
          <Stack.Screen name="index" />
          <Stack.Screen name="account" />
          <Stack.Screen name="notifications" />
          <Stack.Screen name="web" />
          <Stack.Screen name="m" />
          <Stack.Screen name="dev/components" />
        </Stack.Protected>
      </Stack>
      {!isReady ? <View style={styles.loadingOverlay}><ActivityIndicator size="large" color="#1D4ED8" /></View> : null}
    </KeyboardInset>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  loadingOverlay: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFF' },
});
