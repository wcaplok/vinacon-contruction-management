import { router, Slot, usePathname } from 'expo-router';
import { Image, Platform, Pressable, StatusBar, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MOBILE_TABS, ROLE_PRIORITY, SCREENS, type Role } from '@vinacon/shared';
import { useSession } from '../session';
import { NetworkStrip } from './NetworkStrip';
import { ProjectPicker } from './ProjectPicker';
import { color } from './theme';

export function MobileShell() {
  const { me, selectedProjectId } = useSession();
  const pathname = usePathname();
  const insets = useSafeAreaInsets();
  const statusBarHeight = StatusBar.currentHeight ?? 0;
  const topInset = Platform.OS === 'android' ? Math.max(insets.top, statusBarHeight) : insets.top;
  if (!me) return <Slot />;
  const project = me.projects.find((item) => item.id === selectedProjectId);
  const accountInitial = Array.from(me.fullName.trim().split(/\s+/).pop() ?? '')[0]?.toLocaleUpperCase('vi-VN') ?? '';
  const role = ROLE_PRIORITY.find((candidate) => project?.roles.includes(candidate) && candidate !== 'ADMIN') as Exclude<Role, 'ADMIN'> | undefined;
  const tabs = role ? MOBILE_TABS[role] : [];
  const isTaskWorkflow = /^\/m\/tasks\/[^/]+(?:\/.*)?$/.test(pathname) || pathname === '/m/outbox';
  return (
      <View style={[styles.safeArea, { paddingTop: topInset, paddingBottom: insets.bottom }]}>
        <View style={styles.root}>
              {!isTaskWorkflow ? (
              <>
                <View style={styles.header}>
                  {project ? <ProjectPicker compact /> : <Text style={styles.brand}>VINACON</Text>}
                    <View accessible accessibilityLabel="Thông báo" style={styles.notification}>
                      <Image source={require('../../assets/figma/notification-bell.png')} style={styles.notificationIcon} />
                    </View>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Mở tài khoản của ${me.fullName}`}
                    onPress={() => router.push('/account')}
                    style={styles.accountAction}
                  >
                    <View style={styles.avatar}><Text style={styles.avatarInitial}>{accountInitial}</Text></View>
                  </Pressable>
                </View>
                <NetworkStrip />
              </>
            ) : null}
          <View style={styles.content}><Slot /></View>
              {!isTaskWorkflow && tabs.length > 0 ? (
            <View style={styles.tabs}>
              {tabs.map((tab) => {
                const screen = SCREENS.find((candidate) => candidate.code === tab.screen);
                if (!screen) return null;
                const route = screen.route
                  .replace('[projectId]', String(project?.id ?? selectedProjectId))
                  .replace('[crewId]', String(project?.crewIds[0] ?? ''));
                const isActive = pathname === route;
                return (
                  <Pressable key={tab.screen} onPress={() => router.push(route as never)} style={styles.tab} accessibilityRole="tab" accessibilityState={{ selected: isActive }}>
                    <View style={[styles.tabIndicator, isActive && styles.tabIndicatorActive]} />
                    <Text style={[styles.tabText, isActive && styles.tabTextActive]}>{tab.label}</Text>
                  </Pressable>
                );
              })}
            </View>
          ) : null}
        </View>
      </View>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: color.bg },
  root: { flex: 1, backgroundColor: color.bgMuted },
  header: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, backgroundColor: color.bg, borderBottomWidth: 1, borderColor: color.border },
  brand: { color: color.primary, fontWeight: '800', fontSize: 16 },
  notification: { width: 40, height: 48, alignItems: 'center', justifyContent: 'center' },
  notificationIcon: { width: 24, height: 24 },
  accountAction: { width: 40, height: 48, alignItems: 'center', justifyContent: 'center' },
  avatar: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 20, backgroundColor: '#E5E7EB' },
  avatarInitial: { color: color.primary, fontSize: 13, fontWeight: '600' },
  content: { flex: 1 },
  tabs: { minHeight: 64, flexDirection: 'row', borderTopWidth: 1, borderColor: color.border, backgroundColor: color.bg },
  tab: { flex: 1, alignItems: 'center', justifyContent: 'flex-start', gap: 5, paddingHorizontal: 4 },
  tabIndicator: { width: 40, height: 3, borderRadius: 2 },
  tabIndicatorActive: { backgroundColor: color.primary },
  tabText: { color: color.textMuted, fontSize: 14, lineHeight: 20, textAlign: 'center' },
  tabTextActive: { color: color.primary, fontWeight: '600' },
});
