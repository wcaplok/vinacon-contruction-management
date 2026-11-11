// MH-M18 Xét yêu cầu xem xét trên Mobile
import { useState } from 'react';
import { useLocalSearchParams } from 'expo-router';
import {
  REVIEW_DECISION_LABEL,
  REVIEW_DECISIONS,
  REVIEW_REASON_LABEL,
  REVIEW_STATUSES,
  REVIEW_PROPOSAL_LABEL,
  REVIEW_STATUS_LABEL,
  SCREENS,
  reviewRequestRowSchema,
  taskDetailSchema,
} from '@vinacon/shared';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { z } from 'zod';
import { useCmd, useQ } from '../../../../src/api/hooks';
import { useSession } from '../../../../src/session';
import { color, font } from '../../../../src/ui/theme';

export const SCREEN = SCREENS.find((screen) => screen.code === 'MH-M18')!;

const rowsSchema = z.array(reviewRequestRowSchema);
type ReviewRow = z.infer<typeof reviewRequestRowSchema>;

export default function MobileReviewRequestsScreen() {
  const { projectId: rawProjectId } = useLocalSearchParams<{ projectId: string }>();
  const projectId = Number(rawProjectId);
  const { me } = useSession();
  const project = me?.projects.find((item) => item.id === projectId);
  const canCoordinate = Boolean(project?.roles.includes('COORDINATOR')) && me?.channel === 'MOBILE';
  const [message, setMessage] = useState<string | null>(null);
  const requestsQuery = useQ('REVIEW_REQUESTS', { projectId, status: REVIEW_STATUSES[0] }, { enabled: projectId > 0 && canCoordinate });
  const parsedRows = rowsSchema.safeParse(requestsQuery.data);
  const rows = parsedRows.success ? parsedRows.data : [];

  if (!canCoordinate) return <Text style={styles.state}>Màn hình này dành cho Điều phối viên trên Mobile.</Text>;

  return (
    <ScrollView contentContainerStyle={styles.page}>
      <Text style={styles.title}>{SCREEN.name}</Text>
      {message ? <Text accessibilityLiveRegion="polite" style={styles.message}>{message}</Text> : null}
      {requestsQuery.error ? <Text accessibilityRole="alert" style={styles.error}>{requestsQuery.error instanceof Error ? requestsQuery.error.message : 'Không tải được yêu cầu xem xét.'}</Text> : null}
      {requestsQuery.isLoading ? <ActivityIndicator color={color.primary} /> : null}
      {!requestsQuery.isLoading && rows.length === 0 ? (
        <View style={styles.empty}><Text style={styles.emptyText}>Không có yêu cầu đang chờ xét.</Text></View>
      ) : null}
      {rows.map((row) => <ReviewRequestCard key={row.id} row={row} onDone={setMessage} />)}
    </ScrollView>
  );
}

function ReviewRequestCard({ row, onDone }: { row: ReviewRow; onDone(message: string): void }) {
  const [response, setResponse] = useState('');
  const [error, setError] = useState<string | null>(null);
  const taskQuery = useQ('TASK', { taskId: row.taskId }, { enabled: true });
  const parsedTask = taskDetailSchema.safeParse(taskQuery.data);
  const task = parsedTask.success ? parsedTask.data : null;
  const decide = useCmd('REVIEW_REQUEST_DECIDE', { invalidate: ['REVIEW_REQUESTS', 'TASK', 'TASK_TRACKING'] });

  async function keepAssignment() {
    if (row.status !== REVIEW_STATUSES[0] || !response.trim()) return;
    try {
      await decide.mutateAsync({ reviewRequestId: row.id, decision: REVIEW_DECISIONS[0], response: response.trim() });
      onDone(`Đã ghi nhận quyết định ${REVIEW_DECISION_LABEL[REVIEW_DECISIONS[0]].toLocaleLowerCase('vi-VN')} cho ${row.taskCode}.`);
      setResponse('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không thể ghi nhận quyết định.');
    }
  }

  return (
    <View style={styles.card}>
      <Text style={styles.status}>{row.overdue ? 'Quá hạn' : REVIEW_STATUS_LABEL[row.status]}</Text>
      <Text style={styles.taskName}>{row.taskCode} {row.taskName}</Text>
      <Text style={styles.crew}>{row.crewName}{task?.assignment?.leaderName ? ` · ${task.assignment.leaderName}` : ''}</Text>
      <Info label="Lý do" value={REVIEW_REASON_LABEL[row.reasonCode]} />
      <Info label="Đề xuất" value={row.proposal ? REVIEW_PROPOSAL_LABEL[row.proposal] : '—'} />
      {row.note ? <Info label="Ghi chú của Tổ trưởng" value={row.note} /> : null}
      <View style={styles.fieldGroup}>
        <Text style={styles.label}>Phản hồi *</Text>
        <TextInput value={response} onChangeText={setResponse} multiline placeholder="Nhập phản hồi" style={styles.textArea} />
      </View>
      {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
      <Pressable
        accessibilityRole="button"
          accessibilityState={{ disabled: !response.trim() || decide.isPending }}
        disabled={!response.trim() || decide.isPending}
        onPress={() => void keepAssignment()}
        style={[styles.keepButton, (!response.trim() || decide.isPending) && styles.keepButtonDisabled]}
      >
        <Text style={[styles.keepButtonText, (!response.trim() || decide.isPending) && styles.keepButtonTextDisabled]}>{REVIEW_DECISION_LABEL.KEEP}</Text>
      </Pressable>
      <Text style={styles.helper}>Đổi lịch và Thu hồi làm trên ứng dụng Web.</Text>
    </View>
  );
}

function Info({ label, value }: { label: string; value: string }) {
  return <View style={styles.info}><Text style={styles.infoLabel}>{label}</Text><Text style={styles.infoValue}>{value}</Text></View>;
}

const styles = StyleSheet.create({
  page: { flexGrow: 1, gap: 12, padding: 16, paddingBottom: 24, backgroundColor: color.bgMuted },
  title: { color: color.text, fontFamily: font.family, fontSize: 20, lineHeight: 28, fontWeight: '700' },
  card: { gap: 12, padding: 16, borderRadius: 12, backgroundColor: color.bg },
  status: { alignSelf: 'flex-start', paddingHorizontal: 10, paddingVertical: 4, overflow: 'hidden', borderRadius: 12, color: '#1E40AF', backgroundColor: '#DBEAFE', fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '500' },
  taskName: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '600' },
  crew: { color: color.textMuted, fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  info: { gap: 2 },
  infoLabel: { color: color.textMuted, fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  infoValue: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24 },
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
