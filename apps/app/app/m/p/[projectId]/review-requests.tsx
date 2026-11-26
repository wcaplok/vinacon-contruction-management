// MH-M18 Yêu cầu xem xét trên Mobile
import { useState } from 'react';
import { useLocalSearchParams } from 'expo-router';
import {
  LIST_VIEWS,
  REVIEW_DECISION_LABEL,
  REVIEW_DECISIONS,
  REVIEW_REASON_LABEL,
  REVIEW_PROPOSAL_LABEL,
  REVIEW_STATUSES,
  REVIEW_STATUS_LABEL,
  WARNING_LABEL,
  SCREENS,
  reviewRequestRowSchema,
  taskDetailSchema,
} from '@vinacon/shared';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { z } from 'zod';
import { useCmd, useQ } from '../../../../src/api/hooks';
import { useRetainedListView } from '../../../../src/api/use-retained-list-view';
import { RetainedListTabs } from '../../../../src/ui/RetainedListTabs';
import { useSession } from '../../../../src/session';
import { fmtDateTime } from '../../../../src/format';
import { color, font } from '../../../../src/ui/theme';

export const SCREEN = SCREENS.find((screen) => screen.code === 'MH-M18')!;

const rowsSchema = z.array(reviewRequestRowSchema);
type ReviewRow = z.infer<typeof reviewRequestRowSchema>;
export default function MobileReviewRequestsScreen() {
  const { projectId: rawProjectId, ids: rawIds } = useLocalSearchParams<{ projectId: string; ids?: string | string[] }>();
  const ids = Array.isArray(rawIds) ? rawIds[0] : rawIds;
  const projectId = Number(rawProjectId);
  const { me } = useSession();
  const project = me?.projects.find((item) => item.id === projectId);
  const canCoordinate = Boolean(project?.roles.includes('COORDINATOR')) && me?.channel === 'MOBILE';
  const canViewAsCrewLeader = Boolean(project?.roles.includes('CREW_LEADER')) && me?.channel === 'MOBILE';
  const canView = canCoordinate || canViewAsCrewLeader;
  const [view, setView] = useRetainedListView(`vinacon:list-view:review-requests:${projectId}:${me?.accountId ?? 0}:${ids ?? 'all'}`);
  const [message, setMessage] = useState<string | null>(null);
  const requestsQuery = useQ('REVIEW_REQUESTS', { projectId, view, ...(ids ? { ids } : {}) }, { enabled: projectId > 0 && canView });
  const requestCountsQuery = useQ('REVIEW_REQUESTS', { projectId, view: 'ALL', ...(ids ? { ids } : {}) }, { enabled: projectId > 0 && canView });
  const parsedRows = rowsSchema.safeParse(requestsQuery.data);
  const rows = parsedRows.success ? parsedRows.data : [];
  const parsedCountRows = rowsSchema.safeParse(requestCountsQuery.data);
  const countRows = parsedCountRows.success ? parsedCountRows.data : [];
  const viewCounts = {
    open: countRows.filter((row) => row.status === REVIEW_STATUSES[0]).length,
    processed: countRows.filter((row) => row.status !== REVIEW_STATUSES[0]).length,
    total: countRows.length,
  };

  if (!canView) return <Text style={styles.state}>Màn hình này dành cho Điều phối viên và Tổ trưởng trên Mobile.</Text>;

  return (
    <ScrollView contentContainerStyle={styles.page}>
      <Text style={styles.title}>{SCREEN.name}</Text>
      {message ? <Text accessibilityLiveRegion="polite" style={styles.message}>{message}</Text> : null}
      {requestsQuery.error ? <Text accessibilityRole="alert" style={styles.error}>{requestsQuery.error instanceof Error ? requestsQuery.error.message : 'Không tải được yêu cầu xem xét.'}</Text> : null}
      <RetainedListTabs value={view} counts={viewCounts} onChange={(next) => { setView(next); setMessage(null); }} />
      {requestsQuery.isLoading ? <ActivityIndicator color={color.primary} /> : null}
      {!requestsQuery.isLoading && rows.length === 0 ? (
        <View style={styles.empty}><Text style={styles.emptyText}>{view === LIST_VIEWS[0] ? 'Không có yêu cầu cần xử lý.' : view === LIST_VIEWS[1] ? 'Chưa có yêu cầu đã xử lý.' : 'Chưa có yêu cầu xem xét.'}</Text></View>
      ) : null}
      {rows.map((row) => <ReviewRequestCard key={row.id} row={row} canDecide={canCoordinate} onDone={setMessage} />)}
    </ScrollView>
  );
}

