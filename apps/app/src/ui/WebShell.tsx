import { router, Slot, useLocalSearchParams, usePathname } from 'expo-router';
import { Image, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { ROLE_LABEL, ROLE_PRIORITY, SCREENS, WEB_MENU, type Role } from '@vinacon/shared';
import { useSession } from '../session';
import { ProjectPicker } from './ProjectPicker';
import { NotificationBell } from './NotificationBell';
import { matchesNavigationRoute } from './navigation-route';
import { font } from './theme';

export function WebShell() {
  const { me, selectedProjectId } = useSession();
  const pathname = usePathname();
  const { traceFromScreen } = useLocalSearchParams<{ traceFromScreen?: string | string[] }>();
  const { width } = useWindowDimensions();
  const compactNavigation = width < 900;
  const compactHeader = width < 520;
  if (!me) return <Slot />;
  const project = me.projects.find((item) => item.id === selectedProjectId);
  const roles = ROLE_PRIORITY.filter((role) => project?.roles.includes(role) && role !== 'CREW_LEADER') as Exclude<Role, 'CREW_LEADER'>[];
  if (me.isAdmin && !roles.includes('ADMIN')) roles.unshift('ADMIN');
  const links = roles.flatMap((role) => WEB_MENU[role]).filter((item, index, all) => all.findIndex((entry) => entry.screen === item.screen) === index);
  const accountRole = me.isAdmin ? ROLE_LABEL.ADMIN : roles[0] ? ROLE_LABEL[roles[0]] : '';
  const accountInitial = Array.from(me.fullName.trim().split(/\s+/).pop() ?? '')[0]?.toLocaleUpperCase('vi-VN') ?? '';

  return (
    <View style={styles.root}>
      <View style={[styles.header, compactHeader && styles.headerCompact]}>
        <Image
          source={require('../../assets/vinacon-logo.png')}
          style={[styles.brandLogo, compactHeader && styles.brandLogoCompact]}
          resizeMode="contain"
          accessible
          accessibilityLabel="Logo VINACON Việt Nam"
        />
        {project ? <View style={[styles.projectPicker, compactHeader && styles.projectPickerCompact]}><ProjectPicker /></View> : null}
            <NotificationBell style={[styles.notification, compactHeader && styles.notificationCompact]} />
        <Pressable accessibilityRole="button" onPress={() => router.push('/account')} style={styles.account}>
          {!compactHeader ? <Text numberOfLines={1} style={styles.accountName}>{accountRole ? `${me.fullName} · ${accountRole}` : me.fullName}</Text> : null}
          <View style={styles.avatar}><Text style={styles.avatarInitial}>{accountInitial}</Text></View>
        </Pressable>
      </View>
      <View style={[styles.body, compactNavigation && styles.bodyCompact]}>
        <ScrollView
          horizontal={compactNavigation}
          showsHorizontalScrollIndicator={compactNavigation}
          style={[styles.sidebar, compactNavigation && styles.sidebarCompact]}
          contentContainerStyle={compactNavigation ? styles.sidebarContentCompact : undefined}
        >
          {links.map((item) => {
            const screen = SCREENS.find((candidate) => candidate.code === item.screen);
            if (!screen) return null;
            const route = screen.route.replace('[projectId]', String(project?.id ?? selectedProjectId));
            const relatedReportRoutes = item.screen === 'MH-W22'
              ? [route.replace(/\/progress$/, '/quality'), route.replace(/\/progress$/, '/issues')]
              : [];
            const isProjectSetup = item.screen === 'MH-W06' && /^\/web\/p\/[^/]+\/(info|structure|members|crews|thresholds)$/.test(pathname);
            const traceSource = Array.isArray(traceFromScreen) ? traceFromScreen[0] : traceFromScreen;
            const active = pathname.endsWith('/trace') && traceSource
              ? item.screen === traceSource
              : matchesNavigationRoute(pathname, route, relatedReportRoutes) || isProjectSetup;
            return <Text key={item.screen} onPress={() => router.push(route as never)} style={[styles.link, compactNavigation && styles.linkCompact, active && styles.active]}>{item.label}</Text>;
          })}
        </ScrollView>
        <View style={[styles.content, compactNavigation && styles.contentCompact]}><Slot /></View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, width: '100%', minHeight: '100%', backgroundColor: '#FFFFFF' },
  header: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 24, paddingHorizontal: 24, borderBottomWidth: 1, borderColor: '#D4D4D4', backgroundColor: '#FFFFFF' },
  headerCompact: { gap: 12, paddingHorizontal: 16 },
  brandLogo: { width: 136, height: 34, flexShrink: 0 },
  brandLogoCompact: { width: 112, height: 28 },
  projectPicker: { flexShrink: 1, maxWidth: 360 },
  projectPickerCompact: { flex: 1, maxWidth: 180, minWidth: 0 },
    notification: { marginLeft: 'auto' },
  notificationCompact: { marginLeft: 0 },
  account: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  accountName: { maxWidth: 280, flexShrink: 1, color: '#1A1A1A', fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  avatar: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center', borderRadius: 16, backgroundColor: '#E5E7EB' },
  avatarInitial: { color: '#1A1A1A', fontFamily: font.family, fontSize: 14, lineHeight: 20, fontWeight: '500' },
  body: { flex: 1, minHeight: 0, width: '100%', flexDirection: 'row' },
  bodyCompact: { flexDirection: 'column' },
  sidebar: { width: 240, minWidth: 240, flexBasis: 240, flexGrow: 0, flexShrink: 0, padding: 12, borderRightWidth: 1, borderColor: '#D4D4D4', backgroundColor: '#F3F4F6' },
  sidebarCompact: { width: '100%', minWidth: 0, flexBasis: 'auto', paddingVertical: 6, paddingHorizontal: 12, borderRightWidth: 0, borderBottomWidth: 1 },
  sidebarContentCompact: { alignItems: 'center', gap: 4 },
  link: { paddingVertical: 10, paddingHorizontal: 12, marginBottom: 4, color: '#1A1A1A', fontFamily: font.family, fontSize: 14, lineHeight: 20, borderRadius: 6 },
  linkCompact: { marginBottom: 0, flexShrink: 0 },
  active: { color: '#1D4ED8', backgroundColor: '#DBEAFE', fontWeight: '600' },
  content: { flex: 1, minWidth: 0, padding: 24, backgroundColor: '#FFFFFF' },
  contentCompact: { width: '100%', padding: 16 },
});
