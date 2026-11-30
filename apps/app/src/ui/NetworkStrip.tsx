import { useEffect, useState } from 'react';
import { AppState, Pressable, StyleSheet, Text } from 'react-native';
import NetInfo, { useNetInfo } from '@react-native-community/netinfo';
import { router } from 'expo-router';
import { useSession } from '../session';
import { readOutbox, subscribeOutbox, type OutboxItem } from '../offline/queue';

export function NetworkStrip() {
  const netInfo = useNetInfo();
  const { me } = useSession();
  const [items, setItems] = useState<OutboxItem[]>([]);

  useEffect(() => {
    if (!me) return;
    let active = true;
    const refresh = async () => {
      const queue = await readOutbox(me.accountId);
      if (active) setItems(queue);
    };
    void refresh();
    const timer = setInterval(() => void refresh(), 60_000);
    const subscription = AppState.addEventListener('change', (state) => { if (state === 'active') void refresh(); });
    const unsubscribe = subscribeOutbox((accountId) => { if (accountId === me.accountId) void refresh(); });
    return () => { active = false; clearInterval(timer); subscription.remove(); unsubscribe(); };
  }, [me]);

  const connected = netInfo.isConnected !== false && netInfo.isInternetReachable !== false;
  const pending = items.filter((item) => item.status === 'PENDING' || item.status === 'SENDING').length;
  const sending = items.some((item) => item.status === 'SENDING');
  const retrying = items.some((item) => item.status === 'PENDING' && item.attempts > 0);
  const attention = items.filter((item) => item.status === 'NOT_APPLIED' || item.status === 'FAILED').length;
  const notApplied = items.filter((item) => item.status === 'NOT_APPLIED').length;
  if (connected && pending === 0 && attention === 0) return null;
  const tone = attention > 0 ? styles.attention : !connected ? styles.offline : styles.sending;
  const message = attention > 0
    ? notApplied > 0 ? `${notApplied} mục không áp dụng được` : `${attention} mục gửi lỗi`
    : !connected ? `Mất kết nối · ${pending} mục chờ gửi`
      : sending ? `Đang gửi · ${pending} mục chờ gửi`
        : retrying ? `Chờ gửi lại · ${pending} mục` : `Chờ gửi · ${pending} mục`;
  return (
    <Pressable onPress={() => router.push('/m/outbox')} style={[styles.strip, tone]}>
      <Text style={[styles.text, styles.message, attention > 0 && styles.attentionText, connected && attention === 0 && styles.sendingText]}>{message}</Text>
      <Text style={[styles.text, attention > 0 && styles.attentionText, connected && attention === 0 && styles.sendingText]}>Xem ›</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  strip: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingHorizontal: 16, paddingVertical: 8 },
  offline: { backgroundColor: '#FEF3C7' },
  sending: { backgroundColor: '#DBEAFE' },
  attention: { backgroundColor: '#FEE2E2' },
  text: { color: '#854D0E', fontSize: 16, lineHeight: 24, fontWeight: '500' },
  message: { flex: 1, minWidth: 0 },
  sendingText: { color: '#1E40AF' },
  attentionText: { color: '#991B1B' },
});
