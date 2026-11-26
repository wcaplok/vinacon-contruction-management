// MH-W18 Danh sách ngoại lệ
import { useEffect, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { EXCEPTION_STATUSES, EXCEPTION_STATUS_LABEL, SCREENS, TASK_ACTION_RULES, type ListView } from '@vinacon/shared';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { useCmd, useQ } from '../../../../src/api/hooks';
import { useSession } from '../../../../src/session';
import { fmtDateTime } from '../../../../src/format';
import { exceptionRowsSchema, type ExceptionRow } from '../../../../src/exception-dto';
import { useRetainedListView } from '../../../../src/api/use-retained-list-view';
import { Button } from '../../../../src/ui/Button';
import { DataTable, type DataColumn } from '../../../../src/ui/DataTable';
import { RetainedListTabs } from '../../../../src/ui/RetainedListTabs';
import { color, font } from '../../../../src/ui/theme';

const SCREEN = SCREENS.find((screen) => screen.code === 'MH-W18')!;
const decisionLabels = TASK_ACTION_RULES.find((action) => action.action === 'EXCEPTION_DECIDE')?.label.split(', ') ?? [];
const viewLabels: Record<ListView, string> = { OPEN: 'Cần xử lý', PROCESSED: 'Đã xử lý', ALL: 'Tất cả' };

export default function WebExceptionsScreen() {
  const { projectId: rawProjectId, ids: rawIds } = useLocalSearchParams<{ projectId: string; ids?: string | string[] }>();
  const projectId = Number(rawProjectId);
  const idsParam = Array.isArray(rawIds) ? rawIds[0] : rawIds;
  const ids = idsParam?.trim() || undefined;
  const validProjectId = Number.isSafeInteger(projectId) && projectId > 0;
  const { width } = useWindowDimensions();
  const narrow = width < 1200;
  const { me } = useSession();
  const project = me?.projects.find((item) => item.id === projectId);
  const canView = Boolean(project?.roles.some((role) => ['PROJECT_MANAGER', 'COORDINATOR'].includes(role))) && me?.channel === 'WEB';
  const canDecide = Boolean(project?.roles.includes('PROJECT_MANAGER')) && me?.channel === 'WEB';
  const [view, setView] = useRetainedListView(`vinacon:list-view:exceptions:${projectId}:${me?.accountId ?? 0}:${ids ?? 'list'}`);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [dialogMode, setDialogMode] = useState<boolean | null>(null);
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

  const columns: DataColumn<ExceptionRow>[] = [
    { key: 'task', label: 'Công việc', width: 190, render: (row) => <Text numberOfLines={2} style={styles.cell}>{row.taskCode} · {row.taskName}</Text> },
    { key: 'crew', label: 'Tổ', width: 110, render: (row) => <Text numberOfLines={2} style={styles.cell}>{row.crewName}</Text> },
    { key: 'conditions', label: 'Điều kiện xin miễn', width: 220, render: (row) => <Text numberOfLines={3} style={styles.cell}>{row.items.map((item) => item.description).join(' · ') || '—'}</Text> },
    { key: 'requester', label: 'Người xin', width: 120, render: (row) => <Text numberOfLines={2} style={styles.cell}>{row.requestedByName}</Text> },
    { key: 'requestedAt', label: 'Thời điểm xin', width: 145, render: (row) => <Text style={styles.cell}>{fmtDateTime(row.requestedAt)}</Text> },
    { key: 'status', label: 'Trạng thái', width: 100, render: (row) => <Text style={styles.status}>{EXCEPTION_STATUS_LABEL[row.status]}</Text> },
  ];

  if (!validProjectId) return <Text style={styles.state}>Không tìm thấy dự án.</Text>;
  if (!canView) return <Text style={styles.state}>Bạn không có quyền xem danh sách ngoại lệ của dự án này.</Text>;

  return (
    <ScrollView contentContainerStyle={styles.page}>
      <Text style={styles.title}>{SCREEN.name}</Text>
      {message ? <Text accessibilityLiveRegion="polite" style={styles.message}>{message}</Text> : null}
      {exceptionsQuery.error ? <Text accessibilityRole="alert" style={styles.error}>{exceptionsQuery.error instanceof Error ? exceptionsQuery.error.message : 'Không tải được danh sách ngoại lệ.'}</Text> : null}
      {exceptionsQuery.isLoading ? <ActivityIndicator color={color.primary} /> : null}

      <View style={[styles.layout, narrow && styles.layoutNarrow]}>
        <View style={[styles.listPanel, narrow && styles.panelNarrow]}>
          <RetainedListTabs value={view} counts={counts} labels={viewLabels} onChange={(next) => { setView(next); setSelectedId(null); setMessage(null); }} />
          <DataTable
            columns={columns}
            rows={rows}
            tableWidth={885}
            getRowKey={(row) => row.id}
            getRowBackgroundColor={(row) => row.id === selectedId ? '#EFF6FF' : undefined}
            getRowOpacity={(row) => row.status === EXCEPTION_STATUSES[0] ? 1 : 0.55}
            onRowPress={(row) => { setSelectedId(row.id); setMessage(null); }}
            emptyLabel={view === 'OPEN' ? 'Không có ngoại lệ cần xử lý.' : view === 'PROCESSED' ? 'Chưa có ngoại lệ đã xử lý.' : 'Chưa có ngoại lệ.'}
          />
        </View>

        <View style={[styles.detailPanel, narrow && styles.panelNarrow]}>
          {selected ? <>
            <View style={styles.detailHeader}>
              <Text style={styles.statusPill}>{EXCEPTION_STATUS_LABEL[selected.status]}</Text>
              <Text style={styles.requestedAt}>Gửi lúc {fmtDateTime(selected.requestedAt)}</Text>
            </View>
            <Text style={styles.taskName}>{selected.taskCode} · {selected.taskName}</Text>
            <View style={styles.summaryCard}>
              <Info label="Khu vực" value={`${selected.areaCode} · ${selected.areaName}`} />
              <Info label="Tổ" value={selected.crewName} />
              <Info label="Người gửi" value={selected.requestedByName} />
              <Info label="Lý do" value={selected.reason} />
              <Info label="Rủi ro" value={selected.risk} />
              <Info label="Biện pháp giảm thiểu" value={selected.mitigation} />
            </View>

            <View style={styles.card}>
              <Text style={styles.sectionTitle}>Điều kiện được xin ngoại lệ</Text>
              {selected.items.length === 0 ? <Text style={styles.muted}>Không có điều kiện được ghi nhận.</Text> : selected.items.map((item, index) => <Text key={`${item.kind}-${item.refId}-${index}`} style={styles.body}>• {item.description}</Text>)}
            </View>

            <View style={styles.blockerCard}>
              <Text style={styles.sectionTitle}>Vẫn chặn, không miễn được</Text>
              {selected.stillBlocking.length === 0 ? <Text style={styles.muted}>Không còn điều kiện chặn nào khác.</Text> : selected.stillBlocking.map((blocker, index) => <Text key={`${blocker.kind}-${blocker.refId}-${index}`} style={styles.blockerText}>• {blocker.description}</Text>)}
            </View>

            {selected.status === EXCEPTION_STATUSES[0] && canDecide ? <View style={styles.actions}>
              <Button kind="secondary" label={decisionLabels[1] ?? 'Không duyệt'} onPress={() => openDecision(false)} />
              <Button label={decisionLabels[0] ?? 'Duyệt'} onPress={() => openDecision(true)} />
            </View> : selected.status !== EXCEPTION_STATUSES[0] ? <View style={styles.summaryCard}>
              <Info label="Người quyết định" value={selected.decidedByName ?? '—'} />
              <Info label="Thời điểm" value={selected.decidedAt || selected.closedAt ? fmtDateTime(selected.decidedAt ?? selected.closedAt!) : '—'} />
              <Info label="Ý kiến" value={selected.decisionNote || selected.closeReason || 'Không có ý kiến'} />
            </View> : <Text style={styles.muted}>Đang chờ Quản lý dự án xem xét.</Text>}
            <Button kind="secondary" size="compact" label="Mở Công việc" onPress={() => router.push(`/web/p/${projectId}/tasks/${selected.taskId}` as never)} />
          </> : <View style={styles.emptyDetail}>
            <Text style={styles.panelTitle}>Chọn một yêu cầu</Text>
            <Text style={styles.muted}>Thông tin và quyết định sẽ hiển thị tại đây.</Text>
          </View>}
        </View>
      </View>

      <Modal transparent visible={dialogMode !== null} animationType="fade" onRequestClose={() => setDialogMode(null)}>
        <View style={styles.overlay}>
          <View style={styles.dialog}>
            <Text style={styles.dialogTitle}>{dialogMode ? 'Duyệt yêu cầu ngoại lệ?' : 'Không duyệt yêu cầu ngoại lệ?'}</Text>
            <Text style={styles.muted}>{selected ? `${selected.taskCode} · ${selected.taskName}. ${dialogMode ? 'Các điều kiện được duyệt sẽ được miễn; những điều kiện khác vẫn chặn việc bắt đầu.' : 'Yêu cầu bị từ chối và các điều kiện vẫn chặn việc bắt đầu.'}` : ''}</Text>
            <View style={styles.field}>
              <Text style={styles.label}>{dialogMode ? 'Ý kiến (không bắt buộc)' : 'Ý kiến khi Không duyệt *'}</Text>
              <TextInput value={decisionNote} onChangeText={setDecisionNote} placeholder={dialogMode ? 'Nhập ý kiến nếu cần' : 'Nêu lý do Không duyệt'} multiline maxLength={4000} style={styles.textArea} />
            </View>
            <View style={styles.actions}>
              <Button kind="secondary" label="Quay lại" onPress={() => setDialogMode(null)} />
              <Button label="Xác nhận" disabled={dialogMode === false && !decisionNote.trim() || decide.isPending} onPress={() => void confirmDecision()} />
            </View>
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
}

function Info({ label, value }: { label: string; value: string }) {
  return <View style={styles.info}><Text style={styles.infoLabel}>{label}</Text><Text style={styles.infoValue}>{value}</Text></View>;
}

const styles = StyleSheet.create({
  page: { flexGrow: 1, gap: 12, paddingBottom: 24, backgroundColor: color.bg },
  title: { color: color.text, fontFamily: font.family, fontSize: 20, lineHeight: 28, fontWeight: '700' },
  layout: { flex: 1, minHeight: 0, flexDirection: 'row', alignItems: 'stretch' },
  layoutNarrow: { flexDirection: 'column' },
  listPanel: { flex: 1, minWidth: 0, backgroundColor: color.bg },
  detailPanel: { width: 520, flexShrink: 0, gap: 12, paddingLeft: 20, borderLeftWidth: 1, borderColor: color.border, backgroundColor: color.bg },
  panelNarrow: { width: '100%', minWidth: 0, paddingLeft: 0, paddingTop: 16, marginTop: 12, borderLeftWidth: 0, borderTopWidth: 1 },
  cell: { color: color.text, fontFamily: font.family, fontSize: 13, lineHeight: 18 },
  status: { color: color.textMuted, fontFamily: font.family, fontSize: 12, lineHeight: 18 },
  detailHeader: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  statusPill: { alignSelf: 'flex-start', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12, overflow: 'hidden', color: '#1E40AF', backgroundColor: '#DBEAFE', fontFamily: font.family, fontSize: 13, lineHeight: 18, fontWeight: '600' },
  requestedAt: { color: color.textMuted, fontFamily: font.family, fontSize: 12, lineHeight: 18 },
  taskName: { color: color.text, fontFamily: font.family, fontSize: 18, lineHeight: 26, fontWeight: '700' },
  summaryCard: { gap: 9, padding: 12, borderWidth: 1, borderColor: color.border, borderRadius: 8, backgroundColor: color.bg },
  card: { gap: 8, padding: 12, borderWidth: 1, borderColor: color.border, borderRadius: 8, backgroundColor: color.bg },
  blockerCard: { gap: 8, padding: 12, borderWidth: 1, borderColor: '#FCD34D', borderRadius: 8, backgroundColor: '#FFFBEB' },
  info: { gap: 3 },
  infoLabel: { color: color.textMuted, fontFamily: font.family, fontSize: 12, lineHeight: 17 },
  infoValue: { color: color.text, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  sectionTitle: { color: color.text, fontFamily: font.family, fontSize: 15, lineHeight: 22, fontWeight: '700' },
  body: { color: color.text, fontFamily: font.family, fontSize: 14, lineHeight: 21 },
  blockerText: { color: '#92400E', fontFamily: font.family, fontSize: 13, lineHeight: 19 },
  muted: { color: color.textMuted, fontFamily: font.family, fontSize: 13, lineHeight: 20 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 8 },
  field: { gap: 6 },
  label: { color: color.text, fontFamily: font.family, fontSize: 13, lineHeight: 19, fontWeight: '600' },
  textArea: { minHeight: 88, borderWidth: 1, borderColor: color.border, borderRadius: 8, padding: 10, color: color.text, fontFamily: font.family, fontSize: 14, lineHeight: 20, outlineWidth: 0 },
  emptyDetail: { flex: 1, minHeight: 180, justifyContent: 'center', gap: 8 },
  panelTitle: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '600' },
  overlay: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 16, backgroundColor: color.overlay },
  dialog: { width: '100%', maxWidth: 460, gap: 12, padding: 18, borderRadius: 8, backgroundColor: color.bg },
  dialogTitle: { color: color.text, fontFamily: font.family, fontSize: 17, lineHeight: 24, fontWeight: '700' },
  message: { color: '#166534', fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  error: { color: '#991B1B', fontFamily: font.family, fontSize: 13, lineHeight: 19 },
  state: { padding: 16, color: color.text, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
});
