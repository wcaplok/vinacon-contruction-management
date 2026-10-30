import { Redirect } from 'expo-router';
import { ActivityIndicator, Text, View } from 'react-native';
import { MOBILE_TABS, ROLE_PRIORITY, SCREENS, WEB_MENU } from '@vinacon/shared';
import { useSession } from '../src/session';

const IMPLEMENTED_WEB_SCREENS = ['MH-W01', 'MH-W02', 'MH-W03', 'MH-W04', 'MH-W05', 'MH-W06', 'MH-W07', 'MH-W08', 'MH-W09', 'MH-W10', 'MH-W11', 'MH-W12', 'MH-W13', 'MH-W14', 'MH-W15', 'MH-W16', 'MH-W17'];

export default function IndexScreen() {
  const { isReady, token, me } = useSession();
  if (!isReady) return <ActivityIndicator style={{ flex: 1 }} />;
  if (!token || !me) return <Redirect href="/login" />;
  if (me.mustChangePassword) return <Redirect href="/account" />;
  if (me.isAdmin && me.channel === 'WEB') return <Redirect href="/web/accounts" />;

  const project = me.projects.find((item) => item.roles.length > 0);
  if (!project) {
    return (
      <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', padding: 24 }}>
        <Text>Bạn chưa được phân công vào dự án nào.</Text>
      </View>
    );
  }

  const role = ROLE_PRIORITY.find((candidate) => project.roles.includes(candidate));
  if (!role) return <Redirect href="/account" />;

  if (me.channel === 'WEB') {
    const roleMenu = WEB_MENU[role as Exclude<typeof role, 'CREW_LEADER'>] ?? [];
    const webItem = roleMenu.find((item) => IMPLEMENTED_WEB_SCREENS.includes(item.screen)) ?? roleMenu[0];
    if (webItem?.screen === 'MH-W06') {
      return <Redirect href={`/web/p/${project.id}/info` as never} />;
    }
    const screen = SCREENS.find((candidate) => candidate.code === webItem?.screen);
    if (!screen) return <Redirect href="/account" />;
    const route = screen.route
      .replace('[projectId]', String(project.id))
      .replace('[crewId]', String(project.crewIds[0] ?? ''));
    return <Redirect href={route as never} />;
  }

    const mobileTab = MOBILE_TABS[role as Exclude<typeof role, 'ADMIN'>]?.[0];
  const screen = SCREENS.find((candidate) => candidate.code === mobileTab?.screen);
  if (!screen) return <Redirect href="/account" />;
  const route = screen.route
    .replace('[projectId]', String(project.id))
    .replace('[crewId]', String(project.crewIds[0] ?? ''));
  return <Redirect href={route as never} />;
}
