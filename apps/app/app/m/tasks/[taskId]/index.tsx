import { useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { useNetInfo } from '@react-native-community/netinfo';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import {
  APPLY_STATUS_LABEL,
  CHECKLIST_GROUP_LABEL,
  CHECKLIST_RESULT_LABEL,
  CONCLUSION_LABEL,
  INSPECTION_REQUEST_STATUS_LABEL,
  INSPECTION_REQUEST_TYPE_LABEL,
  POINT_TIMING_LABEL,
    REVIEW_PROPOSAL_LABEL,
  REVIEW_REASON_LABEL,
    REVIEW_STATUS_LABEL,
  TASK_STATUS_LABEL,
  taskDetailSchema,
  type Blocker,
} from '@vinacon/shared';
import { ApiClientError } from '../../../../src/api/client';
import { useCmd, useQ } from '../../../../src/api/hooks';
import { useSession } from '../../../../src/session';
import { queueTaskReportDone } from '../../../../src/offline/task-report-done';
import { flushOutbox } from '../../../../src/offline/sync';
import { fmtDate, fmtDateTime, fmtQty } from '../../../../src/format';
import { Button } from '../../../../src/ui/Button';
import { ConfirmDialog } from '../../../../src/ui/ConfirmDialog';
import { RefusalDialog } from '../../../../src/ui/RefusalDialog';
import { StatusChip } from '../../../../src/ui/StatusChip';
import { TaskStatusChip } from '../../../../src/ui/TaskStatusChip';
import { TaskActionSheet } from '../../../../src/ui/TaskActionSheet';
import { WarningChips } from '../../../../src/ui/WarningChips';
import { color, font } from '../../../../src/ui/theme';

export default function TaskDetailScreen() {
  const { taskId: rawTaskId } = useLocalSearchParams<{ taskId: string }>();
  const taskId = Number(rawTaskId);
  const validTaskId = Number.isSafeInteger(taskId) && taskId > 0;
  const [confirmVisible, setConfirmVisible] = useState(false);
  const [reportDoneVisible, setReportDoneVisible] = useState(false);
  const [withdrawDoneVisible, setWithdrawDoneVisible] = useState(false);
  const [startConfirmVisible, setStartConfirmVisible] = useState(false);
  const [startRefusal, setStartRefusal] = useState<{ message: string; blockers: Blocker[] } | null>(null);
  const [menuVisible, setMenuVisible] = useState(false);
  const netInfo = useNetInfo();
  const { me } = useSession();
  const queryClient = useQueryClient();
  const connected = netInfo.isConnected !== false && netInfo.isInternetReachable !== false;
  const taskQuery = useQ('TASK', { taskId }, { enabled: validTaskId });
  const accept = useCmd('TASK_ACCEPT', { invalidate: ['TASK', 'MY_CREW_TASKS'] });
  const start = useCmd('TASK_START', { invalidate: ['TASK', 'MY_CREW_TASKS', 'TASK_START_BLOCKERS'] });
  const withdrawDone = useCmd('TASK_WITHDRAW_DONE', { invalidate: ['TASK', 'MY_CREW_TASKS'] });
  const task = taskQuery.data ? taskDetailSchema.parse(taskQuery.data) : null;
  const acceptAction = task?.allowedActions.find((action) => action.action === 'ACCEPT' && action.enabled);
  const startAction = task?.allowedActions.find((action) => action.action === 'START');
  const progressAction = task?.allowedActions.find((action) => action.action === 'UPDATE_PROGRESS' && action.enabled);
  const showStartAction = Boolean(startAction && (startAction.enabled || startAction.blockers.length > 0));

  async function confirmAcceptance() {
    if (!task) return;
    try {
      await accept.mutateAsync({ taskId: task.id });
      setConfirmVisible(false);
    } catch (error) {
      const message = error instanceof ApiClientError ? error.body.error.message : error instanceof Error ? error.message : 'Không thể tiếp nhận Công việc.';
      Alert.alert('Không thể tiếp nhận', message);
    }
  }

  async function confirmReportDone(note: string) {
    if (!task || !me) return;
    try {
      const added = await queueTaskReportDone(me.accountId, task.id, task.code, note);
      setReportDoneVisible(false);
      if (!added) {
        Alert.alert('Đã có trong hàng chờ', 'Báo Thi công xong của Công việc này đang chờ đồng bộ.');
        return;
      }
      if (connected) {
        await flushOutbox(me.accountId);
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ['TASK'] }),
          queryClient.invalidateQueries({ queryKey: ['MY_CREW_TASKS'] }),
        ]);
      }
      Alert.alert('Đã lưu báo cáo', connected
        ? 'Báo cáo đã được đưa vào hàng chờ và sẽ tự đồng bộ.'
        : 'Đang mất kết nối. Báo cáo sẽ tự gửi khi có mạng.');
    } catch (error) {
      Alert.alert('Chưa lưu được', error instanceof Error ? error.message : 'Không thể lưu báo cáo trên thiết bị.');
    }
  }

  async function confirmWithdrawDone() {
    if (!task) return;
    if (!connected) {
      Alert.alert('Cần kết nối', 'Rút lại Thi công xong cần kết nối mạng.');
      return;
    }
    try {
      await withdrawDone.mutateAsync({ taskId: task.id });
      setWithdrawDoneVisible(false);
      Alert.alert('Đã rút lại', 'Công việc đã được chuyển về trạng thái trước khi báo Thi công xong.');
    } catch (error) {
      const message = error instanceof ApiClientError ? error.body.error.message : error instanceof Error ? error.message : 'Không thể rút lại Thi công xong.';
      Alert.alert('Chưa rút lại được', message);
    }
  }

  function chooseStart() {
    if (!task || !startAction || !connected) return;
    if (startAction.blockers.length > 0) {
      setStartRefusal({ message: `Còn thiếu ${startAction.blockers.length} điều kiện:`, blockers: startAction.blockers });
      return;
    }
    if (startAction.enabled) setStartConfirmVisible(true);
  }

  async function confirmStart() {
    if (!task) return;
    if (!connected) {
      Alert.alert('Cần kết nối', 'Bắt đầu Công việc cần kết nối mạng.');
      return;
    }
    try {
      await start.mutateAsync({ taskId: task.id });
      setStartConfirmVisible(false);
    } catch (error) {
      if (error instanceof ApiClientError && error.body.error.code === 'BLOCKED') {
        const blockers = error.body.error.blockers ?? [];
        setStartRefusal({
          message: blockers.length > 0 ? `Còn thiếu ${blockers.length} điều kiện:` : error.body.error.message,
          blockers,
        });
        setStartConfirmVisible(false);
        return;
      }
      const message = error instanceof Error ? error.message : 'Không thể bắt đầu Công việc.';
      Alert.alert('Không thể bắt đầu', message);
    }
  }

  function openStartBlocker(blocker: Blocker) {
    if (!task) return;
    if (blocker.screen === 'MH-M03') router.push(`/m/tasks/${task.id}/checklist` as never);
    else if (blocker.screen === 'MH-M02' && blocker.refId !== null) router.push(`/m/tasks/${blocker.refId}` as never);
    setStartRefusal(null);
  }

  if (!validTaskId) return <Text style={styles.state}>Không tìm thấy Công việc.</Text>;
  if (taskQuery.isLoading) return <ActivityIndicator style={styles.loading} color={color.primary} />;
  if (taskQuery.error || !task) return <Text accessibilityRole="alert" style={styles.error}>{taskQuery.error instanceof Error ? taskQuery.error.message : 'Không tải được chi tiết Công việc.'}</Text>;

  return (
    <View style={styles.page}>
      <View style={styles.header}>
        <Pressable accessibilityRole="button" accessibilityLabel="Quay lại danh sách Công việc" onPress={() => router.back()} style={styles.back}>
          <Text style={styles.backText}>‹</Text>
        </Pressable>
        <Text style={styles.headerTitle}>Chi tiết Công việc</Text>
      </View>

      <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
        <View style={styles.summaryCard}>
          <View style={styles.rowBetween}>
            <Text style={styles.code}>{task.code}</Text>
            <TaskStatusChip status={task.status} />
          </View>
          <Text style={styles.title}>{task.name}</Text>
          <Text style={styles.meta}>{task.areaCode} · {task.areaName}</Text>
          <Text style={styles.meta}>{task.workTypeCode} · {task.workTypeName} · Phiên bản {task.catalogVersionNo}</Text>
          <WarningChips warnings={task.warnings} />
        </View>

        <DetailSection title="Thông tin Công việc">
          <InfoRow label="Ngày bắt đầu" value={fmtDate(task.plannedStartDate)} />
          <InfoRow label="Hạn" value={fmtDate(task.effectiveDueDate)} />
          {task.plannedQuantity !== null && task.unit ? <InfoRow label="Khối lượng" value={fmtQty(task.cumulativeQuantity, task.plannedQuantity, task.unit)} /> : null}
          <InfoRow label="Nội dung" value={task.description || '—'} />
          <InfoRow label="Yêu cầu kỹ thuật" value={task.technicalRequirements || '—'} />
          <InfoRow label="Bản vẽ, tài liệu tham chiếu" value={task.referenceDocuments || '—'} />
        </DetailSection>

        <DetailSection title="Phân công Tổ">
          {task.assignment ? <>
            <InfoRow label="Tổ" value={`${task.assignment.crewName} · ${task.assignment.leaderName ?? 'Chưa có Tổ trưởng'}`} />
            <InfoRow label="Người giao" value={task.assignment.assignedByName} />
            <InfoRow label="Thời điểm giao" value={fmtDateTime(task.assignment.assignedAt)} />
            <InfoRow label="Tiếp nhận" value={task.assignment.acceptedAt ? `${task.assignment.acceptedByName ?? ''} · ${fmtDateTime(task.assignment.acceptedAt)}` : 'Chưa tiếp nhận'} />
          </> : <Text style={styles.meta}>Chưa có phân công Tổ.</Text>}
          {task.status === 'AWAITING_ACCEPTANCE' ? <Text style={styles.note}>Tiếp nhận chưa có nghĩa là Công việc đủ điều kiện bắt đầu.</Text> : null}
        </DetailSection>

        <DetailSection title="Việc tiền nhiệm">
          {task.predecessors.length === 0 ? <Text style={styles.meta}>Không có việc tiền nhiệm.</Text> : task.predecessors.map((predecessor) => (
            <View key={predecessor.id} style={styles.predecessor}>
              <View style={styles.predecessorText}>
                <Text style={styles.itemTitle}>{predecessor.code} · {predecessor.name}</Text>
                <Text style={styles.meta}>{TASK_STATUS_LABEL[predecessor.status]}</Text>
              </View>
            </View>
          ))}
        </DetailSection>

        <DetailSection title="Checklist điều kiện bắt đầu">
          {task.checklist.length === 0 ? <Text style={styles.meta}>Danh mục chưa có mục checklist.</Text> : task.checklist.map((item) => (
            <View key={item.itemId} style={styles.listItem}>
              <View style={styles.itemBody}>
                <Text style={styles.group}>{CHECKLIST_GROUP_LABEL[item.group]}{item.isMandatory ? ' · Bắt buộc' : ''}</Text>
                <Text style={styles.itemTitle}>{item.content}</Text>
                {item.note ? <Text style={styles.meta}>{item.note}</Text> : null}
              </View>
              <StatusChip label={CHECKLIST_RESULT_LABEL[item.waived ? 'WAIVED' : item.result ?? 'NOT_PASS']} colorName={item.waived ? 'orange' : item.result === 'PASS' ? 'green' : 'gray'} />
            </View>
          ))}
        </DetailSection>

        <DetailSection title="Mốc kiểm và tiêu chí">
          {task.points.length === 0 ? <Text style={styles.meta}>Danh mục chưa có mốc kiểm.</Text> : task.points.map((point) => (
            <View key={point.id} style={styles.pointCard}>
              <View style={styles.rowBetween}>
                <Text style={styles.itemTitle}>{point.name}</Text>
                {point.latestConclusion ? <StatusChip label={CONCLUSION_LABEL[point.latestConclusion]} colorName={point.latestConclusion === 'PASS' ? 'green' : 'red'} /> : null}
              </View>
              <Text style={styles.group}>{POINT_TIMING_LABEL[point.timing]}</Text>
              {point.waitingRequest ? <Text style={styles.meta}>
                {INSPECTION_REQUEST_TYPE_LABEL[point.waitingRequest.isSupplementary ? 'SUPPLEMENTARY' : point.waitingRequest.type]} · {INSPECTION_REQUEST_STATUS_LABEL[point.waitingRequest.status]}
              </Text> : null}
              {point.criteria.map((criterion) => (
                <View key={criterion.id} style={styles.criterion}>
                  <Text style={styles.body}>{criterion.content}</Text>
                  {criterion.methodTolerance ? <Text style={styles.meta}>{criterion.methodTolerance}</Text> : null}
                </View>
              ))}
              {point.inspections.filter((inspection) => APPLY_STATUS_LABEL[inspection.applyStatus] !== null).map((inspection) => (
                  <View key={inspection.id} style={styles.inspectionSummary}>
                    <Text style={styles.note}>{APPLY_STATUS_LABEL[inspection.applyStatus]}</Text>
                    {inspection.conclusion === 'FAIL' ? (
                      <Pressable accessibilityRole="link" onPress={() => router.push(`/m/inspections/${inspection.id}` as never)}>
                        <Text style={styles.link}>Xem lỗi ›</Text>
                      </Pressable>
                    ) : null}
                  </View>
              ))}
            </View>
          ))}
        </DetailSection>

          <DetailSection title="Nhật ký">
            {task.dailyLogs.length === 0 ? <Text style={styles.meta}>Chưa có nhật ký.</Text> : task.dailyLogs.map((log) => (
              <View key={log.id} style={styles.logItem}>
                <Text style={styles.meta}>{fmtDate(log.logDate)} · {fmtDateTime(log.recordedAt)} · {log.recordedByName}</Text>
                <Text style={styles.body}>{log.content}</Text>
                {log.workerCount !== null ? <Text style={styles.meta}>Số người: {log.workerCount}</Text> : null}
                {!log.applied ? <Text style={styles.note}>Chưa áp dụng</Text> : null}
                {log.correctsLogId !== null ? <Text style={styles.note}>Đính chính nhật ký #{log.correctsLogId}</Text> : null}
                {log.applied && task.allowedActions.some((action) => action.action === 'WRITE_LOG' && action.enabled)
                  ? <Pressable accessibilityRole="button" onPress={() => router.push(`/m/tasks/${task.id}/log?correctsLogId=${log.id}` as never)} style={styles.logAction}>
                    <Text style={styles.link}>Ghi đính chính ›</Text>
                  </Pressable>
                  : null}
              </View>
            ))}
          </DetailSection>

        {task.pendingReview ? <DetailSection title="Yêu cầu xem xét">
            <InfoRow label="Trạng thái" value={REVIEW_STATUS_LABEL.PENDING} />
          <InfoRow label="Lý do" value={REVIEW_REASON_LABEL[task.pendingReview.reasonCode]} />
            <InfoRow label="Đề xuất" value={task.pendingReview.proposal ? REVIEW_PROPOSAL_LABEL[task.pendingReview.proposal] : 'Không có'} />
          <InfoRow label="Ghi chú" value={task.pendingReview.note || '—'} />
        </DetailSection> : null}
      </ScrollView>

        {acceptAction || showStartAction || progressAction || task.allowedActions.some((action) => !action.primary) ? <View style={styles.bottomBar}>
            {acceptAction ? <Button style={styles.primaryButton} label={acceptAction.label} onPress={() => setConfirmVisible(true)} /> : null}
            {progressAction ? <Button style={styles.primaryButton} label={progressAction.label} onPress={() => router.push(`/m/tasks/${task.id}/progress` as never)} /> : null}
            {showStartAction ? <Button
              style={styles.primaryButton}
              label={!connected ? 'Bắt đầu · Cần kết nối' : startAction!.label}
              kind={connected ? 'primary' : 'disabled'}
              disabled={!connected}
              onPress={chooseStart}
            /> : null}
            {task.allowedActions.some((action) => !action.primary) ? <Button style={styles.menuButton} kind="secondary" label="Thao tác" onPress={() => setMenuVisible(true)} /> : null}
      </View> : null}

        <TaskActionSheet
          visible={menuVisible}
          taskCode={task.code}
          taskName={task.name}
            actions={task.allowedActions.map((action) => action.action === 'WITHDRAW_DONE' && !connected
              ? { ...action, enabled: false, disabledReason: 'Cần kết nối' }
              : action)}
          onClose={() => setMenuVisible(false)}
          onAction={(action) => {
            setMenuVisible(false);
                if (action.action === 'UPDATE_PROGRESS') {
                  router.push(`/m/tasks/${task.id}/progress` as never);
                } else if (action.action === 'REPORT_DONE') {
                  setReportDoneVisible(true);
                } else if (action.action === 'EXCEPTION_REQUEST') {
                router.push(`/m/tasks/${task.id}/exception` as never);
              } else if (action.action === 'EXCEPTION_DECIDE') {
                router.push(`/m/p/${task.projectId}/exceptions` as never);
                } else if (action.action === 'WRITE_LOG') {
                  router.push(`/m/tasks/${task.id}/log` as never);
                } else if (action.action === 'CREATE_ISSUE') {
                  router.push(`/m/tasks/${task.id}/issue-new` as never);
                } else if (action.action === 'WITHDRAW_DONE') {
                  if (!connected) Alert.alert('Cần kết nối', 'Rút lại Thi công xong cần kết nối mạng.');
                  else setWithdrawDoneVisible(true);
              } else if (action.action === 'CHECKLIST' || action.action === 'REQUEST_INSPECTION' || action.action === 'WITHDRAW_INSPECTION_REQUEST') {
                router.push(`/m/tasks/${task.id}/checklist` as never);
              }
            if (action.action === 'REVIEW_REQUEST' || action.action === 'REVIEW_WITHDRAW') {
              router.push(`/m/tasks/${task.id}/review-request` as never);
            }
              if (action.action === 'REVIEW_DECIDE') {
                router.push(`/m/p/${task.projectId}/review-requests` as never);
              }
          }}
        />

      <ConfirmDialog
        visible={confirmVisible}
        title={`Tiếp nhận ${task.code}?`}
        message={`Xác nhận Tổ của bạn tiếp nhận Công việc “${task.name}”. Việc tiếp nhận chưa có nghĩa là Công việc đủ điều kiện bắt đầu.`}
        onCancel={() => setConfirmVisible(false)}
        onConfirm={() => void confirmAcceptance()}
      />
      <ConfirmDialog
        visible={reportDoneVisible}
        title={`Báo Thi công xong ${task.code}?`}
        message={`Xác nhận Tổ của bạn đã thi công xong Công việc “${task.name}”. QC sẽ nhận yêu cầu kiểm tra sau thi công.`}
        noteLabel="Ghi chú (không bắt buộc)"
        notePlaceholder="Nhập ghi chú, tối đa 255 ký tự"
        noteMaxLength={255}
        onCancel={() => setReportDoneVisible(false)}
        onConfirm={(note) => void confirmReportDone(note)}
      />
      <ConfirmDialog
        visible={withdrawDoneVisible}
        title={`Rút lại Thi công xong ${task.code}?`}
        message={`Công việc “${task.name}” sẽ trở về trạng thái trước lần báo Thi công xong gần nhất. Chỉ rút được trước khi QC ghi lần kiểm.`}
        onCancel={() => setWithdrawDoneVisible(false)}
        onConfirm={() => void confirmWithdrawDone()}
      />
        <ConfirmDialog
          visible={startConfirmVisible}
          title={`Bắt đầu ${task.code}?`}
          message="Đã đủ điều kiện bắt đầu. Công việc chuyển sang Đang thực hiện. Điều phối viên phụ trách khu vực sẽ nhận thông báo."
          onCancel={() => setStartConfirmVisible(false)}
          onConfirm={() => void confirmStart()}
        />
        <RefusalDialog
          visible={startRefusal !== null}
          title={`Chưa bắt đầu được ${task.code}`}
          tone="danger"
          closeLabel="Quay lại"
          message={startRefusal?.message ?? ''}
          blockers={startRefusal?.blockers ?? []}
          onClose={() => setStartRefusal(null)}
          onOpenBlocker={openStartBlocker}
        />
    </View>
  );
}

