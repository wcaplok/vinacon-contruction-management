// MH-M20 Mục chờ gửi
import { useEffect, useState } from 'react';
import { AppState, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { PROGRESS_STEPS, PROGRESS_STEP_LABEL, SCREENS } from '@vinacon/shared';
import { useNetInfo } from '@react-native-community/netinfo';
import { useSession } from '../../src/session';
import { readOutbox, subscribeOutbox, type OutboxItem } from '../../src/offline/queue';
import type { OutboxStatus } from '../../src/offline/queue-state';
import { fmtDateTime } from '../../src/format';
import { color, font } from '../../src/ui/theme';

export const SCREEN = SCREENS.find((screen) => screen.code === 'MH-M20')!;

export default function OutboxScreen() {
  const { me, selectedProjectId } = useSession();
  const netInfo = useNetInfo();
  const connected = netInfo.isConnected !== false && netInfo.isInternetReachable !== false;
  const project = me?.projects.find((item) => item.id === selectedProjectId);
  const [items, setItems] = useState<OutboxItem[]>([]);

  useEffect(() => {
    if (!me) return;
    let active = true;
    const refresh = async () => {
      const result = await readOutbox(me.accountId);
      if (active) setItems(result.sort((left, right) => left.createdAt.localeCompare(right.createdAt)));
    };
    void refresh();
    const unsubscribe = subscribeOutbox((accountId) => { if (accountId === me.accountId) void refresh(); });
    const appState = AppState.addEventListener('change', (state) => { if (state === 'active') void refresh(); });
    return () => { active = false; unsubscribe(); appState.remove(); };
  }, [me]);

  const pending = items.filter((item) => item.status === 'PENDING' || item.status === 'SENDING');
  const notApplied = items.filter((item) => item.status === 'NOT_APPLIED');
  const failed = items.filter((item) => item.status === 'FAILED');
  const sending = pending.some((item) => item.status === 'SENDING');
  const retrying = pending.some((item) => item.status === 'PENDING' && item.attempts > 0);
  const banner = notApplied.length > 0
    ? { text: `${notApplied.length} mục không áp dụng được`, style: styles.bannerError, textStyle: styles.bannerErrorText }
    : !connected
      ? { text: `Mất kết nối · ${pending.length} mục chờ gửi`, style: styles.bannerOffline, textStyle: styles.bannerOfflineText }
      : pending.length > 0
        ? { text: sending ? `Đang gửi · ${pending.length} mục chờ gửi`
          : retrying ? `Chờ gửi lại · ${pending.length} mục` : `Chờ gửi · ${pending.length} mục`,
        style: styles.bannerSending, textStyle: styles.bannerSendingText }
        : { text: 'Đã kết nối · Không còn mục chờ gửi', style: styles.bannerSending, textStyle: styles.bannerSendingText };

  return (
    <View style={styles.page}>
      <View style={styles.header}>
        <Pressable accessibilityRole="button" accessibilityLabel="Quay lại" onPress={() => router.back()} style={styles.back}>
          <Text style={styles.backText}>‹</Text>
        </Pressable>
        <View style={styles.headerCopy}>
            <Text style={styles.headerTitle}>{SCREEN.name}</Text>
          <Text numberOfLines={1} style={styles.projectName}>{project ? `${project.code} ${project.name}` : 'VINACON'}</Text>
        </View>
      </View>
      <View style={[styles.banner, banner.style]}>
        <Text style={[styles.bannerText, banner.textStyle]}>{banner.text}</Text>
        <Text style={[styles.bannerText, banner.textStyle]}>Xem ›</Text>
      </View>
      <ScrollView contentContainerStyle={styles.content}>
        {pending.map((item) => <OutboxCard key={item.id} item={item} />)}
        {notApplied.map((item) => <OutboxCard key={item.id} item={item} />)}
        {failed.map((item) => <OutboxCard key={item.id} item={item} />)}
        {items.length === 0 ? <View style={styles.emptyCard}><Text style={styles.empty}>Không có mục chờ gửi.</Text></View> : null}
        {pending.length > 0 ? <Text style={styles.note}>Các mục tự gửi khi có kết nối, theo đúng thứ tự đã ghi.</Text> : null}
        {notApplied.length > 0 ? <Text style={styles.note}>Bạn và Điều phối viên phụ trách đã nhận thông báo. Trạng thái Công việc giữ nguyên; dữ liệu vẫn được lưu để truy vết.</Text> : null}
        {failed.length > 0 ? <Text style={styles.note}>Mục gửi lỗi cần được kiểm tra. Dữ liệu vẫn được giữ trên thiết bị.</Text> : null}
      </ScrollView>
    </View>
  );
}

function OutboxCard({ item }: { item: OutboxItem }) {
  const recordedAt = typeof item.input.deviceTime === 'string' ? fmtDateTime(item.input.deviceTime) : fmtDateTime(item.createdAt);
  const step = typeof item.input.step === 'string' && PROGRESS_STEPS.includes(item.input.step as (typeof PROGRESS_STEPS)[number])
    ? PROGRESS_STEP_LABEL[item.input.step as (typeof PROGRESS_STEPS)[number]]
    : null;
  const quantity = typeof item.input.quantityToday === 'number'
    ? ` · ${new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 }).format(item.input.quantityToday)}`
    : '';
  const statusLabel: Record<OutboxStatus, string> = {
    PENDING: 'Chờ gửi',
    SENDING: 'Đang gửi',
    NOT_APPLIED: 'Không áp dụng được',
    FAILED: 'Gửi lỗi',
  };
  const tone = item.status === 'NOT_APPLIED' ? styles.statusError : item.status === 'FAILED' ? styles.statusFailed : styles.statusWaiting;
  const detail = item.status === 'NOT_APPLIED'
    ? `Ghi trên máy ${recordedAt}. Khi máy chủ nhận, ${item.lastError ?? 'dữ liệu không còn áp dụng được'}. Dữ liệu vẫn được lưu để truy vết.`
    : item.status === 'FAILED'
      ? `${item.lastError ?? 'Không gửi được dữ liệu.'} · ghi trên máy ${recordedAt}`
      : item.status === 'PENDING' && item.lastError
        ? `${item.lastError}${item.nextAttemptAt ? ` · thử lại sau ${fmtDateTime(item.nextAttemptAt)}` : ''}`
      : `${step ? `${step} · ` : ''}ghi trên máy ${recordedAt}${quantity}`;

  return (
    <View style={styles.card}>
      <View style={styles.cardTop}><Text style={[styles.status, tone]}>{statusLabel[item.status]}</Text></View>
      <Text style={styles.cardTitle}>{item.label}</Text>
      <Text style={styles.cardDetail}>{detail}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: color.bg },
  header: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, borderBottomWidth: 1, borderColor: color.border, backgroundColor: color.bg },
  back: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  backText: { color: color.text, fontFamily: font.family, fontSize: 30, lineHeight: 36 },
  headerCopy: { flex: 1, minWidth: 0 },
  headerTitle: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '600' },
  projectName: { color: color.textMuted, fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  banner: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingHorizontal: 16, paddingVertical: 8 },
  bannerOffline: { backgroundColor: '#FEF3C7' },
  bannerSending: { backgroundColor: '#DBEAFE' },
  bannerError: { backgroundColor: '#FEE2E2' },
  bannerText: { fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '500' },
  bannerOfflineText: { color: '#854D0E' },
  bannerSendingText: { color: '#1E40AF' },
  bannerErrorText: { color: '#991B1B' },
  content: { flexGrow: 1, gap: 12, padding: 16, backgroundColor: color.bgMuted },
  card: { gap: 4, padding: 16, borderRadius: 12, backgroundColor: color.bg },
  cardTop: { flexDirection: 'row', alignItems: 'center' },
  status: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12, fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '500' },
  statusWaiting: { color: '#9A3412', backgroundColor: '#FFEDD5' },
  statusError: { color: '#991B1B', backgroundColor: '#FEE2E2' },
  statusFailed: { color: '#92400E', backgroundColor: '#FEF3C7' },
  cardTitle: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '600' },
  cardDetail: { color: color.textMuted, fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  note: { color: color.textMuted, fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  emptyCard: { minHeight: 88, justifyContent: 'center', padding: 16, borderRadius: 12, backgroundColor: color.bg },
  empty: { color: color.textMuted, fontFamily: font.family, fontSize: 16, lineHeight: 24 },
});
