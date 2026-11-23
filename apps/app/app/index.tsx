import { Redirect } from 'expo-router';
import { ActivityIndicator } from 'react-native';
import { ROLE_PRIORITY, SCREENS, WEB_MENU } from '@vinacon/shared';
import { useSession } from '../src/session';
import { NoProjectScreen } from '../src/ui/NoProjectScreen';
import { getMobileTabsForRoles, resolveMobileTabRoute } from '../src/ui/mobile-tabs';

const IMPLEMENTED_WEB_SCREENS = ['MH-W01', 'MH-W02', 'MH-W03', 'MH-W04', 'MH-W05', 'MH-W06', 'MH-W07', 'MH-W08', 'MH-W09', 'MH-W10', 'MH-W11', 'MH-W12', 'MH-W13', 'MH-W14', 'MH-W15', 'MH-W16', 'MH-W17'];

export default function IndexScreen() {
  const { isReady, token, me, selectedProjectId } = useSession();

  if (!isReady) return <ActivityIndicator style={{ flex: 1 }} />;
  if (!token || !me) return <Redirect href="/login" />;
  if (me.mustChangePassword) return <Redirect href="/account" />;
  if (me.isAdmin && me.channel === 'WEB') return <Redirect href="/web/accounts" />;

  // Issue 54: tài khoản chưa được phân công dự án (hoặc có dự án nhưng chưa có vai trò)
  // dừng ở màn hình chặn có nút Đăng xuất, không rơi vào hộp thoại /account không có màn nền.
  const project = me.projects.find((item) => item.id === selectedProjectId && item.roles.length > 0)
    ?? me.projects.find((item) => item.roles.length > 0);
  if (!project) return <NoProjectScreen />;

  const role = ROLE_PRIORITY.find((candidate) => project.roles.includes(candidate));
  if (!role) return <NoProjectScreen />;

  if (me.channel === 'WEB') {
    const roleMenu = WEB_MENU[role as Exclude<typeof role, 'CREW_LEADER'>] ?? [];
    const webItem = roleMenu.find((item) => IMPLEMENTED_WEB_SCREENS.includes(item.screen)) ?? roleMenu[0];
    if (webItem?.screen === 'MH-W06') {
      return <Redirect href={`/web/p/${project.id}/info` as never} />;
    }
    const screen = SCREENS.find((candidate) => candidate.code === webItem?.screen);
    if (!screen) return <NoProjectScreen />;
    const route = screen.route
      .replace('[projectId]', String(project.id))
      .replace('[crewId]', String(project.crewIds[0] ?? ''));
    return <Redirect href={route as never} />;
  }

  const mobileTab = getMobileTabsForRoles(project.roles)[0];
  const route = mobileTab ? resolveMobileTabRoute(mobileTab.screen, project.id, project.crewIds) : null;
  if (!route) return <NoProjectScreen />;
  return <Redirect href={route as never} />;
}
