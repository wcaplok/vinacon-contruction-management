import { router } from 'expo-router';
import { Image, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { useQ } from '../api/hooks';
import { notificationFeedSchema } from '../notifications';
import { color, font } from './theme';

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
  button: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  compact: { height: 48 },
  icon: { width: 24, height: 24 },
  badge: { position: 'absolute', top: 2, left: 22, minWidth: 18, height: 18, paddingHorizontal: 5, alignItems: 'center', justifyContent: 'center', borderRadius: 9, backgroundColor: color.status.red[1] },
  badgeText: { color: color.bg, fontFamily: font.family, fontSize: font.web.small, lineHeight: 16, fontWeight: '500' },
});
