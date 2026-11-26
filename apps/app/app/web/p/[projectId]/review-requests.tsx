// MH-W17 Yêu cầu xem xét
import { useEffect, useMemo, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import {
  REVIEW_DECISION_LABEL,
  REVIEW_DECISIONS,
  REVIEW_PROPOSAL_LABEL,
  REVIEW_REASON_LABEL,
  REVIEW_STATUSES,
  REVIEW_STATUS_LABEL,
  LIST_VIEWS,
  SCREENS,
  TASK_STATUS_LABEL,
  WARNING_LABEL,
  reviewRequestRowSchema,
  taskDetailSchema,
  type ReviewDecision,
  type ListView,
} from '@vinacon/shared';
import { Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { z } from 'zod';
import { useCmd, useQ } from '../../../../src/api/hooks';
import { useRetainedListView } from '../../../../src/api/use-retained-list-view';
import { useSession } from '../../../../src/session';
import { fmtDate, fmtDateTime } from '../../../../src/format';
import { Button } from '../../../../src/ui/Button';
import { DataTable, type DataColumn } from '../../../../src/ui/DataTable';
import { RetainedListTabs } from '../../../../src/ui/RetainedListTabs';
import { DateField } from '../../../../src/ui/DateField';
import { SelectField, type SelectOption } from '../../../../src/ui/SelectField';
import { color, font } from '../../../../src/ui/theme';

export const SCREEN = SCREENS.find((screen) => screen.code === 'MH-W17')!;

const rowsSchema = z.array(reviewRequestRowSchema);
const crewOptionsSchema = z.array(z.object({ crewId: z.number(), code: z.string(), name: z.string() }));
type ReviewRow = z.infer<typeof reviewRequestRowSchema>;
const keepDecision = REVIEW_DECISIONS[0];
const rescheduleDecision = REVIEW_DECISIONS[1];
const revokeDecision = REVIEW_DECISIONS[2];

export default function ReviewRequestsScreen() {
  const { projectId: rawProjectId, taskId: rawTaskId, ids: rawIds } = useLocalSearchParams<{ projectId: string; taskId?: string | string[]; ids?: string | string[] }>();
  const projectId = Number(rawProjectId);
  const taskIdParam = Array.isArray(rawTaskId) ? rawTaskId[0] : rawTaskId;
  const idsParam = Array.isArray(rawIds) ? rawIds[0] : rawIds;
  const ids = idsParam?.trim() || undefined;
  const linkedTaskId = taskIdParam ? Number(taskIdParam) : null;
  const { width } = useWindowDimensions();
  const narrow = width < 1200;
  const { me } = useSession();
  const project = me?.projects.find((item) => item.id === projectId);
  const canCoordinate = Boolean(project?.roles.includes('COORDINATOR')) && me?.channel === 'WEB';
  const [view, setView] = useRetainedListView(`vinacon:list-view:review-requests:${projectId}:${me?.accountId ?? 0}:${ids ?? linkedTaskId ?? 'list'}`, linkedTaskId ? 'ALL' : 'OPEN');
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [decision, setDecision] = useState<ReviewDecision>(keepDecision);
  const [response, setResponse] = useState('');
  const [plannedStartDate, setPlannedStartDate] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [newCrewId, setNewCrewId] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);

  const requestsQuery = useQ('REVIEW_REQUESTS', { projectId, view, ...(ids ? { ids } : {}) }, { enabled: projectId > 0 && canCoordinate });
  const requestCountsQuery = useQ('REVIEW_REQUESTS', { projectId, view: 'ALL', ...(ids ? { ids } : {}) }, { enabled: projectId > 0 && canCoordinate });
  const parsedRows = rowsSchema.safeParse(requestsQuery.data);
  const rows = parsedRows.success ? parsedRows.data : [];
  const parsedCountRows = rowsSchema.safeParse(requestCountsQuery.data);
  const countRows = parsedCountRows.success ? parsedCountRows.data : [];
  const viewCounts = {
    open: countRows.filter((row) => row.status === REVIEW_STATUSES[0]).length,
    processed: countRows.filter((row) => row.status !== REVIEW_STATUSES[0]).length,
    total: countRows.length,
  };
  const selected = rows.find((row) => row.id === selectedId) ?? null;
  const taskQuery = useQ('TASK', { taskId: selected?.taskId ?? 0 }, { enabled: selected !== null });
  const parsedTask = taskDetailSchema.safeParse(taskQuery.data);
  const task = parsedTask.success ? parsedTask.data : null;

  const crewLoadParams = useMemo(() => ({
    projectId,
    from: task?.plannedStartDate ?? '2000-01-01',
    to: task?.dueDate ?? '2000-01-01',
    ...(task ? { workTypeId: task.workTypeId } : {}),
  }), [projectId, task?.plannedStartDate, task?.dueDate, task?.workTypeId]);
  const crewLoadQuery = useQ('CREW_LOAD', crewLoadParams, { enabled: decision === revokeDecision && task !== null });
  const parsedCrews = crewOptionsSchema.safeParse(crewLoadQuery.data);
  const crewOptions: SelectOption[] = parsedCrews.success
    ? parsedCrews.data.map((crew) => ({ value: String(crew.crewId), label: `${crew.code} ${crew.name}` }))
    : [];
  const decide = useCmd('REVIEW_REQUEST_DECIDE', { invalidate: ['REVIEW_REQUESTS', 'TASK', 'TASK_TRACKING', 'CREW_LOAD'] });

  useEffect(() => {
    if (!parsedRows.success || rows.length === 0) return;
    if (linkedTaskId !== null) {
      const linkedRequest = rows.find((row) => row.taskId === linkedTaskId);
      if (linkedRequest) {
        setSelectedId(linkedRequest.id);
        return;
      }
    }
    if (selectedId === null || !rows.some((row) => row.id === selectedId)) setSelectedId(rows[0]!.id);
  }, [linkedTaskId, parsedRows.success, rows, selectedId]);

  useEffect(() => {
    if (!task) return;
    setPlannedStartDate(task.plannedStartDate);
    setDueDate(task.dueDate);
  }, [task?.id, task?.plannedStartDate, task?.dueDate]);

  function changeView(value: ListView) {
    setView(value);
    setSelectedId(null);
    setMessage(null);
  }

  function startDecision(nextDecision: ReviewDecision) {
    if (!selected || !task || selected.status !== REVIEW_STATUSES[0]) return;
    setDecision(nextDecision);
    setResponse('');
    setNewCrewId('');
    setDialogOpen(true);
  }

  async function confirmDecision() {
    if (!selected) return;
    try {
      await decide.mutateAsync({
        reviewRequestId: selected.id,
          decision,
          response: response.trim(),
          ...(decision === rescheduleDecision ? { plannedStartDate, dueDate } : {}),
          ...(decision === revokeDecision && newCrewId ? { newCrewId: Number(newCrewId) } : {}),
      });
      setDialogOpen(false);
      setMessage(`Đã xét yêu cầu của Công việc ${selected.taskCode}.`);
      setResponse('');
      setNewCrewId('');
    } catch (error) {
      setDialogOpen(false);
      setMessage(error instanceof Error ? error.message : 'Không thể xét yêu cầu xem xét.');
    }
  }

  const columns: DataColumn<ReviewRow>[] = [
    { key: 'task', label: 'Công việc', width: 190, sortValue: (row) => row.taskCode,
      render: (row) => <Text numberOfLines={2} style={styles.cell}>{row.taskCode} {row.taskName}</Text> },
    { key: 'crew', label: 'Tổ', width: 110, sortValue: (row) => row.crewName,
      render: (row) => <Text numberOfLines={2} style={styles.cell}>{row.crewName}</Text> },
    { key: 'reason', label: 'Lý do', width: 110, sortValue: (row) => REVIEW_REASON_LABEL[row.reasonCode],
      render: (row) => <Text numberOfLines={2} style={styles.cell}>{REVIEW_REASON_LABEL[row.reasonCode]}</Text> },
    { key: 'proposal', label: 'Đề xuất', width: 120, sortValue: (row) => row.proposal ? REVIEW_PROPOSAL_LABEL[row.proposal] : '',
      render: (row) => <Text numberOfLines={2} style={styles.cell}>{row.proposal ? REVIEW_PROPOSAL_LABEL[row.proposal] : '—'}</Text> },
    { key: 'requester', label: 'Người gửi', width: 130, sortValue: (row) => row.requestedByName,
      render: (row) => <Text numberOfLines={2} style={styles.cell}>{row.requestedByName}</Text> },
    { key: 'requestedAt', label: 'Thời điểm gửi', width: 145, sortValue: (row) => row.requestedAt,
      render: (row) => <Text style={styles.cell}>{fmtDateTime(row.requestedAt)}</Text> },
    { key: 'status', label: 'Trạng thái', width: 100, sortValue: (row) => row.overdue ? WARNING_LABEL.OVERDUE : REVIEW_STATUS_LABEL[row.status],
      render: (row) => <Text style={[styles.status, row.overdue && styles.overdue]}>{row.overdue ? WARNING_LABEL.OVERDUE : REVIEW_STATUS_LABEL[row.status]}</Text> },
  ];

  if (!canCoordinate) return <Text style={styles.state}>Màn hình này dành cho Điều phối viên trên Web.</Text>;

    return (
      <ScrollView contentContainerStyle={styles.page}>
        <Text style={styles.title}>{SCREEN.name}</Text>

      {message ? <Text accessibilityLiveRegion="polite" style={styles.message}>{message}</Text> : null}
      {requestsQuery.error ? <Text accessibilityRole="alert" style={styles.error}>{requestsQuery.error instanceof Error ? requestsQuery.error.message : 'Không tải được yêu cầu xem xét.'}</Text> : null}
      {requestsQuery.isLoading ? <Text style={styles.muted}>Đang tải yêu cầu…</Text> : null}

        <View style={[styles.layout, narrow && styles.layoutNarrow]}>
          <View style={[styles.listPanel, narrow && styles.panelNarrow]}>
            <RetainedListTabs value={view} counts={viewCounts} onChange={changeView} />
          <DataTable
            columns={columns}
            rows={rows}
              tableWidth={895}
            getRowKey={(row) => row.id}
            getRowBackgroundColor={(row) => row.id === selectedId ? '#EFF6FF' : undefined}
            getRowOpacity={(row) => row.status === REVIEW_STATUSES[0] ? 1 : 0.55}
            onRowPress={(row) => { setSelectedId(row.id); setMessage(null); }}
            emptyLabel={view === LIST_VIEWS[0] ? 'Không có yêu cầu cần xử lý.' : view === LIST_VIEWS[1] ? 'Chưa có yêu cầu đã xử lý.' : 'Chưa có yêu cầu xem xét.'}
          />
        </View>

          <View style={[styles.detailPanel, narrow && styles.panelNarrow]}>
          {selected ? <>
              <View style={styles.detailHeader}>
                <Text style={styles.statusPill}>{REVIEW_STATUS_LABEL[selected.status]}</Text>
                {selected.overdue ? <Text style={styles.overdue}>Quá hạn</Text> : null}
              </View>
              <Text style={styles.taskName}>{selected.taskCode} {selected.taskName}</Text>
              <View style={styles.summaryCard}>
                <Info label="Tổ gửi" value={selected.crewName} />
                <Info label="Người gửi" value={selected.requestedByName} />
                <Info label="Thời điểm gửi" value={fmtDateTime(selected.requestedAt)} />
                <Info label="Lý do" value={REVIEW_REASON_LABEL[selected.reasonCode]} />
                <Info label="Đề xuất" value={selected.proposal ? REVIEW_PROPOSAL_LABEL[selected.proposal] : '—'} />
                <Info label="Ghi chú" value={selected.note || '—'} />
                <Info label="Lịch hiện tại" value={task ? `${fmtDate(task.plannedStartDate)} – ${fmtDate(task.effectiveDueDate)}${task.plannedQuantity !== null && task.unit ? ` · ${task.plannedQuantity.toLocaleString('vi-VN')} ${task.unit}` : ''}` : taskQuery.isLoading ? 'Đang tải…' : '—'} />
                <Info label="Trạng thái Công việc" value={task ? TASK_STATUS_LABEL[task.status] : '—'} />
              </View>

              {selected.status === REVIEW_STATUSES[1] ? <View style={styles.summaryCard}>
                <Text style={styles.sectionTitle}>Kết quả xem xét</Text>
                <Info label="Quyết định" value={selected.decision ? REVIEW_DECISION_LABEL[selected.decision] : '—'} />
                <Info label="Phản hồi" value={selected.response || '—'} />
                <Info label="Người quyết định" value={selected.decidedByName || '—'} />
                <Info label="Thời điểm xét" value={selected.decidedAt ? fmtDateTime(selected.decidedAt) : '—'} />
              </View> : null}
              {selected.status === REVIEW_STATUSES[2] ? <View style={styles.summaryCard}>
                <Text style={styles.sectionTitle}>Thông tin rút yêu cầu</Text>
                <Info label="Lý do rút" value={selected.withdrawReason || '—'} />
                <Info label="Thời điểm rút" value={selected.withdrawnAt ? fmtDateTime(selected.withdrawnAt) : '—'} />
              </View> : null}

              {selected.status === REVIEW_STATUSES[0] ? <>
                <Text style={styles.sectionTitle}>Quyết định</Text>
                <View style={styles.decisionOptions}>
                  {REVIEW_DECISIONS.map((item) => (
                    <Pressable
                      key={item}
                      accessibilityRole="button"
                      accessibilityState={{ disabled: !task }}
                      disabled={!task}
                      onPress={() => startDecision(item)}
                      style={[styles.decisionOption, !task && styles.decisionOptionDisabled]}
                    >
                      <Text style={styles.decisionText}>{REVIEW_DECISION_LABEL[item]}</Text>
                  </Pressable>
                ))}
              </View>
                <Text style={styles.muted}>Giữ phân công: ghi phản hồi. Đổi lịch: ngày bắt đầu, hạn và phản hồi. Thu hồi: lý do, có thể chọn Tổ mới.</Text>
            </> : <Text style={styles.muted}>Yêu cầu này đã {REVIEW_STATUS_LABEL[selected.status].toLocaleLowerCase('vi-VN')}.</Text>}
              <Button kind="secondary" size="compact" label="Mở Công việc" onPress={() => router.push(`/web/p/${projectId}/tasks/${selected.taskId}` as never)} />
          </> : <View style={styles.emptyDetail}>
            <Text style={styles.panelTitle}>Chọn một yêu cầu</Text>
            <Text style={styles.muted}>Thông tin và thao tác sẽ hiển thị tại đây.</Text>
          </View>}
        </View>
      </View>

      <Modal transparent visible={dialogOpen} animationType="fade" onRequestClose={() => setDialogOpen(false)}>
        <View style={styles.overlay}>
          <View style={styles.dialog}>
              <Text style={styles.dialogTitle}>
                {selected
                  ? decision === keepDecision
                    ? `Giữ phân công ${selected.taskCode} cho ${selected.crewName}?`
                    : decision === rescheduleDecision
                      ? `Đổi lịch ${selected.taskCode}`
                      : `Thu hồi ${selected.taskCode} khỏi ${selected.crewName}`
                  : 'Xác nhận quyết định'}
              </Text>
              <Text style={styles.muted}>{decision === keepDecision
                ? `Yêu cầu chuyển Đã xét; Tổ giữ Công việc và lịch hiện tại. Tổ trưởng ${task?.assignment?.leaderName ?? 'phụ trách'} nhận thông báo kèm phản hồi. Cần thì ghi vướng mắc sau khi xét.`
                : decision === rescheduleDecision
                  ? `Yêu cầu chuyển Đã xét; lịch của Công việc cập nhật ngay như Đổi lịch, hạn và nội dung. Tổ trưởng ${task?.assignment?.leaderName ?? 'phụ trách'} nhận thông báo.`
                  : `Công việc về Chưa phân tổ nếu không chọn Tổ mới; yêu cầu xem xét và kiểm đang chờ chuyển Đã rút, ngoại lệ đã duyệt hết hiệu lực. Điều kiện bắt đầu được rà lại; mốc trước thi công đã Đạt giữ nguyên. Vướng mắc cấp Trong Tổ được chuyển lên Điều phối. Lịch sử Tổ cũ và các lần kiểm giữ nguyên.`}</Text>
              {decision === rescheduleDecision ? <View style={[styles.dateRow, narrow && styles.dateRowNarrow]}>
                <DateField label="Ngày bắt đầu *" value={plannedStartDate} onChangeText={setPlannedStartDate} size="compact" style={styles.dateField} />
                <DateField label="Hạn *" value={dueDate} onChangeText={setDueDate} size="compact" style={styles.dateField} />
              </View> : null}
              {decision === revokeDecision ? <SelectField label="Tổ mới (không bắt buộc)" value={newCrewId} options={crewOptions} onChange={setNewCrewId} placeholder="Không chọn Tổ mới" /> : null}
              {decision === revokeDecision && crewLoadQuery.error ? <Text style={styles.error}>{crewLoadQuery.error instanceof Error ? crewLoadQuery.error.message : 'Không tải được danh sách Tổ.'}</Text> : null}
              <View style={styles.fieldGroup}>
                <Text style={styles.label}>{decision === revokeDecision ? 'Lý do *' : 'Phản hồi *'}</Text>
                <TextInput value={response} onChangeText={setResponse} multiline placeholder={decision === keepDecision ? 'Nhập phản hồi để Giữ phân công' : decision === revokeDecision ? 'Nhập lý do' : 'Nhập phản hồi'} style={styles.textArea} />
              </View>
            <View style={styles.formActions}>
                <Button kind="secondary" size="compact" label="Quay lại" onPress={() => setDialogOpen(false)} />
                <Button size="compact" label="Xác nhận" disabled={!response.trim() || (decision === rescheduleDecision && (!plannedStartDate || !dueDate)) || decide.isPending} onPress={() => void confirmDecision()} />
            </View>
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
}

function Info({ label, value }: { label: string; value: string }) {
  return <View style={styles.info}>
    <Text style={styles.infoLabel}>{label}</Text>
    <Text style={styles.infoValue}>{value}</Text>
  </View>;
}

const styles = StyleSheet.create({
  page: { flexGrow: 1, gap: 12, paddingBottom: 24, backgroundColor: color.bg },
  title: { color: color.text, fontFamily: font.family, fontSize: 20, lineHeight: 28, fontWeight: '700' },
  layout: { flex: 1, minHeight: 0, flexDirection: 'row', alignItems: 'stretch', gap: 0 },
  layoutNarrow: { flexDirection: 'column' },
  listPanel: { flex: 1, minWidth: 0, gap: 0, backgroundColor: '#FFFFFF' },
  detailPanel: { width: 540, flexShrink: 0, gap: 14, paddingLeft: 24, borderLeftWidth: 1, borderColor: color.border, backgroundColor: '#FFFFFF' },
  panelNarrow: { width: '100%', minWidth: 0, paddingLeft: 0, paddingTop: 16, marginTop: 12, borderLeftWidth: 0, borderTopWidth: 1 },
  detailHeader: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  statusPill: { alignSelf: 'flex-start', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12, overflow: 'hidden', color: '#1E40AF', backgroundColor: '#DBEAFE', fontFamily: font.family, fontSize: 13, lineHeight: 18, fontWeight: '600' },
  cell: { color: color.text, fontFamily: font.family, fontSize: 13, lineHeight: 18 },
  status: { color: color.textMuted, fontFamily: font.family, fontSize: 12, lineHeight: 18 },
  overdue: { color: '#B45309', fontWeight: '700' },
  taskName: { color: color.text, fontFamily: font.family, fontSize: 18, lineHeight: 26, fontWeight: '700' },
  summaryCard: { gap: 8, padding: 12, borderWidth: 1, borderColor: color.border, borderRadius: 8, backgroundColor: color.bg },
  info: { gap: 3 },
  infoLabel: { color: color.textMuted, fontFamily: font.family, fontSize: 12, lineHeight: 17 },
  infoValue: { color: color.text, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  sectionTitle: { color: color.text, fontFamily: font.family, fontSize: 15, lineHeight: 22, fontWeight: '700' },
  decisionOptions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  decisionOption: { minHeight: 36, justifyContent: 'center', paddingHorizontal: 12, borderWidth: 1, borderColor: color.border, borderRadius: 8, backgroundColor: color.bg },
    decisionOptionDisabled: { opacity: 0.5 },
  decisionText: { color: color.textMuted, fontFamily: font.family, fontSize: 13, lineHeight: 18 },
  dateRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  dateRowNarrow: { flexDirection: 'column' },
  dateField: { flex: 1, minWidth: 150 },
  fieldGroup: { gap: 6 },
  label: { color: color.text, fontFamily: font.family, fontSize: 13, lineHeight: 19, fontWeight: '600' },
  textArea: { minHeight: 88, borderWidth: 1, borderColor: color.border, borderRadius: 8, padding: 10, color: color.text, fontFamily: font.family, fontSize: 14, lineHeight: 20, outlineWidth: 0 },
  formActions: { flexDirection: 'row', justifyContent: 'flex-end', flexWrap: 'wrap', gap: 8 },
  emptyDetail: { flex: 1, minHeight: 180, justifyContent: 'center', gap: 8 },
    panelTitle: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '600' },
  muted: { color: color.textMuted, fontFamily: font.family, fontSize: 13, lineHeight: 20 },
  message: { color: '#166534', fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  error: { color: '#991B1B', fontFamily: font.family, fontSize: 13, lineHeight: 19 },
  overlay: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 16, backgroundColor: color.overlay },
  dialog: { width: '100%', maxWidth: 420, gap: 12, padding: 16, borderRadius: 8, backgroundColor: color.bg },
  dialogTitle: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 22, fontWeight: '700' },
  state: { padding: 16, color: color.text, fontFamily: font.family, fontSize: 14 },
});
