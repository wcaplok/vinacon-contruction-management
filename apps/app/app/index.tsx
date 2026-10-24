import { Redirect } from 'expo-router';
import { ActivityIndicator, Text, View } from 'react-native';
import { MOBILE_TABS, ROLE_PRIORITY, SCREENS, WEB_MENU } from '@vinacon/shared';
import { useSession } from '../src/session';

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
  const screenCode = me.channel === 'WEB'
    ? WEB_MENU[role as Exclude<typeof role, 'CREW_LEADER'>]?.[0]?.screen
    : MOBILE_TABS[role as Exclude<typeof role, 'ADMIN'>]?.[0]?.screen;
  const screen = SCREENS.find((candidate) => candidate.code === screenCode);
  if (!screen) return <Redirect href="/account" />;
  const route = screen.route.replace('[projectId]', String(project.id));
  return <Redirect href={route as never} />;
}
