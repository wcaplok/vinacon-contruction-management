import { useCallback, useEffect, useRef } from 'react';
import { useState } from 'react';
import { Platform } from 'react-native';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import type * as NotificationsModule from 'expo-notifications';
import { useRouter } from 'expo-router';
import { runCommand } from '../api/client';
import { useSession } from '../session';

type NotificationsApi = typeof import('expo-notifications');

const easProjectId = Constants.expoConfig?.extra?.eas?.projectId
  ?? Constants.easConfig?.projectId
  ?? process.env.EXPO_PUBLIC_EAS_PROJECT_ID;

export function PushNotificationService() {
  const { token, me } = useSession();
  const router = useRouter();
  const [notifications, setNotifications] = useState<NotificationsApi | null>(null);
  const registeredKey = useRef<string | null>(null);
  const handledResponse = useRef<string | null>(null);

  useEffect(() => {
    if (Platform.OS === 'web' || Constants.executionEnvironment === ExecutionEnvironment.StoreClient) return;
    let active = true;
    void import('expo-notifications').then((module) => {
      module.setNotificationHandler({
        handleNotification: async () => ({
          shouldPlaySound: true,
          shouldSetBadge: false,
          shouldShowBanner: true,
          shouldShowList: true,
        }),
      });
      if (active) setNotifications(module);
    }).catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  const openNotification = useCallback((response: NotificationsModule.NotificationResponse) => {
    const data: unknown = response.notification.request.content.data;
    const notificationId = getNotificationId(data);
    if (notificationId === null) return;

    const responseKey = `${response.notification.request.identifier}:${notificationId}`;
    if (handledResponse.current === responseKey) return;
    handledResponse.current = responseKey;
    router.push({ pathname: '/notifications', params: { notificationId: String(notificationId) } });
  }, [router]);

  useEffect(() => {
    if (!notifications) return;
    const subscription = notifications.addNotificationResponseReceivedListener(openNotification);
    void notifications.getLastNotificationResponseAsync()
      .then((response) => {
        if (response) openNotification(response);
      })
      .catch(() => undefined);
    return () => subscription.remove();
  }, [notifications, openNotification]);

  useEffect(() => {
    if (!notifications || !token || me?.channel !== 'MOBILE' || !easProjectId) return;
    const devicePlatform = Platform.OS === 'ios' ? 'IOS' : 'ANDROID';
    const key = `${token}:${devicePlatform}:${easProjectId}`;
    if (registeredKey.current === key) return;
    let active = true;

    void (async () => {
      try {
        if (Platform.OS === 'android') {
          await notifications.setNotificationChannelAsync('default', {
            name: 'Thông báo',
            importance: notifications.AndroidImportance.HIGH,
          });
        }

        let permission = await notifications.getPermissionsAsync();
        if (permission.status !== 'granted') permission = await notifications.requestPermissionsAsync();
        if (!active || permission.status !== 'granted') return;

        const pushToken = (await notifications.getExpoPushTokenAsync({ projectId: easProjectId })).data;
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
  }, [me?.channel, notifications, token]);

  return null;
}

function getNotificationId(data: unknown): number | null {
  if (typeof data !== 'object' || data === null || !('notificationId' in data)) return null;
  const value = data.notificationId;
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : null;
}
