// MH-M03 Rà điều kiện bắt đầu
import { useEffect, useMemo, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import {
  APPLY_STATUSES,
  blockerSchema,
  CHECKLIST_GROUPS,
  CHECKLIST_GROUP_LABEL,
  CHECKLIST_RESULT_LABEL,
  CHECKLIST_RESULTS,
  CONCLUSION_LABEL,
  CONCLUSIONS,
  EXCEPTION_ITEM_STATUS_LABEL,
  EXCEPTION_STATUSES,
  EXCEPTION_STATUS_LABEL,
  INSPECTION_REQUEST_STATUS_LABEL,
  INSPECTION_REQUEST_STATUSES,
  POINT_TIMINGS,
  SCREENS,
  TASK_STATUS_LABEL,
  taskDetailSchema,
  type ChecklistResult,
  type ExceptionStatus,
} from '@vinacon/shared';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { z } from 'zod';
import { useCmd, useQ } from '../../../../src/api/hooks';
import { hasRequestableExceptionItem, noEligibleExceptionMessage } from '../../../../src/exception-eligibility';
import { fmtDateTime } from '../../../../src/format';
import { useSession } from '../../../../src/session';
import { Button } from '../../../../src/ui/Button';
import { ConfirmDialog } from '../../../../src/ui/ConfirmDialog';
import { StatusChip } from '../../../../src/ui/StatusChip';
import { color, font } from '../../../../src/ui/theme';

export const SCREEN = SCREENS.find((screen) => screen.code === 'MH-M03')!;

const blockersSchema = z.array(blockerSchema);
type ChecklistEntry = { result: ChecklistResult | null; note: string };
const predecessorGroup = CHECKLIST_GROUPS[3];

export default function StartChecklistScreen() {
  const { taskId: rawTaskId } = useLocalSearchParams<{ taskId: string }>();
  const taskId = Number(rawTaskId);
  const validTaskId = Number.isSafeInteger(taskId) && taskId > 0;
  const { me } = useSession();
  const [entries, setEntries] = useState<Record<number, ChecklistEntry>>({});
  const [expandedNotes, setExpandedNotes] = useState<Record<number, boolean>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [requestPointId, setRequestPointId] = useState<number | null>(null);
  const [requestNote, setRequestNote] = useState('');
  const [withdrawRequest, setWithdrawRequest] = useState<{ id: number; pointName: string } | null>(null);
  const [withdrawExceptionVisible, setWithdrawExceptionVisible] = useState(false);
  const taskQuery = useQ('TASK', { taskId }, { enabled: validTaskId && me?.channel === 'MOBILE' });
  const parsedTask = taskDetailSchema.safeParse(taskQuery.data);
  const task = parsedTask.success ? parsedTask.data : null;
  const project = task ? me?.projects.find((item) => item.id === task.projectId) : null;
  const checklistAction = task?.allowedActions.find((action) => action.action === 'CHECKLIST');
  const canUseScreen = Boolean(checklistAction?.enabled) && me?.channel === 'MOBILE';
  const blockersQuery = useQ('TASK_START_BLOCKERS', { taskId }, { enabled: task !== null && canUseScreen });
  const parsedBlockers = blockersSchema.safeParse(blockersQuery.data);
  const blockers = parsedBlockers.success ? parsedBlockers.data : [];
  const predecessorBlockers = blockers.filter((blocker) => blocker.kind === 'PREDECESSOR');
  const beforePointBlockers = blockers.filter((blocker) => blocker.kind === 'BEFORE_POINT');
  const saveChecklist = useCmd('CHECKLIST_SAVE', { invalidate: ['TASK', 'TASK_START_BLOCKERS', 'MY_CREW_TASKS'] });
  const requestInspection = useCmd('INSPECTION_REQUEST_BEFORE', { invalidate: ['TASK', 'TASK_START_BLOCKERS', 'INSPECTION_QUEUE'] });
  const withdrawInspection = useCmd('INSPECTION_REQUEST_WITHDRAW', { invalidate: ['TASK', 'TASK_START_BLOCKERS', 'INSPECTION_QUEUE'] });
  const withdrawException = useCmd('EXCEPTION_WITHDRAW', { invalidate: ['TASK', 'TASK_START_BLOCKERS', 'MY_CREW_TASKS'] });

  useEffect(() => {
    if (!task) return;
    setEntries(Object.fromEntries(task.checklist.map((item) => [item.itemId, { result: item.result, note: item.note ?? '' }])));
  }, [taskQuery.data]);

  const mandatoryFailures = useMemo(() => task?.checklist.filter((item) => {
    const result = entries[item.itemId]?.result ?? item.result;
    return item.isMandatory && !item.waived && result === CHECKLIST_RESULTS[1];
  }) ?? [], [entries, task]);
  const changedItems = useMemo(() => task?.checklist.flatMap((item) => {
    const current = entries[item.itemId] ?? { result: item.result, note: item.note ?? '' };
    if (current.result === null) return [];
    if (current.result === item.result && current.note === (item.note ?? '')) return [];
    return [{ checklistItemId: item.itemId, result: current.result, ...(current.note.trim() ? { note: current.note.trim() } : {}) }];
  }) ?? [], [entries, task]);

  function updateEntry(itemId: number, update: Partial<ChecklistEntry>) {
    setEntries((current) => ({
      ...current,
      [itemId]: {
        ...(current[itemId] ?? { result: null, note: '' }),
        ...update,
      },
    }));
    setMessage(null);
    setErrorMessage(null);
  }

  async function save() {
    if (!task || changedItems.length === 0) return;
    try {
      await saveChecklist.mutateAsync({ taskId: task.id, items: changedItems });
      setMessage('Đã lưu kết quả rà điều kiện bắt đầu.');
      setErrorMessage(null);
    } catch (cause) {
      setErrorMessage(cause instanceof Error ? cause.message : 'Không thể lưu kết quả rà điều kiện bắt đầu.');
    }
  }

  async function requestBeforeInspection(inspectionPointId: number) {
    if (!task) return;
    try {
      await requestInspection.mutateAsync({ taskId: task.id, inspectionPointId, ...(requestNote.trim() ? { note: requestNote.trim() } : {}) });
      setRequestPointId(null);
      setRequestNote('');
      setMessage('Đã gửi yêu cầu kiểm mốc trước thi công.');
      setErrorMessage(null);
    } catch (cause) {
      setErrorMessage(cause instanceof Error ? cause.message : 'Không thể gửi yêu cầu kiểm mốc.');
    }
  }

  async function confirmWithdrawInspection() {
    if (withdrawRequest === null) return;
    try {
      await withdrawInspection.mutateAsync({ requestId: withdrawRequest.id });
      setWithdrawRequest(null);
      setMessage('Đã rút yêu cầu kiểm mốc.');
      setErrorMessage(null);
    } catch (cause) {
      setWithdrawRequest(null);
      setErrorMessage(cause instanceof Error ? cause.message : 'Không thể rút yêu cầu kiểm mốc.');
    }
  }

  async function confirmWithdrawException(reason: string) {
    const exception = task?.exceptions.find((item) => item.status === EXCEPTION_STATUSES[0]);
    if (!exception) return;
    try {
      await withdrawException.mutateAsync({ exceptionId: exception.id, reason });
      setWithdrawExceptionVisible(false);
      setMessage('Đã rút yêu cầu ngoại lệ.');
      setErrorMessage(null);
    } catch (cause) {
      setErrorMessage(cause instanceof Error ? cause.message : 'Không thể rút yêu cầu ngoại lệ.');
    }
  }

  if (!validTaskId) return <Text style={styles.state}>Không tìm thấy Công việc.</Text>;
  if (taskQuery.isLoading) return <ActivityIndicator style={styles.loading} color={color.primary} />;
  if (taskQuery.error || !task) return <Text accessibilityRole="alert" style={styles.error}>{taskQuery.error instanceof Error ? taskQuery.error.message : 'Không tải được Công việc.'}</Text>;
  if (!canUseScreen) return <Text style={styles.state}>Màn hình này dành cho Tổ trưởng trên Mobile.</Text>;

  const requestAction = task.allowedActions.find((action) => action.action === 'REQUEST_INSPECTION');
  const withdrawAction = task.allowedActions.find((action) => action.action === 'WITHDRAW_INSPECTION_REQUEST');
    const exceptionAction = task.allowedActions.find((action) => action.action === 'EXCEPTION_REQUEST');
    const withdrawExceptionAction = task.allowedActions.find((action) => action.action === 'EXCEPTION_WITHDRAW');
    const latestException = task.exceptions[0] ?? null;
    const hasExceptionCandidate = hasRequestableExceptionItem(task, blockers);
  const beforePoints = task.points.filter((point) => point.timing === POINT_TIMINGS[0]);
    const requestDialogPoint = beforePoints.find((point) => point.id === requestPointId) ?? null;

  return (
    <View style={styles.page}>
      <View style={styles.header}>
        <Pressable accessibilityRole="button" accessibilityLabel="Quay lại Công việc" onPress={() => router.push(`/m/tasks/${task.id}` as never)} style={styles.back}>
          <Text style={styles.backText}>‹</Text>
        </Pressable>
        <View style={styles.headerText}>
          <Text numberOfLines={1} style={styles.headerTitle}>{SCREEN.name} · {task.code}</Text>
          <Text numberOfLines={1} style={styles.headerSubtitle}>{project?.name ?? 'Dự án'}</Text>
        </View>
      </View>

      <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
        {message ? <Text accessibilityLiveRegion="polite" style={styles.message}>{message}</Text> : null}
        {errorMessage ? <Text accessibilityRole="alert" style={styles.error}>{errorMessage}</Text> : null}
        {blockersQuery.error ? <Text accessibilityRole="alert" style={styles.error}>{blockersQuery.error instanceof Error ? blockersQuery.error.message : 'Không tải được điều kiện còn thiếu.'}</Text> : null}
        {exceptionAction?.enabled && !hasExceptionCandidate && !blockersQuery.isLoading && !blockersQuery.error
          ? <Text accessibilityLiveRegion="polite" style={styles.warningText}>{noEligibleExceptionMessage(task, blockers)}</Text>
          : null}

        {latestException ? <View style={styles.exceptionSummaryCard}>
          <View style={styles.exceptionSummaryHeader}>
            <Text style={styles.summaryTitle}>Tóm tắt ngoại lệ</Text>
            <StatusChip label={EXCEPTION_STATUS_LABEL[latestException.status]} colorName={exceptionStatusColor(latestException.status)} />
          </View>
          <Text style={styles.summaryText}>Điều kiện xin miễn: {latestException.items.map((item) => item.description).join('; ')}</Text>
          <Text style={styles.summaryText}>Lý do: {latestException.reason}</Text>
          <Text style={styles.summaryText}>Gửi lúc {fmtDateTime(latestException.requestedAt)} · {latestException.requestedByName}</Text>
          {latestException.decidedAt ? <>
            <Text style={styles.summaryText}>Quản lý dự án xét lúc {fmtDateTime(latestException.decidedAt)} · {latestException.decidedByName ?? 'Tài khoản không còn hiệu lực'}</Text>
            {latestException.decisionNote ? <Text style={styles.summaryText}>Ý kiến: {latestException.decisionNote}</Text> : null}
          </> : null}
          {latestException.closedAt ? <Text style={styles.summaryText}>Đóng lúc {fmtDateTime(latestException.closedAt)} · {latestException.closeReason}</Text> : null}
        </View> : null}

          <View style={[styles.summaryCard, mandatoryFailures.length + predecessorBlockers.length + beforePointBlockers.length > 0 && styles.summaryCardWarning]}>
            <Text style={styles.summaryTitle}>
              {blockersQuery.isLoading
                ? 'Đang tải điều kiện bắt đầu…'
                : blockersQuery.error
                  ? 'Chưa thể xác định điều kiện bắt đầu'
                  : mandatoryFailures.length + predecessorBlockers.length + beforePointBlockers.length > 0
                    ? `Còn thiếu ${mandatoryFailures.length + predecessorBlockers.length + beforePointBlockers.length} điều kiện bắt đầu`
                    : 'Đã đủ điều kiện bắt đầu'}
            </Text>
            <Text style={styles.summaryText}>Mục checklist bắt buộc chưa đạt: {mandatoryFailures.length}</Text>
            <Text style={styles.summaryText}>Việc tiền nhiệm chưa Hoàn tất: {predecessorBlockers.length}</Text>
            <Text style={styles.summaryText}>Mốc kiểm trước thi công chưa Đạt: {beforePointBlockers.length}</Text>
            {mandatoryFailures.map((item) => <Text key={item.itemId} style={styles.warningText}>{CHECKLIST_GROUP_LABEL[item.group]} – {item.content}: {CHECKLIST_RESULT_LABEL[CHECKLIST_RESULTS[1]]}</Text>)}
            {predecessorBlockers.map((blocker, index) => <Text key={`${blocker.kind}-${blocker.refId ?? index}`} style={styles.warningText}>{blocker.description}</Text>)}
            {beforePointBlockers.map((blocker, index) => <Text key={`${blocker.kind}-${blocker.refId ?? index}`} style={styles.warningText}>{blocker.description}</Text>)}
          </View>

        {CHECKLIST_GROUPS.map((group) => {
          const items = task.checklist.filter((item) => item.group === group);
          return (
            <View key={group} style={styles.groupCard}>
              <Text style={styles.groupTitle}>{CHECKLIST_GROUP_LABEL[group]}</Text>
              {items.length === 0 ? <Text style={styles.emptyGroup}>Chưa có mục checklist.</Text> : items.map((item) => {
                const entry = entries[item.itemId] ?? { result: item.result, note: item.note ?? '' };
                const isFailedMandatory = item.isMandatory && !item.waived && entry.result === CHECKLIST_RESULTS[1];
                return (
                  <View key={item.itemId} style={styles.item}>
                    <Text style={styles.itemText}>{item.content}</Text>
                    {item.isMandatory ? <Text style={styles.required}>Bắt buộc</Text> : null}
                    {exceptionItemStatus(item.itemId, item.waived, task.exceptions) ? <StatusChip
                      label={EXCEPTION_ITEM_STATUS_LABEL[exceptionItemStatus(item.itemId, item.waived, task.exceptions)!]!}
                      colorName={exceptionStatusColor(exceptionItemStatus(item.itemId, item.waived, task.exceptions)!)}
                    /> : null}
                    {!item.waived ? (
                      <View style={styles.resultChoices}>
                        {CHECKLIST_RESULTS.map((result, index) => {
                          const selected = entry.result === result;
                          return (
                            <Pressable key={result} accessibilityRole="radio" accessibilityState={{ checked: selected }} onPress={() => updateEntry(item.itemId, { result })} style={[styles.resultChoice, index < CHECKLIST_RESULTS.length - 1 && styles.resultChoiceTrailingSpace, selected && styles.resultChoiceSelected]}>
                              <Text style={[styles.resultChoiceText, selected && styles.resultChoiceTextSelected]}>{CHECKLIST_RESULT_LABEL[result]}</Text>
                            </Pressable>
                          );
                        })}
                      </View>
                    ) : (
                      <View style={styles.resultChoices}>
                        <Text style={styles.secondaryText}>Nếu rà lại thấy điều kiện đã Đạt, ghi nhận kết quả Đạt để cập nhật mục này.</Text>
                        <Pressable
                          accessibilityRole="radio"
                          accessibilityState={{ checked: entry.result === CHECKLIST_RESULTS[0] }}
                          onPress={() => updateEntry(item.itemId, { result: CHECKLIST_RESULTS[0] })}
                          style={[styles.resultChoice, entry.result === CHECKLIST_RESULTS[0] && styles.resultChoiceSelected]}
                        >
                          <Text style={[styles.resultChoiceText, entry.result === CHECKLIST_RESULTS[0] && styles.resultChoiceTextSelected]}>
                            {CHECKLIST_RESULT_LABEL[CHECKLIST_RESULTS[0]]}
                          </Text>
                        </Pressable>
                      </View>
                    )}
                    <View style={styles.itemActions}>
                      <Pressable accessibilityRole="button" onPress={() => setExpandedNotes((current) => ({ ...current, [item.itemId]: !current[item.itemId] }))}>
                        <Text style={styles.link}>{expandedNotes[item.itemId] ? 'Ẩn ghi chú' : 'Ghi chú'}</Text>
                      </Pressable>
                      {isFailedMandatory ? (
                        <Pressable accessibilityRole="link" onPress={() => router.push(`/m/tasks/${task.id}/issue-new?checklistItemId=${item.itemId}` as never)}>
                          <Text style={styles.link}>Ghi vướng mắc ›</Text>
                        </Pressable>
                      ) : null}
                    </View>
                    {expandedNotes[item.itemId] ? <TextInput value={entry.note} onChangeText={(note) => updateEntry(item.itemId, { note })} multiline placeholder="Ghi chú" style={styles.noteInput} /> : null}
                  </View>
                );
              })}
              {group === predecessorGroup ? (
                <View style={styles.predecessorSummary}>
                  <Text style={styles.subTitle}>Việc tiền nhiệm trong hệ thống</Text>
                  {task.predecessors.length === 0 ? <Text style={styles.secondaryText}>Không có</Text> : task.predecessors.map((predecessor) => (
                    <View key={predecessor.id} style={styles.predecessorRow}>
                      <Text style={styles.secondaryText}>{predecessor.code} · {predecessor.name}</Text>
                      <Text style={styles.predecessorStatus}>{TASK_STATUS_LABEL[predecessor.status]}</Text>
                      {predecessorExceptionStatus(predecessor.id, task.exceptions) ? <StatusChip
                        label={EXCEPTION_ITEM_STATUS_LABEL[predecessorExceptionStatus(predecessor.id, task.exceptions)!]!}
                        colorName={exceptionStatusColor(predecessorExceptionStatus(predecessor.id, task.exceptions)!)}
                      /> : null}
                    </View>
                  ))}
                </View>
              ) : null}
            </View>
          );
        })}

        <View style={styles.groupCard}>
          <Text style={styles.groupTitle}>Mốc kiểm trước thi công</Text>
          {beforePoints.length === 0 ? <Text style={styles.secondaryText}>Loại công việc này chưa có mốc kiểm trước thi công.</Text> : beforePoints.map((point) => {
            const waiting = point.waitingRequest?.status === INSPECTION_REQUEST_STATUSES[0];
              const hasOpenRequest = point.waitingRequest !== null;
              const canRequest = Boolean(requestAction?.enabled) && !hasOpenRequest && point.latestConclusion !== CONCLUSIONS[0];
              const latestInspection = point.inspections.find((inspection) => inspection.applyStatus !== APPLY_STATUSES[2] && inspection.conclusion === point.latestConclusion)
                  ?? point.inspections.find((inspection) => inspection.applyStatus !== APPLY_STATUSES[2]);
            return (
              <View key={point.id} style={styles.point}>
                <Text style={styles.itemText}>{point.name}</Text>
                  {point.latestConclusion ? <Text style={styles.secondaryText}>Kết quả gần nhất: {CONCLUSION_LABEL[point.latestConclusion]}</Text> : null}
                    {point.waitingRequest ? <>
                      <Text style={[styles.pending, point.waitingRequest.status === INSPECTION_REQUEST_STATUSES[1] && styles.onHold]}>{INSPECTION_REQUEST_STATUS_LABEL[point.waitingRequest.status]}</Text>
                    <Text style={styles.secondaryText}>Gửi {fmtDateTime(point.waitingRequest.queuedAt)}. {waiting ? 'Đang chờ thì không gửi thêm; rút được khi QC chưa ghi kết quả.' : 'Đang tạm giữ, chưa thể rút yêu cầu.'}</Text>
                  </> : null}
                  {point.latestConclusion === CONCLUSIONS[1] && latestInspection ? (
                    <Pressable accessibilityRole="link" onPress={() => router.push(`/m/inspections/${latestInspection.id}` as never)}>
                      <Text style={styles.link}>Xem lỗi ›</Text>
                    </Pressable>
                  ) : null}
                  {requestAction && canRequest ? <Button kind="secondary" size="compact" label={requestAction.label} disabled={requestInspection.isPending} onPress={() => { setRequestNote(''); setRequestPointId(point.id); }} /> : null}
                  {withdrawAction?.enabled && waiting && point.waitingRequest ? <Button kind="secondary" size="compact" label={withdrawAction.label} disabled={withdrawInspection.isPending} onPress={() => setWithdrawRequest({ id: point.waitingRequest!.id, pointName: point.name })} /> : null}
                {point.criteria.map((criterion) => <Text key={criterion.id} style={styles.secondaryText}>• {criterion.content}{criterion.methodTolerance ? ` · ${criterion.methodTolerance}` : ''}</Text>)}
              </View>
            );
          })}
        </View>
      </ScrollView>

      <View style={styles.bottomBar}>
        <Button label="Lưu" disabled={!checklistAction?.enabled || changedItems.length === 0 || saveChecklist.isPending} onPress={() => void save()} />
          {withdrawExceptionAction?.enabled ? <Button kind="secondary" label={withdrawExceptionAction.label} onPress={() => setWithdrawExceptionVisible(true)} /> : null}
          {exceptionAction?.enabled && hasExceptionCandidate ? <Button kind="secondary" label={exceptionAction.label} onPress={() => router.push(`/m/tasks/${task.id}/exception` as never)} /> : null}
      </View>

      <ConfirmDialog
        visible={withdrawExceptionVisible}
        title="Rút yêu cầu ngoại lệ?"
        message="Yêu cầu đang chờ sẽ được rút khỏi hàng chờ của Quản lý dự án."
        requireReason
        noteLabel="Lý do rút *"
        notePlaceholder="Nhập lý do rút, tối đa 255 ký tự"
        noteMaxLength={255}
        confirmLabel="Rút yêu cầu"
        onCancel={() => setWithdrawExceptionVisible(false)}
        onConfirm={(reason) => void confirmWithdrawException(reason)}
      />

      <ConfirmDialog
          visible={withdrawRequest !== null}
        title="Rút yêu cầu kiểm mốc?"
          message={withdrawRequest ? `Mốc ${withdrawRequest.pointName} rời hàng chờ của QC. Trạng thái Công việc giữ nguyên Đã tiếp nhận.` : ''}
          onCancel={() => setWithdrawRequest(null)}
        onConfirm={() => void confirmWithdrawInspection()}
      />

        <Modal transparent visible={requestDialogPoint !== null} animationType="fade" onRequestClose={() => setRequestPointId(null)}>
          <View style={styles.dialogOverlay}>
            <View style={styles.dialog}>
              <Text style={styles.dialogTitle}>Yêu cầu kiểm mốc?</Text>
              <Text style={styles.dialogMessage}>{requestDialogPoint ? `Mốc ${requestDialogPoint.name} của ${task.code} vào hàng chờ kiểm của QC. Trạng thái Công việc giữ nguyên.` : ''}</Text>
              <View style={styles.dialogNote}>
                <Text style={styles.dialogLabel}>Ghi chú (không bắt buộc)</Text>
                <TextInput
                  value={requestNote}
                  onChangeText={setRequestNote}
                  placeholder="Nhập ghi chú"
                  maxLength={255}
                  multiline
                  style={styles.dialogInput}
                />
              </View>
              {errorMessage ? <Text accessibilityRole="alert" style={styles.error}>{errorMessage}</Text> : null}
              <View style={styles.dialogActions}>
                <Button kind="secondary" label="Quay lại" onPress={() => setRequestPointId(null)} />
                <Button label="Xác nhận" disabled={requestInspection.isPending} onPress={() => requestDialogPoint && void requestBeforeInspection(requestDialogPoint.id)} />
              </View>
            </View>
          </View>
        </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: color.bgMuted },
  header: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, borderBottomWidth: 1, borderColor: color.border, backgroundColor: color.bg },
  back: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  backText: { color: color.text, fontFamily: font.family, fontSize: 28, lineHeight: 36 },
  headerText: { flex: 1, minWidth: 0 },
  headerTitle: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '600' },
  headerSubtitle: { color: color.textMuted, fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  scroll: { flex: 1 },
  content: { gap: 12, padding: 16, paddingBottom: 20 },
    summaryCard: { gap: 8, padding: 16, borderRadius: 12, backgroundColor: color.bg },
    exceptionSummaryCard: { gap: 8, padding: 16, borderWidth: 1, borderColor: color.border, borderRadius: 12, backgroundColor: color.bg },
    exceptionSummaryHeader: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
    summaryCardWarning: { backgroundColor: '#FFEDD5' },
    summaryTitle: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '600' },
    summaryText: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  warningText: { color: '#9A3412', fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  groupCard: { gap: 16, padding: 16, borderRadius: 12, backgroundColor: color.bg },
  groupTitle: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '600' },
  emptyGroup: { color: color.textMuted, fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  item: { gap: 8 },
  itemText: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  required: { color: '#9A3412', fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '500' },
  resultChoices: { flexDirection: 'row' },
  resultChoice: { flex: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8, borderWidth: 1, borderColor: color.border, borderRadius: 8, backgroundColor: color.bg },
  resultChoiceTrailingSpace: { marginRight: 12 },
  resultChoiceSelected: { borderWidth: 2, borderColor: color.primary, backgroundColor: color.primaryLight },
  resultChoiceText: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '600', textAlign: 'center' },
  resultChoiceTextSelected: { color: color.primary },
  itemActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 16 },
  link: { color: color.primary, fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '600' },
  noteInput: { minHeight: 72, borderWidth: 1, borderColor: color.border, borderRadius: 8, padding: 12, color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24, outlineWidth: 0 },
  predecessorSummary: { gap: 8, paddingTop: 12, borderTopWidth: 1, borderColor: color.border },
  subTitle: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '500' },
  predecessorRow: { gap: 4 },
  predecessorStatus: { color: color.textMuted, fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  secondaryText: { color: color.textMuted, fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  point: { gap: 8, paddingVertical: 8, borderTopWidth: 1, borderColor: color.border },
  pending: { alignSelf: 'flex-start', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12, overflow: 'hidden', color: '#92400E', backgroundColor: '#FEF3C7', fontFamily: font.family, fontSize: 16, lineHeight: 24 },
    onHold: { color: color.textMuted, backgroundColor: '#E5E7EB' },
  bottomBar: { gap: 12, paddingHorizontal: 16, paddingVertical: 12, borderTopWidth: 1, borderColor: color.border, backgroundColor: color.bg },
  message: { color: '#166534', fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  error: { color: '#991B1B', fontFamily: font.family, fontSize: 16, lineHeight: 24 },
    dialogOverlay: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 16, backgroundColor: 'rgba(0,0,0,0.45)' },
    dialog: { width: '100%', maxWidth: 400, gap: 16, padding: 20, borderRadius: 12, backgroundColor: color.bg },
    dialogTitle: { color: color.text, fontFamily: font.family, fontSize: 18, lineHeight: 26, fontWeight: '700' },
    dialogMessage: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24 },
    dialogNote: { gap: 6 },
    dialogLabel: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '500' },
    dialogInput: { minHeight: 96, borderWidth: 1, borderColor: color.border, borderRadius: 8, padding: 12, color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24, outlineWidth: 0 },
    dialogActions: { flexDirection: 'row', gap: 8 },
  loading: { flex: 1 },
  state: { padding: 16, color: color.text, fontFamily: font.family, fontSize: 16 },
});

