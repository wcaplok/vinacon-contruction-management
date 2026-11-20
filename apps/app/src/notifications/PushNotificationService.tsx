import { useCallback, useEffect, useRef } from 'react';
import { useState } from 'react';
import { AppState, Platform } from 'react-native';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import * as SecureStore from 'expo-secure-store';
import type * as NotificationsModule from 'expo-notifications';
import { useRouter } from 'expo-router';
import { runCommand } from '../api/client';
import { useSession } from '../session';

type NotificationsApi = typeof import('expo-notifications');

const easProjectId = Constants.expoConfig?.extra?.eas?.projectId
  ?? Constants.easConfig?.projectId
  ?? process.env.EXPO_PUBLIC_EAS_PROJECT_ID;

/** Kênh thông báo Android; trùng `channelId` máy chủ gửi kèm (apps/api/src/jobs/push-sender.ts). */
const androidChannelId = 'default';
const permissionPromptedKey = 'vinacon.notifications.permission-prompted';

/**
 * Đặt handler ở phạm vi module, không trong `useEffect`: thông báo có thể tới lúc app còn đang khởi
 * động (chạm thông báo để mở app), khi đó effect chưa chạy và handler chưa có nên hệ thống không
 * hiện banner. Chạy ngay khi module được nạp là luôn kịp.
 */
if (Platform.OS !== 'web' && Constants.executionEnvironment !== ExecutionEnvironment.StoreClient) {
  void import('expo-notifications').then((module) => {
    module.setNotificationHandler({
      handleNotification: async () => ({
        shouldPlaySound: true,
        shouldSetBadge: false,
        shouldShowBanner: true,
        shouldShowList: true,
        // Android chỉ bật heads-up (banner nổi trên thanh trạng thái) khi độ ưu tiên là MAX.
        priority: module.AndroidNotificationPriority.MAX,
      }),
    });
  }).catch(() => undefined);
}

export function PushNotificationService() {
  const { token, me } = useSession();
  const router = useRouter();
  const [notifications, setNotifications] = useState<NotificationsApi | null>(null);
  const [pushPermissionGranted, setPushPermissionGranted] = useState<boolean | null>(null);
  const [resumeRevision, setResumeRevision] = useState(0);
  const registeredKey = useRef<string | null>(null);
  const handledResponse = useRef<string | null>(null);
  const pendingNotification = useRef<{ id: number; responseKey: string } | null>(null);

  useEffect(() => {
    if (Platform.OS === 'web' || Constants.executionEnvironment === ExecutionEnvironment.StoreClient) return;
    let active = true;
    void import('expo-notifications').then((module) => {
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
    if (!token || !me) {
      pendingNotification.current = { id: notificationId, responseKey };
      return;
    }
    handledResponse.current = responseKey;
    router.push({ pathname: '/notifications', params: { notificationId: String(notificationId) } });
  }, [me, router, token]);

  useEffect(() => {
    if (!token || !me) return;
    const pending = pendingNotification.current;
    if (!pending || handledResponse.current === pending.responseKey) return;
    pendingNotification.current = null;
    handledResponse.current = pending.responseKey;
    router.push({ pathname: '/notifications', params: { notificationId: String(pending.id) } });
  }, [me, router, token]);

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

  // Xin quyền ở lần mở ứng dụng đầu tiên; tạo channel trước lời nhắc quyền trên Android 13+.
  // Bỏ qua `sound` để Android dùng âm mặc định; Expo xem chuỗi "default" là tên tệp âm tùy chỉnh.
  useEffect(() => {
    if (!notifications || Platform.OS === 'web' || Constants.executionEnvironment === ExecutionEnvironment.StoreClient) return;
    let active = true;
    void (async () => {
      try {
        if (Platform.OS === 'android') {
          await notifications.setNotificationChannelAsync(androidChannelId, {
            name: 'Thông báo',
            description: 'Thông báo công việc, kiểm tra chất lượng và vướng mắc',
            importance: notifications.AndroidImportance.MAX,
            vibrationPattern: [0, 250, 250, 250],
            enableVibrate: true,
            showBadge: true,
            lockscreenVisibility: notifications.AndroidNotificationVisibility.PUBLIC,
          });
        }

        let permission = await notifications.getPermissionsAsync();
        if (permission.status !== 'granted' && permission.canAskAgain) {
          const prompted = await SecureStore.getItemAsync(permissionPromptedKey).catch(() => null);
          if (!prompted) {
            await SecureStore.setItemAsync(permissionPromptedKey, '1').catch(() => undefined);
            permission = await notifications.requestPermissionsAsync();
          }
        }
        if (active) setPushPermissionGranted(permission.status === 'granted');
      } catch {
        if (active) setPushPermissionGranted(null);
      }
    })();
    return () => {
      active = false;
    };
  }, [notifications]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      setResumeRevision((revision) => revision + 1);
      if (!notifications) return;
      void notifications.getPermissionsAsync()
        .then((permission) => setPushPermissionGranted(permission.status === 'granted'))
        .catch(() => undefined);
    });
    return () => subscription.remove();
  }, [notifications]);

  useEffect(() => {
    if (!notifications || !token || me?.channel !== 'MOBILE' || me.mustChangePassword || !easProjectId || pushPermissionGranted === null) return;
    const devicePlatform = Platform.OS === 'ios' ? 'IOS' : 'ANDROID';
    const key = `${token}:${devicePlatform}:${easProjectId}`;
    let active = true;

    void (async () => {
      try {
        if (!pushPermissionGranted) {
          await runCommand('AUTH_SET_PUSH_TOKEN', { devicePlatform, pushToken: null }, token);
          if (active) registeredKey.current = null;
          return;
        }
        if (registeredKey.current === key) return;

        const pushToken = (await notifications.getExpoPushTokenAsync({ projectId: easProjectId })).data;
        if (!active) return;
        await runCommand('AUTH_SET_PUSH_TOKEN', { devicePlatform, pushToken }, token);
        if (active) registeredKey.current = key;
      } catch {
        // Khi đăng ký thông báo đẩy thất bại, vẫn xem được thông báo trong ứng dụng.
        if (active) registeredKey.current = null;
      }
    })();

    return () => {
      active = false;
    };
  }, [me?.channel, me?.mustChangePassword, notifications, pushPermissionGranted, resumeRevision, token]);

  return null;
}

function getNotificationId(data: unknown): number | null {
  if (typeof data !== 'object' || data === null || !('notificationId' in data)) return null;
  const value = data.notificationId;
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : null;
}
