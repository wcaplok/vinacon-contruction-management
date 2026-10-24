import { router, Slot, usePathname } from 'expo-router';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { ROLE_PRIORITY, SCREENS, WEB_MENU, type Role } from '@vinacon/shared';
import { useSession } from '../session';
import { ProjectPicker } from './ProjectPicker';
import { color } from './theme';

export function WebShell() {
  const { me, selectedProjectId } = useSession();
  const pathname = usePathname();
  if (!me) return <Slot />;
  const project = me.projects.find((item) => item.id === selectedProjectId);
  const roles = ROLE_PRIORITY.filter((role) => project?.roles.includes(role) && role !== 'CREW_LEADER') as Exclude<Role, 'CREW_LEADER'>[];
  if (me.isAdmin && !roles.includes('ADMIN')) roles.unshift('ADMIN');
  const links = roles.flatMap((role) => WEB_MENU[role]).filter((item, index, all) => all.findIndex((entry) => entry.screen === item.screen) === index);

  return (
    <View style={styles.root}>
      <View style={styles.header}><Text style={styles.brand}>VINACON</Text>{project ? <ProjectPicker /> : null}<Text style={styles.account} onPress={() => router.push('/account')}>{me.fullName}</Text></View>
      <View style={styles.body}>
        <ScrollView style={styles.sidebar}>
          {links.map((item) => {
            const screen = SCREENS.find((candidate) => candidate.code === item.screen);
            if (!screen) return null;
            const route = screen.route.replace('[projectId]', String(project?.id ?? selectedProjectId));
            const active = pathname === route;
            return <Text key={item.screen} onPress={() => router.push(route as never)} style={[styles.link, active && styles.active]}>{item.label}</Text>;
          })}
        </ScrollView>
        <View style={styles.content}><Slot /></View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({ root: { flex: 1, minHeight: '100%', backgroundColor: color.bgMuted }, header: { minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: 16, paddingHorizontal: 20, borderBottomWidth: 1, borderColor: color.border, backgroundColor: color.bg }, brand: { color: color.primary, fontSize: 18, fontWeight: '800' }, account: { marginLeft: 'auto', color: color.text }, body: { flex: 1, flexDirection: 'row' }, sidebar: { width: 240, padding: 12, borderRightWidth: 1, borderColor: color.border, backgroundColor: color.bg }, link: { padding: 12, color: color.text, borderRadius: 8 }, active: { color: color.primary, backgroundColor: color.primaryLight, fontWeight: '700' }, content: { flex: 1, padding: 24 } });
