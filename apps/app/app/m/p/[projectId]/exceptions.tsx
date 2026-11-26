// MH-M19 Danh sách ngoại lệ
import { useEffect, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { EXCEPTION_STATUSES, EXCEPTION_STATUS_LABEL, SCREENS, TASK_ACTION_RULES, type ListView } from '@vinacon/shared';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useCmd, useQ } from '../../../../src/api/hooks';
import { useSession } from '../../../../src/session';
import { fmtDateTime } from '../../../../src/format';
import { exceptionRowsSchema, type ExceptionRow } from '../../../../src/exception-dto';
import { useRetainedListView } from '../../../../src/api/use-retained-list-view';
import { Button } from '../../../../src/ui/Button';
import { RetainedListTabs } from '../../../../src/ui/RetainedListTabs';
import { color, font } from '../../../../src/ui/theme';

const SCREEN = SCREENS.find((screen) => screen.code === 'MH-M19')!;
const decisionLabels = TASK_ACTION_RULES.find((action) => action.action === 'EXCEPTION_DECIDE')?.label.split(', ') ?? [];
const viewLabels: Record<ListView, string> = { OPEN: 'Cần xử lý', PROCESSED: 'Đã xử lý', ALL: 'Tất cả' };

export default function MobileExceptionsScreen() {
  const { projectId: rawProjectId, ids: rawIds } = useLocalSearchParams<{ projectId: string; ids?: string | string[] }>();
  const ids = Array.isArray(rawIds) ? rawIds[0] : rawIds;
  const projectId = Number(rawProjectId);
  const validProjectId = Number.isSafeInteger(projectId) && projectId > 0;
  const { me } = useSession();
  const project = me?.projects.find((item) => item.id === projectId);
  const canView = Boolean(project?.roles.some((role) => ['PROJECT_MANAGER', 'COORDINATOR', 'CREW_LEADER'].includes(role))) && me?.channel === 'MOBILE';
  const canDecide = Boolean(project?.roles.includes('PROJECT_MANAGER')) && me?.channel === 'MOBILE';
  const [view, setView] = useRetainedListView(`vinacon:list-view:exceptions:${projectId}:${me?.accountId ?? 0}:${ids ?? 'all'}`);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [decisionNote, setDecisionNote] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const exceptionsQuery = useQ('EXCEPTIONS', { projectId, view, ...(ids ? { ids } : {}) }, { enabled: validProjectId && canView });
  const exceptionCountsQuery = useQ('EXCEPTIONS', { projectId, view: 'ALL', ...(ids ? { ids } : {}) }, { enabled: validProjectId && canView });
  const parsedRows = exceptionRowsSchema.safeParse(exceptionsQuery.data);
  const rows = parsedRows.success ? parsedRows.data : [];
  const parsedCountRows = exceptionRowsSchema.safeParse(exceptionCountsQuery.data);
  const countRows = parsedCountRows.success ? parsedCountRows.data : [];
  const counts = {
    open: countRows.filter((row) => row.status === EXCEPTION_STATUSES[0]).length,
    processed: countRows.filter((row) => row.status !== EXCEPTION_STATUSES[0]).length,
    total: countRows.length,
  };
  const selected = rows.find((row) => row.id === selectedId) ?? null;
  const decide = useCmd('EXCEPTION_DECIDE', { invalidate: ['EXCEPTIONS', 'TASK', 'TASK_START_BLOCKERS', 'MY_CREW_TASKS'] });

  useEffect(() => {
    if (rows.length === 0) {
      setSelectedId(null);
      return;
    }
    if (selectedId === null || !rows.some((row) => row.id === selectedId)) setSelectedId(rows[0]!.id);
  }, [rows, selectedId]);

  async function confirmDecision(approve: boolean) {
    if (!selected || selected.status !== EXCEPTION_STATUSES[0] || (!approve && !decisionNote.trim())) return;
    try {
      await decide.mutateAsync({ exceptionId: selected.id, approve, ...(decisionNote.trim() ? { note: decisionNote.trim() } : {}) });
      setMessage(`Đã ghi quyết định cho Công việc ${selected.taskCode}.`);
      setSelectedId(null);
      setDecisionNote('');
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : 'Không thể ghi quyết định ngoại lệ.');
    }
  }

  if (!validProjectId) return <Text style={styles.state}>Không tìm thấy dự án.</Text>;
  if (!canView) return <Text style={styles.state}>Bạn không có quyền xem danh sách ngoại lệ của dự án này.</Text>;

  return (
    <View style={styles.page}>
      <View style={styles.header}>
        <Pressable accessibilityRole="button" accessibilityLabel="Quay lại" onPress={() => router.back()} style={styles.back}>
          <Text style={styles.backText}>‹</Text>
        </Pressable>
        <View style={styles.headerCopy}>
            <Text style={styles.title}>{SCREEN.name}</Text>
          <Text numberOfLines={1} style={styles.subtitle}>{project?.name ?? 'Dự án'}</Text>
        </View>
      </View>

      <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
        {message ? <Text accessibilityLiveRegion="polite" style={styles.message}>{message}</Text> : null}
        {exceptionsQuery.error ? <Text accessibilityRole="alert" style={styles.error}>{exceptionsQuery.error instanceof Error ? exceptionsQuery.error.message : 'Không tải được danh sách ngoại lệ.'}</Text> : null}
        {exceptionsQuery.isLoading ? <ActivityIndicator color={color.primary} /> : null}
        <RetainedListTabs value={view} counts={counts} labels={viewLabels} onChange={(next) => { setView(next); setSelectedId(null); setDecisionNote(''); }} />
        {!exceptionsQuery.isLoading && !exceptionsQuery.error && rows.length === 0 ? <View style={styles.emptyCard}>
            <Text style={styles.emptyTitle}>{view === 'OPEN' ? 'Không có ngoại lệ cần xử lý' : view === 'PROCESSED' ? 'Chưa có ngoại lệ đã xử lý' : 'Chưa có ngoại lệ'}</Text>
            <Text style={styles.muted}>{view === 'OPEN' ? 'Yêu cầu mới gửi của Tổ sẽ hiển thị tại đây.' : 'Các ngoại lệ trong dự án sẽ hiển thị tại đây.'}</Text>
        </View> : null}

          {rows.length > 0 ? <View style={styles.requestList}>
            {rows.map((row) => <ExceptionCard key={row.id} row={row} selected={row.id === selectedId} onPress={() => { setSelectedId(row.id); setDecisionNote(''); }} />)}
          </View> : null}
          {selected ? <View style={styles.detailCard}>
            <View style={styles.rowBetween}>
              <Text style={styles.code}>{selected.taskCode}</Text>
              <Text style={styles.status}>{EXCEPTION_STATUS_LABEL[selected.status]}</Text>
            </View>
            <Text style={styles.taskName}>{selected.taskName}</Text>
            <Text style={styles.muted}>{selected.areaCode} · {selected.areaName} · {selected.crewName}</Text>
            <Text style={styles.muted}>Người xin: {selected.requestedByName} · {fmtDateTime(selected.requestedAt)}</Text>
            <Info label="Lý do" value={selected.reason} />
            <Info label="Rủi ro" value={selected.risk} />
            <Info label="Biện pháp giảm thiểu" value={selected.mitigation} />
            {selected.status !== EXCEPTION_STATUSES[0] ? <View style={styles.section}>
              <Text style={styles.sectionTitle}>Thông tin xử lý</Text>
              <Info label="Người duyệt" value={selected.decidedByName ?? '—'} />
              <Info label="Thời điểm" value={selected.decidedAt || selected.closedAt ? fmtDateTime(selected.decidedAt ?? selected.closedAt!) : '—'} />
              <Info label="Ý kiến" value={selected.decisionNote || selected.closeReason || 'Không có ý kiến'} />
            </View> : null}
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>Điều kiện xin ngoại lệ</Text>
              {selected.items.length === 0 ? <Text style={styles.muted}>Không có điều kiện được ghi nhận.</Text> : selected.items.map((item, index) => <Text key={`${item.kind}-${item.refId}-${index}`} style={styles.body}>• {item.description}</Text>)}
            </View>
            <View style={styles.blockerBox}>
              <Text style={styles.sectionTitle}>Vẫn chặn, không miễn được</Text>
              {selected.stillBlocking.length === 0 ? <Text style={styles.muted}>Không còn điều kiện chặn nào khác.</Text> : selected.stillBlocking.map((blocker, index) => <Text key={`${blocker.kind}-${blocker.refId}-${index}`} style={styles.blockerText}>• {blocker.description}</Text>)}
            </View>
            {selected.status === EXCEPTION_STATUSES[0] && canDecide ? <View style={styles.field}>
              <Text style={styles.label}>Ý kiến quyết định</Text>
              <TextInput value={decisionNote} onChangeText={setDecisionNote} placeholder="Nhập ý kiến nếu cần" multiline maxLength={4000} style={styles.textArea} />
            </View> : null}
            {selected.status === EXCEPTION_STATUSES[0] && !canDecide ? <Text style={styles.muted}>Đang chờ Quản lý dự án xem xét.</Text> : null}
            <Button kind="secondary" label="Mở Công việc" onPress={() => router.push(`/m/tasks/${selected.taskId}` as never)} />
          </View> : null}
      </ScrollView>

      {canDecide && selected?.status === EXCEPTION_STATUSES[0] ? <View style={styles.bottomBar}>
          <Button kind="secondary" label={decisionLabels[1] ?? 'Không duyệt'} disabled={!decisionNote.trim() || decide.isPending} onPress={() => void confirmDecision(false)} />
          <Button label={decisionLabels[0] ?? 'Duyệt'} disabled={decide.isPending} onPress={() => void confirmDecision(true)} />
      </View> : null}
    </View>
  );
}