function DetailSection({ title, children }: { title: string; children: React.ReactNode }) {
  return <View style={styles.section}><Text style={styles.sectionTitle}>{title}</Text><View style={styles.sectionBody}>{children}</View></View>;
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return <View style={styles.infoRow}><Text style={styles.meta}>{label}</Text><Text style={styles.body}>{value}</Text></View>;
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: color.bgMuted },
  scroll: { flex: 1 },
  header: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 12, borderBottomWidth: 1, borderColor: color.border, backgroundColor: color.bg },
  back: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  backText: { color: color.primary, fontSize: 34, lineHeight: 40 },
  headerTitle: { color: color.text, fontFamily: font.family, fontSize: 18, lineHeight: 26, fontWeight: '700' },
  content: { gap: 12, padding: 16, paddingBottom: 24 },
  summaryCard: { gap: 10, padding: 16, borderWidth: 1, borderColor: color.border, borderRadius: 12, backgroundColor: color.bg },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  code: { color: color.textMuted, fontFamily: font.family, fontSize: 14, lineHeight: 20, fontWeight: '600' },
  title: { color: color.text, fontFamily: font.family, fontSize: 20, lineHeight: 28, fontWeight: '700' },
  section: { gap: 10, padding: 16, borderRadius: 12, backgroundColor: color.bg },
  sectionTitle: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '700' },
  sectionBody: { gap: 12 },
  infoRow: { gap: 4 },
  logItem: { gap: 5, paddingVertical: 10, borderTopWidth: 1, borderColor: color.border },
  logAction: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
  meta: { color: color.textMuted, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  body: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  group: { color: color.textMuted, fontFamily: font.family, fontSize: 13, lineHeight: 18, fontWeight: '600' },
  itemTitle: { color: color.text, fontFamily: font.family, fontSize: 15, lineHeight: 22, fontWeight: '600' },
  listItem: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: color.border },
  itemBody: { flex: 1, gap: 4 },
  predecessor: { flexDirection: 'row', alignItems: 'center', paddingVertical: 8 },
  predecessorText: { flex: 1, gap: 4 },
  pointCard: { gap: 10, padding: 12, borderWidth: 1, borderColor: color.border, borderRadius: 10 },
  criterion: { gap: 4, paddingLeft: 10, borderLeftWidth: 2, borderLeftColor: color.primaryLight },
    inspectionSummary: { gap: 4 },
  note: { color: color.textMuted, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
    link: { color: color.primary, fontFamily: font.family, fontSize: 14, lineHeight: 20, fontWeight: '600' },
    bottomBar: { flexDirection: 'row', gap: 8, paddingHorizontal: 16, paddingVertical: 12, borderTopWidth: 1, borderColor: color.border, backgroundColor: color.bg },
    primaryButton: { flex: 1 },
    menuButton: { minWidth: 104 },
  loading: { flex: 1 },
  error: { padding: 16, color: '#991B1B', fontFamily: font.family, fontSize: 14, lineHeight: 21 },
  state: { padding: 16, color: color.text },
});