function exceptionItemStatus(itemId: number, waived: boolean, exceptions: Array<{ status: ExceptionStatus; items: Array<{ kind: 'CHECKLIST' | 'PREDECESSOR'; refId: number }> }>): ExceptionStatus | null {
  if (waived) return EXCEPTION_STATUSES[1];
  const exception = exceptions.find((item) => item.items.some((exceptionItem) => exceptionItem.kind === 'CHECKLIST' && exceptionItem.refId === itemId));
  return exception && hasExceptionItemStatusLabel(exception.status) ? exception.status : null;
}

function predecessorExceptionStatus(taskId: number, exceptions: Array<{ status: ExceptionStatus; items: Array<{ kind: 'CHECKLIST' | 'PREDECESSOR'; refId: number }> }>): ExceptionStatus | null {
  const exception = exceptions.find((item) => item.items.some((exceptionItem) => exceptionItem.kind === 'PREDECESSOR' && exceptionItem.refId === taskId));
  return exception && hasExceptionItemStatusLabel(exception.status) ? exception.status : null;
}

function hasExceptionItemStatusLabel(status: ExceptionStatus): status is keyof typeof EXCEPTION_ITEM_STATUS_LABEL {
  return Object.prototype.hasOwnProperty.call(EXCEPTION_ITEM_STATUS_LABEL, status);
}

function exceptionStatusColor(status: ExceptionStatus): 'orange' | 'green' | 'red' | 'gray' {
  if (status === EXCEPTION_STATUSES[0]) return 'orange';
  if (status === EXCEPTION_STATUSES[1]) return 'green';
  if (status === EXCEPTION_STATUSES[2]) return 'red';
  return 'gray';
}