function ExceptionCard({ row, selected, onPress }: { row: ExceptionRow; selected: boolean; onPress(): void }) {
  return <Pressable accessibilityRole="button" accessibilityState={{ selected }} onPress={onPress} style={[styles.card, selected && styles.cardSelected, row.status !== EXCEPTION_STATUSES[0] && styles.processedRow]}>
      <Text style={styles.code}>{row.taskCode}</Text>
    <Text style={styles.taskName}>{row.taskName}</Text>
      <Text style={styles.muted}>{row.areaCode} · {row.areaName}</Text>
      <Text style={styles.muted}>Tổ: {row.crewName} · {EXCEPTION_STATUS_LABEL[row.status]}</Text>
      <Text style={styles.muted}>Điều kiện: {row.items.map((item) => item.description).join(' · ') || '—'}</Text>
      <Text style={styles.muted}>Người xin: {row.requestedByName} · {fmtDateTime(row.requestedAt)}</Text>
  </Pressable>;
}

function Info({ label, value }: { label: string; value: string }) {
  return <View style={styles.info}><Text style={styles.infoLabel}>{label}</Text><Text style={styles.body}>{value}</Text></View>;
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: color.bgMuted },
  header: { minHeight: 58, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 8, borderBottomWidth: 1, borderColor: color.border, backgroundColor: color.bg },
  back: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  backText: { color: color.text, fontSize: 30, lineHeight: 36 },
  headerCopy: { flex: 1, minWidth: 0, gap: 1 },
  title: { color: color.text, fontFamily: font.family, fontSize: 17, lineHeight: 24, fontWeight: '700' },
  subtitle: { color: color.textMuted, fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  scroll: { flex: 1 },
  content: { gap: 12, padding: 12, paddingBottom: 20 },
    requestList: { gap: 8 },
  card: { gap: 10, padding: 14, borderWidth: 1, borderColor: color.border, borderRadius: 12, backgroundColor: color.bg },
  processedRow: { opacity: 0.55 },
  cardSelected: { borderWidth: 2, borderColor: color.primary },
    detailCard: { gap: 12, padding: 14, borderRadius: 12, backgroundColor: color.bg },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  code: { color: color.textMuted, fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '700' },
  status: { color: '#1E40AF', fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '600' },
  taskName: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 23, fontWeight: '700' },
  info: { gap: 3 },
  infoLabel: { color: color.textMuted, fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  body: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  muted: { color: color.textMuted, fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  section: { gap: 6, paddingTop: 8, borderTopWidth: 1, borderColor: color.border },
  sectionTitle: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '700' },
  blockerBox: { gap: 6, padding: 10, borderRadius: 8, backgroundColor: '#FFFBEB' },
  blockerText: { color: '#92400E', fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  emptyCard: { gap: 8, alignItems: 'center', padding: 24, borderRadius: 12, backgroundColor: color.bg },
  emptyTitle: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '700' },
  bottomBar: { flexDirection: 'row', gap: 8, padding: 12, borderTopWidth: 1, borderColor: color.border, backgroundColor: color.bg },
  field: { gap: 6 },
  label: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '600' },
  textArea: { minHeight: 96, borderWidth: 1, borderColor: color.border, borderRadius: 8, padding: 12, color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 22, outlineWidth: 0 },
  empty: { color: color.textMuted, fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  message: { paddingHorizontal: 14, color: '#166534', fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  error: { paddingHorizontal: 14, color: '#991B1B', fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  state: { padding: 16, color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24 },
});