function ReviewRequestCard({ row, canDecide, onDone }: { row: ReviewRow; canDecide: boolean; onDone(message: string): void }) {
  const [response, setResponse] = useState('');
  const [error, setError] = useState<string | null>(null);
  const canKeep = canDecide && row.status === REVIEW_STATUSES[0];
  const taskQuery = useQ('TASK', { taskId: row.taskId }, { enabled: canKeep });
  const parsedTask = taskDetailSchema.safeParse(taskQuery.data);
  const task = parsedTask.success ? parsedTask.data : null;
  const decide = useCmd('REVIEW_REQUEST_DECIDE', { invalidate: ['REVIEW_REQUESTS', 'TASK', 'TASK_TRACKING'] });

  async function keepAssignment() {
    if (!canKeep || !response.trim()) return;
    try {
      await decide.mutateAsync({ reviewRequestId: row.id, decision: REVIEW_DECISIONS[0], response: response.trim() });
      onDone(`Đã ghi nhận quyết định ${REVIEW_DECISION_LABEL[REVIEW_DECISIONS[0]].toLocaleLowerCase('vi-VN')} cho ${row.taskCode}.`);
      setResponse('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không thể ghi nhận quyết định.');
    }
  }

  return (
    <View style={[styles.card, row.status === REVIEW_STATUSES[0] ? null : styles.processedRow]}>
      <Text style={styles.status}>{row.overdue ? WARNING_LABEL.OVERDUE : REVIEW_STATUS_LABEL[row.status]}</Text>
      <Text style={styles.taskName}>{row.taskCode} {row.taskName}</Text>
      <Info label="Tổ" value={row.crewName} />
      <Info label="Người gửi" value={row.requestedByName} />
      <Info label="Thời điểm gửi" value={fmtDateTime(row.requestedAt)} />
      <Info label="Lý do" value={REVIEW_REASON_LABEL[row.reasonCode]} />
      <Info label="Đề xuất" value={row.proposal ? REVIEW_PROPOSAL_LABEL[row.proposal] : '—'} />
      <Info label="Ghi chú của Tổ trưởng" value={row.note || '—'} />
      {row.status === REVIEW_STATUSES[1] ? <View style={styles.processed}>
        <Info label="Quyết định" value={row.decision ? REVIEW_DECISION_LABEL[row.decision] : '—'} />
        <Info label="Phản hồi" value={row.response || '—'} />
        <Info label="Người quyết định" value={row.decidedByName || '—'} />
        <Info label="Thời điểm xét" value={row.decidedAt ? fmtDateTime(row.decidedAt) : '—'} />
      </View> : null}
      {row.status === REVIEW_STATUSES[2] ? <View style={styles.processed}>
        <Info label="Lý do rút" value={row.withdrawReason || '—'} />
        <Info label="Thời điểm rút" value={row.withdrawnAt ? fmtDateTime(row.withdrawnAt) : '—'} />
      </View> : null}
      {canKeep ? <>
        <View style={styles.fieldGroup}>
          <Text style={styles.label}>Phản hồi *</Text>
          <TextInput value={response} onChangeText={setResponse} multiline placeholder="Nhập phản hồi" style={styles.textArea} />
        </View>
        {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: !task || !response.trim() || decide.isPending }}
          disabled={!task || !response.trim() || decide.isPending}
          onPress={() => void keepAssignment()}
          style={[styles.keepButton, (!task || !response.trim() || decide.isPending) && styles.keepButtonDisabled]}
        >
          <Text style={[styles.keepButtonText, (!task || !response.trim() || decide.isPending) && styles.keepButtonTextDisabled]}>{REVIEW_DECISION_LABEL.KEEP}</Text>
        </Pressable>
        <Text style={styles.helper}>Đổi lịch và Thu hồi làm trên ứng dụng Web.</Text>
      </> : null}
    </View>
  );
}

function Info({ label, value }: { label: string; value: string }) {
  return <View style={styles.info}><Text style={styles.infoLabel}>{label}</Text><Text style={styles.infoValue}>{value}</Text></View>;
}

const styles = StyleSheet.create({
  page: { flexGrow: 1, gap: 12, padding: 16, paddingBottom: 24, backgroundColor: color.bgMuted },
  title: { color: color.text, fontFamily: font.family, fontSize: 20, lineHeight: 28, fontWeight: '700' },
  tabs: { flexDirection: 'row', gap: 20, borderBottomWidth: 1, borderColor: color.border },
  tab: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 4, borderBottomWidth: 2, borderColor: 'transparent' },
  tabSelected: { borderColor: color.primary },
  tabText: { color: color.textMuted, fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  tabTextSelected: { color: color.primary, fontWeight: '700' },
  card: { gap: 12, padding: 16, borderRadius: 12, backgroundColor: color.bg },
  processedRow: { opacity: 0.55 },
  status: { alignSelf: 'flex-start', paddingHorizontal: 10, paddingVertical: 4, overflow: 'hidden', borderRadius: 12, color: '#1E40AF', backgroundColor: '#DBEAFE', fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '500' },
  taskName: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '600' },
  info: { gap: 2 },
  infoLabel: { color: color.textMuted, fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  infoValue: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  processed: { gap: 12, paddingTop: 12, borderTopWidth: 1, borderColor: color.border },
  fieldGroup: { gap: 6 },
  label: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '500' },
  textArea: { minHeight: 96, borderWidth: 1, borderColor: color.border, borderRadius: 8, padding: 12, color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24, outlineWidth: 0 },
  keepButton: { minHeight: 48, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16, borderRadius: 8, backgroundColor: color.primary },
  keepButtonDisabled: { backgroundColor: '#E5E7EB' },
  keepButtonText: { color: '#FFFFFF', fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '600' },
  keepButtonTextDisabled: { color: '#8A8A8A' },
  helper: { color: color.textMuted, fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  empty: { minHeight: 88, alignItems: 'center', justifyContent: 'center', padding: 16, borderRadius: 12, backgroundColor: color.bg },
  emptyText: { color: color.textMuted, fontFamily: font.family, fontSize: 16, textAlign: 'center' },
  message: { color: '#166534', fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  error: { color: '#991B1B', fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  state: { padding: 16, color: color.text, fontFamily: font.family, fontSize: 16 },
});
