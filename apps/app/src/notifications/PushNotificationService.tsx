import { useCallback, useEffect, useRef } from 'react';
import { Platform } from 'react-native';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import type { NotificationResponse } from 'expo-notifications';
import { useRouter } from 'expo-router';
import { runCommand } from '../api/client';
import { useSession } from '../session';

// Expo Go trên Android không hỗ trợ thông báo đẩy; tránh nạp mô-đun gây lỗi ngay khi mở ứng dụng.
const Notifications = Platform.OS !== 'web'
  && !(Platform.OS === 'android' && Constants.executionEnvironment === ExecutionEnvironment.StoreClient)
  ? require('expo-notifications') as typeof import('expo-notifications')
  : null;

Notifications?.setNotificationHandler({
  handleNotification: async () => ({
    shouldPlaySound: true,
    shouldSetBadge: false,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});

const easProjectId = Constants.expoConfig?.extra?.eas?.projectId
  ?? Constants.easConfig?.projectId
  ?? process.env.EXPO_PUBLIC_EAS_PROJECT_ID;

export function PushNotificationService() {
  const { token, me } = useSession();
  const router = useRouter();
  const registeredKey = useRef<string | null>(null);
  const handledResponse = useRef<string | null>(null);

  const openNotification = useCallback((response: NotificationResponse) => {
    const data: unknown = response.notification.request.content.data;
    const notificationId = getNotificationId(data);
    if (notificationId === null) return;

    const responseKey = `${response.notification.request.identifier}:${notificationId}`;
    if (handledResponse.current === responseKey) return;
    handledResponse.current = responseKey;
    router.push({ pathname: '/notifications', params: { notificationId: String(notificationId) } });
  }, [router]);

  useEffect(() => {
    if (!Notifications) return;
    const subscription = Notifications.addNotificationResponseReceivedListener(openNotification);
    void Notifications.getLastNotificationResponseAsync()
      .then((response) => {
        if (response) openNotification(response);
      })
      .catch(() => undefined);
    return () => subscription.remove();
  }, [openNotification]);

  useEffect(() => {
    if (!Notifications || !token || me?.channel !== 'MOBILE' || !easProjectId) return;
    const devicePlatform = Platform.OS === 'ios' ? 'IOS' : 'ANDROID';
    const key = `${token}:${devicePlatform}:${easProjectId}`;
    if (registeredKey.current === key) return;
    let active = true;

    void (async () => {
      try {
        if (Platform.OS === 'android') {
          await Notifications.setNotificationChannelAsync('default', {
            name: 'Thông báo',
            importance: Notifications.AndroidImportance.HIGH,
          });
        }

        let permission = await Notifications.getPermissionsAsync();
        if (permission.status !== 'granted') permission = await Notifications.requestPermissionsAsync();
        if (!active || permission.status !== 'granted') return;

        const pushToken = (await Notifications.getExpoPushTokenAsync({ projectId: easProjectId })).data;
        if (!active) return;
        await runCommand('AUTH_SET_PUSH_TOKEN', { devicePlatform, pushToken });
        registeredKey.current = key;
      } catch {
        // Khi đăng ký thông báo đẩy thất bại, vẫn xem được thông báo trong ứng dụng.
      }
    })();

    return () => {
      active = false;
    };
  }, [me?.channel, token]);

  return null;
}

function getNotificationId(data: unknown): number | null {
  if (typeof data !== 'object' || data === null || !('notificationId' in data)) return null;
  const value = data.notificationId;
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : null;
}
