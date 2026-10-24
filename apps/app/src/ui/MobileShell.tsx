import { router, Slot } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { MOBILE_TABS, ROLE_PRIORITY, SCREENS, type Role } from '@vinacon/shared';
import { useSession } from '../session';
import { NetworkStrip } from './NetworkStrip';
import { ProjectPicker } from './ProjectPicker';
import { color } from './theme';

export function MobileShell() {
  const { me, selectedProjectId } = useSession();
  if (!me) return <Slot />;
  const project = me.projects.find((item) => item.id === selectedProjectId);
  const role = ROLE_PRIORITY.find((candidate) => project?.roles.includes(candidate) && candidate !== 'ADMIN') as Exclude<Role, 'ADMIN'> | undefined;
  const tabs = role ? MOBILE_TABS[role] : [];
  return (
    <View style={styles.root}>
      <View style={styles.header}><Text style={styles.brand}>VINACON</Text>{project ? <ProjectPicker /> : null}</View>
      <NetworkStrip />
      <View style={styles.content}><Slot /></View>
      {tabs.length > 0 ? <View style={styles.tabs}>{tabs.map((tab) => {
        const screen = SCREENS.find((candidate) => candidate.code === tab.screen);
        if (!screen) return null;
        const route = screen.route.replace('[projectId]', String(project?.id ?? selectedProjectId));
        return <Pressable key={tab.screen} onPress={() => router.push(route as never)} style={styles.tab}><Text style={styles.tabText}>{tab.label}</Text></Pressable>;
      })}</View> : null}
    </View>
  );
}

const styles = StyleSheet.create({ root: { flex: 1, minHeight: '100%', backgroundColor: color.bgMuted }, header: { minHeight: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, backgroundColor: color.bg, borderBottomWidth: 1, borderColor: color.border }, brand: { color: color.primary, fontWeight: '800', fontSize: 16 }, content: { flex: 1, padding: 16 }, tabs: { minHeight: 56, flexDirection: 'row', borderTopWidth: 1, borderColor: color.border, backgroundColor: color.bg }, tab: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 }, tabText: { color: color.text, fontSize: 12, textAlign: 'center' } });
