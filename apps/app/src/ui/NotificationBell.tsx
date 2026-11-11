import { router } from 'expo-router';
import { Image, Platform, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { useQ } from '../api/hooks';
import { notificationFeedSchema } from '../notifications';
import { color, font, touch } from './theme';

export function NotificationBell({ style, compact = false }: { style?: StyleProp<ViewStyle>; compact?: boolean }) {
  const query = useQ('NOTIFICATIONS', { page: 1, pageSize: 1 });
  const parsed = notificationFeedSchema.safeParse(query.data);
  const unreadCount = parsed.success ? parsed.data.unreadCount : 0;
  const badge = unreadCount > 99 ? '99+' : String(unreadCount);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={unreadCount > 0 ? `Thông báo, ${unreadCount} thông báo chưa đọc` : 'Thông báo'}
      accessibilityHint="Mở danh sách thông báo"
      onPress={() => router.push('/notifications')}
      style={[styles.button, compact && styles.compact, style]}
    >
      <Image source={require('../../assets/figma/notification-bell.png')} style={styles.icon} />
      {unreadCount > 0 ? <View style={styles.badge}><Text numberOfLines={1} style={styles.badgeText}>{badge}</Text></View> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    width: Platform.OS === 'web' ? 40 : touch.minSize,
    height: Platform.OS === 'web' ? 40 : touch.minSize,
    alignItems: 'center',
    justifyContent: 'center',
  },
  compact: { width: touch.minSize, height: touch.minSize },
  icon: { width: 24, height: 24 },
  badge: {
    position: 'absolute',
    top: Platform.OS === 'web' ? 2 : 0,
    left: Platform.OS === 'web' ? 22 : 26,
    minWidth: Platform.OS === 'web' ? 18 : 24,
    height: Platform.OS === 'web' ? 18 : 24,
    paddingHorizontal: 5,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
    backgroundColor: color.status.red[1],
  },
  badgeText: {
    color: color.bg,
    fontFamily: font.family,
    fontSize: Platform.OS === 'web' ? font.web.small : font.mobile.body,
    lineHeight: Platform.OS === 'web' ? 16 : 24,
    fontWeight: '500',
  },
});
