import { Redirect, router } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { MESSAGES, ROLE_PRIORITY, SCREENS, SESSION_END_REASON_LABEL, WEB_MENU } from '@vinacon/shared';
import { ApiClientError } from '../src/api/client';
import { useSession } from '../src/session';
import { Button } from '../src/ui/Button';
import { color } from '../src/ui/theme';
import { getMobileTabsForRoles, resolveMobileTabRoute } from '../src/ui/mobile-tabs';

const IMPLEMENTED_WEB_SCREENS = ['MH-W01', 'MH-W02', 'MH-W03', 'MH-W04', 'MH-W05', 'MH-W06', 'MH-W07', 'MH-W08', 'MH-W09', 'MH-W10', 'MH-W11', 'MH-W12', 'MH-W13', 'MH-W14', 'MH-W15', 'MH-W16', 'MH-W17'];

export default function IndexScreen() {
  const { isReady, token, me, signOut } = useSession();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function logout() {
    setBusy(true);
    setMessage(null);
    try {
      await signOut();
      router.replace('/login');
    } catch (error) {
      setMessage(error instanceof ApiClientError ? error.message : 'Không thể đăng xuất khi chưa kết nối máy chủ.');
    } finally {
      setBusy(false);
    }
  }

  if (!isReady) return <ActivityIndicator style={{ flex: 1 }} />;
  if (!token || !me) return <Redirect href="/login" />;
  if (me.mustChangePassword) return <Redirect href="/account" />;
  if (me.isAdmin && me.channel === 'WEB') return <Redirect href="/web/accounts" />;

  const project = me.projects.find((item) => item.roles.length > 0);
  if (!project) {
    return (
      <View style={styles.noProject}>
        <Text style={styles.noProjectMessage}>{MESSAGES.NO_PROJECT}</Text>
        <Text style={styles.contactMessage}>Vui lòng liên hệ Quản trị viên hoặc Quản lý dự án để được phân công.</Text>
        {message ? <Text accessibilityRole="alert" style={styles.errorMessage}>{message}</Text> : null}
        <Button
          label={SESSION_END_REASON_LABEL.LOGOUT}
          kind="secondary"
          disabled={busy}
          onPress={() => void logout()}
        />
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

  const mobileTab = getMobileTabsForRoles(project.roles)[0];
  const route = mobileTab ? resolveMobileTabRoute(mobileTab.screen, project.id, project.crewIds) : null;
  if (!route) return <Redirect href="/account" />;
  return <Redirect href={route as never} />;
}

const styles = StyleSheet.create({
  noProject: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: 16, padding: 24 },
  noProjectMessage: { color: color.text, fontSize: 16, textAlign: 'center' },
  contactMessage: { color: color.textMuted, fontSize: 16, textAlign: 'center' },
  errorMessage: { color: '#991B1B', fontSize: 16, textAlign: 'center' },
});
