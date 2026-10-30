// MH-M19 Duyệt ngoại lệ
import { useEffect, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { EXCEPTION_STATUSES, EXCEPTION_STATUS_LABEL, SCREENS, TASK_ACTION_RULES, type ExceptionStatus } from '@vinacon/shared';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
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
  const [status, setStatus] = useState<ExceptionStatus>(EXCEPTION_STATUSES[0]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [dialogMode, setDialogMode] = useState<boolean | null>(null);
  const [decisionNote, setDecisionNote] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const exceptionsQuery = useQ('EXCEPTIONS', { projectId, status }, { enabled: validProjectId && canDecide });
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

  function changeStatus(nextStatus: ExceptionStatus) {
    setStatus(nextStatus);
    setSelectedId(null);
    setMessage(null);
  }

  function openDecision(approve: boolean) {
    if (!selected || selected.status !== EXCEPTION_STATUSES[0]) return;
    setDecisionNote('');
    setDialogMode(approve);
  }

  async function confirmDecision() {
    if (!selected || dialogMode === null) return;
    try {
      await decide.mutateAsync({ exceptionId: selected.id, approve: dialogMode, ...(decisionNote.trim() ? { note: decisionNote.trim() } : {}) });
      setDialogMode(null);
      setMessage(`Đã ghi quyết định cho Công việc ${selected.taskCode}.`);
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
          <Text style={styles.title}>{SCREEN.name}</Text>
          <Text numberOfLines={1} style={styles.subtitle}>{project?.name ?? 'Dự án'}</Text>
        </View>
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filters}>
        {EXCEPTION_STATUSES.map((item) => <Pressable key={item} accessibilityRole="tab" accessibilityState={{ selected: status === item }} onPress={() => changeStatus(item)} style={[styles.filter, status === item && styles.filterSelected]}>
          <Text style={[styles.filterText, status === item && styles.filterTextSelected]}>{EXCEPTION_STATUS_LABEL[item]}</Text>
        </Pressable>)}
      </ScrollView>

      <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
        {message ? <Text accessibilityLiveRegion="polite" style={styles.message}>{message}</Text> : null}
        {exceptionsQuery.error ? <Text accessibilityRole="alert" style={styles.error}>{exceptionsQuery.error instanceof Error ? exceptionsQuery.error.message : 'Không tải được danh sách ngoại lệ.'}</Text> : null}
        {exceptionsQuery.isLoading ? <ActivityIndicator color={color.primary} /> : null}
        {!exceptionsQuery.isLoading && !exceptionsQuery.error && rows.length === 0 ? <View style={styles.emptyCard}>
          <Text style={styles.emptyTitle}>Không có yêu cầu ngoại lệ</Text>
          <Text style={styles.muted}>Yêu cầu ở trạng thái {EXCEPTION_STATUS_LABEL[status].toLocaleLowerCase('vi-VN')} sẽ hiển thị tại đây.</Text>
        </View> : null}

        {rows.map((row) => <ExceptionCard key={row.id} row={row} selected={row.id === selectedId} onPress={() => setSelectedId(row.id)} />)}
      </ScrollView>

      {selected?.status === EXCEPTION_STATUSES[0] ? <View style={styles.bottomBar}>
        <Button kind="secondary" label={decisionLabels[1] ?? 'Không duyệt'} onPress={() => openDecision(false)} />
        <Button label={decisionLabels[0] ?? 'Duyệt'} onPress={() => openDecision(true)} />
      </View> : null}

      <Modal transparent visible={dialogMode !== null} animationType="fade" onRequestClose={() => setDialogMode(null)}>
        <View style={styles.overlay}>
          <View style={styles.dialog}>
            <Text style={styles.dialogTitle}>{dialogMode ? 'Duyệt yêu cầu ngoại lệ?' : 'Không duyệt yêu cầu ngoại lệ?'}</Text>
            <Text style={styles.body}>{selected ? `${selected.taskCode} · ${selected.taskName}. ${dialogMode ? 'Điều kiện được duyệt sẽ được miễn; các điều kiện khác vẫn chặn việc bắt đầu.' : 'Các điều kiện vẫn chặn việc bắt đầu.'}` : ''}</Text>
            <View style={styles.field}>
              <Text style={styles.label}>{dialogMode ? 'Ý kiến (không bắt buộc)' : 'Ý kiến khi Không duyệt *'}</Text>
              <TextInput value={decisionNote} onChangeText={setDecisionNote} placeholder={dialogMode ? 'Nhập ý kiến nếu cần' : 'Nêu lý do Không duyệt'} multiline maxLength={4000} style={styles.textArea} />
            </View>
            {message && dialogMode !== null ? <Text accessibilityRole="alert" style={styles.error}>{message}</Text> : null}
            <View style={styles.dialogActions}>
              <Button kind="secondary" label="Quay lại" onPress={() => setDialogMode(null)} />
              <Button label="Xác nhận" disabled={dialogMode === false && !decisionNote.trim() || decide.isPending} onPress={() => void confirmDecision()} />
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

function ExceptionCard({ row, selected, onPress }: { row: ExceptionRow; selected: boolean; onPress(): void }) {
  return <Pressable accessibilityRole="button" accessibilityState={{ selected }} onPress={onPress} style={[styles.card, selected && styles.cardSelected]}>
    <View style={styles.rowBetween}>
      <Text style={styles.code}>{row.taskCode}</Text>
      <Text style={styles.status}>{EXCEPTION_STATUS_LABEL[row.status]}</Text>
    </View>
    <Text style={styles.taskName}>{row.taskName}</Text>
    <Text style={styles.muted}>{row.areaCode} · {row.areaName} · {row.crewName}</Text>
    <Text style={styles.muted}>Người gửi: {row.requestedByName} · {fmtDateTime(row.requestedAt)}</Text>
    <Info label="Lý do" value={row.reason} />
    <Info label="Rủi ro" value={row.risk} />
    <Info label="Biện pháp giảm thiểu" value={row.mitigation} />
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>Điều kiện xin ngoại lệ</Text>
      {row.items.length === 0 ? <Text style={styles.muted}>Không có điều kiện được ghi nhận.</Text> : row.items.map((item, index) => <Text key={`${item.kind}-${item.refId}-${index}`} style={styles.body}>• {item.description}</Text>)}
    </View>
    <View style={styles.blockerBox}>
      <Text style={styles.sectionTitle}>Vẫn chặn, không miễn được</Text>
      {row.stillBlocking.length === 0 ? <Text style={styles.muted}>Không còn điều kiện chặn nào khác.</Text> : row.stillBlocking.map((blocker, index) => <Text key={`${blocker.kind}-${blocker.refId}-${index}`} style={styles.blockerText}>• {blocker.description}</Text>)}
    </View>
    {row.status !== EXCEPTION_STATUSES[0] ? <View style={styles.decisionInfo}>
      <Info label="Người quyết định" value={row.decidedByName ?? '—'} />
      <Info label="Thời điểm" value={row.decidedAt ? fmtDateTime(row.decidedAt) : '—'} />
      <Info label="Ý kiến" value={row.decisionNote || 'Không có ý kiến'} />
    </View> : null}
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
  subtitle: { color: color.textMuted, fontFamily: font.family, fontSize: 13, lineHeight: 18 },
  filters: { gap: 8, padding: 12, paddingRight: 20 },
  filter: { minHeight: 36, justifyContent: 'center', paddingHorizontal: 12, borderWidth: 1, borderColor: color.border, borderRadius: 18, backgroundColor: color.bg },
  filterSelected: { borderColor: color.primary, backgroundColor: color.primaryLight },
  filterText: { color: color.textMuted, fontFamily: font.family, fontSize: 13, lineHeight: 18 },
  filterTextSelected: { color: color.primary, fontWeight: '700' },
  scroll: { flex: 1 },
  content: { gap: 12, padding: 12, paddingBottom: 20 },
  card: { gap: 10, padding: 14, borderWidth: 1, borderColor: color.border, borderRadius: 12, backgroundColor: color.bg },
  cardSelected: { borderWidth: 2, borderColor: color.primary },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  code: { color: color.textMuted, fontFamily: font.family, fontSize: 13, lineHeight: 19, fontWeight: '700' },
  status: { color: '#1E40AF', fontFamily: font.family, fontSize: 12, lineHeight: 18, fontWeight: '600' },
  taskName: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 23, fontWeight: '700' },
  info: { gap: 3 },
  infoLabel: { color: color.textMuted, fontFamily: font.family, fontSize: 12, lineHeight: 17 },
  body: { color: color.text, fontFamily: font.family, fontSize: 14, lineHeight: 21 },
  muted: { color: color.textMuted, fontFamily: font.family, fontSize: 13, lineHeight: 19 },
  section: { gap: 6, paddingTop: 8, borderTopWidth: 1, borderColor: color.border },
  sectionTitle: { color: color.text, fontFamily: font.family, fontSize: 14, lineHeight: 20, fontWeight: '700' },
  blockerBox: { gap: 6, padding: 10, borderRadius: 8, backgroundColor: '#FFFBEB' },
  blockerText: { color: '#92400E', fontFamily: font.family, fontSize: 13, lineHeight: 19 },
  decisionInfo: { gap: 8, paddingTop: 8, borderTopWidth: 1, borderColor: color.border },
  emptyCard: { gap: 8, alignItems: 'center', padding: 24, borderRadius: 12, backgroundColor: color.bg },
  emptyTitle: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '700' },
  bottomBar: { flexDirection: 'row', gap: 8, padding: 12, borderTopWidth: 1, borderColor: color.border, backgroundColor: color.bg },
  field: { gap: 6 },
  label: { color: color.text, fontFamily: font.family, fontSize: 13, lineHeight: 19, fontWeight: '600' },
  textArea: { minHeight: 96, borderWidth: 1, borderColor: color.border, borderRadius: 8, padding: 12, color: color.text, fontFamily: font.family, fontSize: 15, lineHeight: 22, outlineWidth: 0 },
  overlay: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 16, backgroundColor: color.overlay },
  dialog: { width: '100%', maxWidth: 440, gap: 14, padding: 18, borderRadius: 12, backgroundColor: color.bg },
  dialogTitle: { color: color.text, fontFamily: font.family, fontSize: 18, lineHeight: 26, fontWeight: '700' },
  dialogActions: { flexDirection: 'row', justifyContent: 'flex-end', flexWrap: 'wrap', gap: 8 },
  empty: { color: color.textMuted, fontFamily: font.family, fontSize: 14, lineHeight: 21 },
  message: { paddingHorizontal: 14, color: '#166534', fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  error: { paddingHorizontal: 14, color: '#991B1B', fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  state: { padding: 16, color: color.text, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
});
