import { Stack } from 'expo-router';
import { useEffect, useState } from 'react';
import { Platform, StatusBar } from 'react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { SessionProvider } from '../src/session';
import { OfflineSyncService } from '../src/offline/OfflineSyncService';
import { PushNotificationService } from '../src/notifications/PushNotificationService';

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
          <SessionProvider>
            <OfflineSyncService />
              <PushNotificationService />
            <Stack screenOptions={{ headerShown: false }} />
          </SessionProvider>
        </QueryClientProvider>
      </SafeAreaProvider>
  );
}
