import { useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import {
  REVIEW_PROPOSALS,
  REVIEW_PROPOSAL_LABEL,
  REVIEW_REASON_LABEL,
  REVIEW_REASONS,
  REVIEW_STATUS_LABEL,
  taskDetailSchema,
} from '@vinacon/shared';
import { ApiClientError } from '../../../../src/api/client';
import { useCmd, useQ } from '../../../../src/api/hooks';
import { fmtDate, fmtDateTime, fmtQty } from '../../../../src/format';
import { useSession } from '../../../../src/session';
import { Button } from '../../../../src/ui/Button';
import { ConfirmDialog } from '../../../../src/ui/ConfirmDialog';
import { Field } from '../../../../src/ui/Field';
import { color, font } from '../../../../src/ui/theme';

type ReviewReason = (typeof REVIEW_REASONS)[number];
type ReviewProposal = (typeof REVIEW_PROPOSALS)[number];

export default function ReviewRequestScreen() {
  const { taskId: rawTaskId } = useLocalSearchParams<{ taskId: string }>();
  const taskId = Number(rawTaskId);
  const validTaskId = Number.isSafeInteger(taskId) && taskId > 0;
  const { me } = useSession();
  const [reasonCode, setReasonCode] = useState<ReviewReason | null>(null);
  const [proposal, setProposal] = useState<ReviewProposal | null>(null);
  const [note, setNote] = useState('');
  const [confirmWithdraw, setConfirmWithdraw] = useState(false);
  const taskQuery = useQ('TASK', { taskId }, { enabled: validTaskId });
  const createRequest = useCmd('REVIEW_REQUEST_CREATE', { invalidate: ['TASK', 'MY_CREW_TASKS'] });
  const withdrawRequest = useCmd('REVIEW_REQUEST_WITHDRAW', { invalidate: ['TASK', 'MY_CREW_TASKS'] });
  const task = taskQuery.data ? taskDetailSchema.parse(taskQuery.data) : null;
  const requestAction = task?.allowedActions.find((action) => action.action === 'REVIEW_REQUEST');
  const withdrawAction = task?.allowedActions.find((action) => action.action === 'REVIEW_WITHDRAW');
  const canRequest = Boolean(requestAction?.enabled);
  const canWithdraw = Boolean(withdrawAction?.enabled);
  const pendingReview = task?.pendingReview ?? null;
  const projectName = task ? me?.projects.find((project) => project.id === task.projectId)?.name : null;

  async function submitRequest() {
    if (!task || !reasonCode || !canRequest) return;
    try {
      await createRequest.mutateAsync({
        taskId: task.id,
        reasonCode,
        ...(proposal ? { proposal } : {}),
        ...(note.trim() ? { note: note.trim() } : {}),
      });
      setReasonCode(null);
      setProposal(null);
      setNote('');
    } catch (error) {
      const message = error instanceof ApiClientError ? error.body.error.message : error instanceof Error ? error.message : 'Không thể gửi yêu cầu xem xét.';
      Alert.alert('Không thể gửi yêu cầu xem xét', message);
    }
  }

  async function withdraw() {
    if (!pendingReview || !canWithdraw) return;
    try {
      await withdrawRequest.mutateAsync({ reviewRequestId: pendingReview.id });
      setConfirmWithdraw(false);
    } catch (error) {
      const message = error instanceof ApiClientError ? error.body.error.message : error instanceof Error ? error.message : 'Không thể rút yêu cầu xem xét.';
      Alert.alert('Không thể rút yêu cầu xem xét', message);
    }
  }

  if (!validTaskId) return <Text style={styles.state}>Không tìm thấy Công việc.</Text>;
  if (taskQuery.isLoading) return <ActivityIndicator style={styles.loading} color={color.primary} />;
  if (taskQuery.error || !task) return <Text accessibilityRole="alert" style={styles.error}>{taskQuery.error instanceof Error ? taskQuery.error.message : 'Không tải được Công việc.'}</Text>;

  const plannedQty = task.plannedQuantity !== null && task.unit
    ? fmtQty(task.cumulativeQuantity, task.plannedQuantity, task.unit)
    : null;

  return (
    <View style={styles.page}>
      <View style={styles.header}>
        <Pressable accessibilityRole="button" accessibilityLabel="Quay lại Công việc" onPress={() => router.back()} style={styles.back}>
          <Text style={styles.backText}>‹</Text>
        </Pressable>
        <View style={styles.headerText}>
          <Text style={styles.headerTitle}>Yêu cầu xem xét · {task.code}</Text>
          {projectName ? <Text style={styles.headerSubtitle}>{projectName}</Text> : null}
        </View>
      </View>

      <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
        <View style={styles.summaryCard}>
          <Text style={styles.code}>{task.code}</Text>
          <Text style={styles.taskName}>{task.name}</Text>
          <Text style={styles.meta}>{task.areaCode} · {task.areaName}</Text>
          <Text style={styles.meta}>Ngày {fmtDate(task.plannedStartDate)} – hạn {fmtDate(task.effectiveDueDate)}</Text>
          {plannedQty ? <Text style={styles.meta}>Khối lượng {plannedQty}</Text> : null}
        </View>

        {pendingReview ? (
          <View style={styles.card}>
            <View style={styles.rowBetween}>
              <Text style={styles.sectionTitle}>Yêu cầu xem xét</Text>
              <View style={styles.status}><Text style={styles.statusText}>{REVIEW_STATUS_LABEL.PENDING}</Text></View>
            </View>
            <InfoRow label="Lý do" value={REVIEW_REASON_LABEL[pendingReview.reasonCode]} />
            <InfoRow label="Đề xuất" value={pendingReview.proposal ? REVIEW_PROPOSAL_LABEL[pendingReview.proposal] : 'Không có'} />
            <InfoRow label="Ghi chú" value={pendingReview.note || '—'} />
            <InfoRow label="Người xét" value="Điều phối viên khu vực" />
            <InfoRow label="Đã gửi" value={fmtDateTime(pendingReview.requestedAt)} />
            <Text style={styles.helper}>Đang có yêu cầu chờ xét nên chưa gửi thêm được. Rút yêu cầu này nếu muốn gửi lại.</Text>
          </View>
        ) : canRequest ? (
          <>
            <View style={styles.card}>
              <Text style={styles.sectionTitle}>Lý do yêu cầu xem xét <Text style={styles.required}>*</Text></Text>
              <View style={styles.optionList}>
                {REVIEW_REASONS.map((reason) => (
                  <Pressable
                    key={reason}
                    accessibilityRole="button"
                    accessibilityState={{ selected: reasonCode === reason }}
                    onPress={() => setReasonCode(reason)}
                    style={[styles.reasonOption, reasonCode === reason && styles.optionSelected]}
                  >
                    <Text style={[styles.optionText, reasonCode === reason && styles.optionTextSelected]}>{REVIEW_REASON_LABEL[reason]}</Text>
                    <View style={[styles.radio, reasonCode === reason && styles.radioSelected]} />
                  </Pressable>
                ))}
              </View>
            </View>

            <View style={styles.card}>
              <Text style={styles.sectionTitle}>Đề xuất <Text style={styles.optional}>(không bắt buộc)</Text></Text>
              <View style={styles.proposals}>
                {REVIEW_PROPOSALS.map((item) => (
                  <Pressable
                    key={item}
                    accessibilityRole="button"
                    accessibilityState={{ selected: proposal === item }}
                    onPress={() => setProposal((current) => current === item ? null : item)}
                    style={[styles.proposalOption, proposal === item && styles.optionSelected]}
                  >
                    <Text style={[styles.optionText, proposal === item && styles.optionTextSelected]}>{REVIEW_PROPOSAL_LABEL[item]}</Text>
                  </Pressable>
                ))}
              </View>
            </View>

            <View style={styles.card}>
              <Field
                label="Ghi chú"
                value={note}
                onChangeText={setNote}
                placeholder="Bổ sung thông tin để Điều phối viên xem xét"
                multiline
                maxLength={2000}
                textAlignVertical="top"
                style={styles.noteInput}
              />
            </View>
            <Text style={styles.helper}>Yêu cầu được gửi đến Điều phối viên khu vực. Tổ vẫn được giao Công việc và trạng thái Công việc không thay đổi.</Text>
          </>
        ) : (
          <View style={styles.card}>
            <Text style={styles.sectionTitle}>Chưa thể gửi yêu cầu xem xét</Text>
            <Text style={styles.meta}>Chỉ Tổ trưởng được giao mới gửi yêu cầu khi Công việc đang được thực hiện bởi Tổ.</Text>
          </View>
        )}
      </ScrollView>

      <View style={styles.bottomBar}>
        {pendingReview && canWithdraw ? (
          <Button kind="secondary" label={withdrawAction?.label ?? 'Quay lại'} disabled={withdrawRequest.isPending} onPress={() => setConfirmWithdraw(true)} />
        ) : canRequest ? (
          <Button label={requestAction?.label ?? 'Quay lại'} disabled={!reasonCode || createRequest.isPending} onPress={() => void submitRequest()} />
        ) : (
          <Button kind="secondary" label="Quay lại" onPress={() => router.back()} />
        )}
      </View>

      <ConfirmDialog
        visible={confirmWithdraw}
        title="Rút yêu cầu xem xét?"
        message="Yêu cầu sẽ không còn ở trạng thái chờ xét. Tổ trưởng có thể gửi yêu cầu mới sau đó."
        onCancel={() => setConfirmWithdraw(false)}
        onConfirm={() => void withdraw()}
      />
    </View>
  );
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return <View style={styles.infoRow}><Text style={styles.meta}>{label}</Text><Text style={styles.value}>{value}</Text></View>;
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: color.bgMuted },
  header: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 8, borderBottomWidth: 1, borderColor: color.border, backgroundColor: color.bg },
  back: { width: 44, height: 48, alignItems: 'center', justifyContent: 'center' },
  backText: { color: color.primary, fontSize: 34, lineHeight: 40 },
  headerText: { flex: 1, gap: 1 },
  headerTitle: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 22, fontWeight: '700' },
  headerSubtitle: { color: color.textMuted, fontFamily: font.family, fontSize: 12, lineHeight: 16 },
  scroll: { flex: 1 },
  content: { gap: 12, padding: 16, paddingBottom: 24 },
  summaryCard: { gap: 6, padding: 16, borderRadius: 12, backgroundColor: color.bg },
  card: { gap: 12, padding: 16, borderRadius: 12, backgroundColor: color.bg },
  code: { color: color.textMuted, fontFamily: font.family, fontSize: 13, lineHeight: 18, fontWeight: '600' },
  taskName: { color: color.text, fontFamily: font.family, fontSize: 18, lineHeight: 26, fontWeight: '700' },
  meta: { color: color.textMuted, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  sectionTitle: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '700' },
  required: { color: '#B91C1C' },
  optional: { color: color.textMuted, fontSize: 13, fontWeight: '400' },
  optionList: { gap: 8 },
  reasonOption: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12, borderWidth: 1, borderColor: color.border, borderRadius: 8 },
  proposals: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  proposalOption: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 14, borderWidth: 1, borderColor: color.border, borderRadius: 8 },
  optionSelected: { borderColor: color.primary, backgroundColor: color.primaryLight },
  optionText: { color: color.text, fontFamily: font.family, fontSize: 15, lineHeight: 22 },
  optionTextSelected: { color: color.primary, fontWeight: '700' },
  radio: { width: 20, height: 20, borderWidth: 1, borderColor: color.border, borderRadius: 10 },
  radioSelected: { borderWidth: 6, borderColor: color.primary },
  noteInput: { minHeight: 96, paddingTop: 12 },
  helper: { paddingHorizontal: 4, color: color.textMuted, fontFamily: font.family, fontSize: 13, lineHeight: 19 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  status: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 16, backgroundColor: '#DBEAFE' },
  statusText: { color: '#1D4ED8', fontFamily: font.family, fontSize: 13, lineHeight: 18, fontWeight: '600' },
  infoRow: { gap: 3 },
  value: { color: color.text, fontFamily: font.family, fontSize: 15, lineHeight: 22 },
  bottomBar: { paddingHorizontal: 16, paddingVertical: 12, borderTopWidth: 1, borderColor: color.border, backgroundColor: color.bg },
  loading: { flex: 1 },
  error: { padding: 16, color: '#991B1B', fontFamily: font.family, fontSize: 14, lineHeight: 21 },
  state: { padding: 16, color: color.text, fontFamily: font.family },
});
