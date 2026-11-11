// MH-M19 Duyệt ngoại lệ
import { useEffect, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { EXCEPTION_STATUSES, EXCEPTION_STATUS_LABEL, SCREENS, TASK_ACTION_RULES } from '@vinacon/shared';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useCmd, useQ } from '../../../../src/api/hooks';
import { useSession } from '../../../../src/session';
import { fmtDateTime } from '../../../../src/format';
import { exceptionRowsSchema, type ExceptionRow } from '../../../../src/exception-dto';
import { Button } from '../../../../src/ui/Button';
import { color, font } from '../../../../src/ui/theme';

const SCREEN = SCREENS.find((screen) => screen.code === 'MH-M19')!;
const decisionLabels = TASK_ACTION_RULES.find((action) => action.action === 'EXCEPTION_DECIDE')?.label.split(', ') ?? [];

export default function MobileExceptionsScreen() {
  const { projectId: rawProjectId } = useLocalSearchParams<{ projectId: string }>();
  const projectId = Number(rawProjectId);
  const validProjectId = Number.isSafeInteger(projectId) && projectId > 0;
  const { me } = useSession();
  const project = me?.projects.find((item) => item.id === projectId);
  const canDecide = Boolean(project?.roles.includes('PROJECT_MANAGER')) && me?.channel === 'MOBILE';
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [decisionNote, setDecisionNote] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const exceptionsQuery = useQ('EXCEPTIONS', { projectId, status: EXCEPTION_STATUSES[0] }, { enabled: validProjectId && canDecide });
  const parsedRows = exceptionRowsSchema.safeParse(exceptionsQuery.data);
  const rows = parsedRows.success ? parsedRows.data : [];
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
  if (!canDecide) return <Text style={styles.state}>Màn hình này dành cho Quản lý dự án trên Mobile.</Text>;

  return (
    <View style={styles.page}>
      <View style={styles.header}>
        <Pressable accessibilityRole="button" accessibilityLabel="Quay lại" onPress={() => router.back()} style={styles.back}>
          <Text style={styles.backText}>‹</Text>
        </Pressable>
        <View style={styles.headerCopy}>
            <Text style={styles.title}>Ngoại lệ chờ duyệt</Text>
          <Text numberOfLines={1} style={styles.subtitle}>{project?.name ?? 'Dự án'}</Text>
        </View>
      </View>

      <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
        {message ? <Text accessibilityLiveRegion="polite" style={styles.message}>{message}</Text> : null}
        {exceptionsQuery.error ? <Text accessibilityRole="alert" style={styles.error}>{exceptionsQuery.error instanceof Error ? exceptionsQuery.error.message : 'Không tải được danh sách ngoại lệ.'}</Text> : null}
        {exceptionsQuery.isLoading ? <ActivityIndicator color={color.primary} /> : null}
        {!exceptionsQuery.isLoading && !exceptionsQuery.error && rows.length === 0 ? <View style={styles.emptyCard}>
            <Text style={styles.emptyTitle}>Không có yêu cầu ngoại lệ chờ duyệt</Text>
            <Text style={styles.muted}>Yêu cầu mới gửi của Tổ sẽ hiển thị tại đây.</Text>
        </View> : null}

          {rows.length > 1 ? <View style={styles.requestList}>
            {rows.map((row) => <ExceptionCard key={row.id} row={row} selected={row.id === selectedId} onPress={() => { setSelectedId(row.id); setDecisionNote(''); }} />)}
          </View> : null}
          {selected ? <View style={styles.detailCard}>
            <View style={styles.rowBetween}>
              <Text style={styles.code}>{selected.taskCode}</Text>
              <Text style={styles.status}>{EXCEPTION_STATUS_LABEL[selected.status]}</Text>
            </View>
            <Text style={styles.taskName}>{selected.taskName}</Text>
            <Text style={styles.muted}>{selected.areaCode} · {selected.areaName} · {selected.crewName}</Text>
            <Text style={styles.muted}>Người gửi: {selected.requestedByName} · {fmtDateTime(selected.requestedAt)}</Text>
            <Info label="Lý do" value={selected.reason} />
            <Info label="Rủi ro" value={selected.risk} />
            <Info label="Biện pháp giảm thiểu" value={selected.mitigation} />
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>Điều kiện xin ngoại lệ</Text>
              {selected.items.length === 0 ? <Text style={styles.muted}>Không có điều kiện được ghi nhận.</Text> : selected.items.map((item, index) => <Text key={`${item.kind}-${item.refId}-${index}`} style={styles.body}>• {item.description}</Text>)}
            </View>
            <View style={styles.blockerBox}>
              <Text style={styles.sectionTitle}>Vẫn chặn, không miễn được</Text>
              {selected.stillBlocking.length === 0 ? <Text style={styles.muted}>Không còn điều kiện chặn nào khác.</Text> : selected.stillBlocking.map((blocker, index) => <Text key={`${blocker.kind}-${blocker.refId}-${index}`} style={styles.blockerText}>• {blocker.description}</Text>)}
            </View>
            <View style={styles.field}>
              <Text style={styles.label}>Ý kiến quyết định</Text>
              <TextInput value={decisionNote} onChangeText={setDecisionNote} placeholder="Nhập ý kiến nếu cần" multiline maxLength={4000} style={styles.textArea} />
            </View>
          </View> : null}
      </ScrollView>

      {selected?.status === EXCEPTION_STATUSES[0] ? <View style={styles.bottomBar}>
          <Button kind="secondary" label={decisionLabels[1] ?? 'Không duyệt'} disabled={!decisionNote.trim() || decide.isPending} onPress={() => void confirmDecision(false)} />
          <Button label={decisionLabels[0] ?? 'Duyệt'} disabled={decide.isPending} onPress={() => void confirmDecision(true)} />
      </View> : null}
    </View>
  );
}

function ExceptionCard({ row, selected, onPress }: { row: ExceptionRow; selected: boolean; onPress(): void }) {
  return <Pressable accessibilityRole="button" accessibilityState={{ selected }} onPress={onPress} style={[styles.card, selected && styles.cardSelected]}>
      <Text style={styles.code}>{row.taskCode}</Text>
    <Text style={styles.taskName}>{row.taskName}</Text>
      <Text style={styles.muted}>{row.areaCode} · {row.areaName}</Text>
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
