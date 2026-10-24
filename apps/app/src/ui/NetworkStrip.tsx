import { useEffect, useState } from 'react';
import { AppState, Pressable, StyleSheet, Text } from 'react-native';
import NetInfo, { useNetInfo } from '@react-native-community/netinfo';
import { router } from 'expo-router';
import { useSession } from '../session';
import { readOutbox } from '../offline/queue';
import { countPendingOutboxItems } from '../offline/queue-state';
import { color } from './theme';

export function NetworkStrip() {
  const netInfo = useNetInfo();
  const { me } = useSession();
  const [pendingCount, setPendingCount] = useState(0);

  useEffect(() => {
    if (!me) return;
    let active = true;
    const refresh = async () => {
      const queue = await readOutbox(me.accountId);
        if (active) setPendingCount(countPendingOutboxItems(queue));
    };
    void refresh();
    const timer = setInterval(() => void refresh(), 60_000);
    const subscription = AppState.addEventListener('change', (state) => { if (state === 'active') void refresh(); });
    return () => { active = false; clearInterval(timer); subscription.remove(); };
  }, [me]);

  const connected = netInfo.isConnected !== false && netInfo.isInternetReachable !== false;
  if (connected && pendingCount === 0) return null;
  return (
    <Pressable onPress={() => router.push('/m/outbox')} style={[styles.strip, connected ? styles.waiting : styles.offline]}>
      <Text style={styles.text}>{connected ? 'Đã kết nối' : 'Mất kết nối'} · {pendingCount} mục chờ gửi</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({ strip: { minHeight: 36, alignItems: 'center', justifyContent: 'center' }, waiting: { backgroundColor: '#FEF3C7' }, offline: { backgroundColor: '#FEE2E2' }, text: { color: color.text, fontSize: 13, fontWeight: '600' } });
