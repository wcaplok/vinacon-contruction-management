import { useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { useNetInfo } from '@react-native-community/netinfo';
import { ActivityIndicator, Alert, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import {
  APPLY_STATUS_LABEL,
  CHECKLIST_GROUP_LABEL,
  CHECKLIST_RESULT_LABEL,
  CONCLUSION_LABEL,
  INSPECTION_REQUEST_STATUS_LABEL,
  INSPECTION_REQUEST_TYPE_LABEL,
  ISSUE_CATEGORY_LABEL,
  ISSUE_LEVEL_LABEL,
  ISSUE_STATUS_LABEL,
  POINT_TIMING_LABEL,
  PROGRESS_STEP_LABEL,
  ROLE_LABEL,
  TASK_STATUS_LABEL,
  blockerSchema,
  issueSchema,
  taskDetailSchema,
  timelineItemSchema,
  type Blocker,
  type TimelineItem,
} from '@vinacon/shared';
import { z } from 'zod';
import { ApiClientError } from '../../../../src/api/client';
import { buildQueryOptions, useCmd, useQ } from '../../../../src/api/hooks';
import { hasRequestableExceptionItem, noEligibleExceptionMessage } from '../../../../src/exception-eligibility';
import { useSession } from '../../../../src/session';
import { queueTaskReportDone } from '../../../../src/offline/task-report-done';
import { queueTaskReportFixed } from '../../../../src/offline/task-report-fixed';
import { flushOutbox } from '../../../../src/offline/sync';
import { fmtDate, fmtDateTime, fmtDue, fmtQty } from '../../../../src/format';
import { Button } from '../../../../src/ui/Button';
import { ConfirmDialog } from '../../../../src/ui/ConfirmDialog';
import { RefusalDialog } from '../../../../src/ui/RefusalDialog';
import { StatusChip } from '../../../../src/ui/StatusChip';
import { TaskStatusChip } from '../../../../src/ui/TaskStatusChip';
import { TaskActionSheet } from '../../../../src/ui/TaskActionSheet';
import { SelectField } from '../../../../src/ui/SelectField';
import { WarningChips } from '../../../../src/ui/WarningChips';
import { InspectionPhotoViewer, type InspectionPhotoEntry } from '../../../../src/ui/InspectionPhotoViewer';
import { color, font } from '../../../../src/ui/theme';

const issuePageSchema = z.object({ items: z.array(issueSchema), total: z.number() });

/** Phần ảnh của truy vấn INSPECTION dùng cho hộp xem ảnh kiểm. */
const inspectionPhotosSchema = z.object({
  inspection: z.object({ remark: z.string().nullable() }),
  criteria: z.array(z.object({
    criterionId: z.number(),
    content: z.string(),
    defectDescription: z.string().nullable(),
  })),
  photos: z.array(z.object({
    url: z.string(),
    fileKey: z.string(),
    criterionId: z.number().nullable(),
    takenAt: z.string(),
  })),
});

export default function TaskDetailScreen() {
  const { taskId: rawTaskId } = useLocalSearchParams<{ taskId: string }>();
  const taskId = Number(rawTaskId);
  const validTaskId = Number.isSafeInteger(taskId) && taskId > 0;
  const [confirmVisible, setConfirmVisible] = useState(false);
  const [reportDoneVisible, setReportDoneVisible] = useState(false);
  const [reportFixedVisible, setReportFixedVisible] = useState(false);
  const [withdrawDoneVisible, setWithdrawDoneVisible] = useState(false);
  const [startConfirmVisible, setStartConfirmVisible] = useState(false);
  const [suspendVisible, setSuspendVisible] = useState(false);
  const [resumeVisible, setResumeVisible] = useState(false);
  const [startRefusal, setStartRefusal] = useState<{ message: string; blockers: Blocker[] } | null>(null);
  const [completeConfirmVisible, setCompleteConfirmVisible] = useState(false);
  const [completeRefusal, setCompleteRefusal] = useState<{ message: string; blockers: Blocker[] } | null>(null);
  const [revisionVisible, setRevisionVisible] = useState(false);
  const [supplementaryVisible, setSupplementaryVisible] = useState(false);
  const [supplementaryPointId, setSupplementaryPointId] = useState('');
  const [supplementaryNote, setSupplementaryNote] = useState('');
  const [menuVisible, setMenuVisible] = useState(false);
  const [activeTab, setActiveTab] = useState<'INFO' | 'INSPECTION' | 'ISSUES' | 'TIMELINE'>('INFO');
  const [photoViewer, setPhotoViewer] = useState<{ inspectionId: number; index: number } | null>(null);
  const netInfo = useNetInfo();
  const { me, token } = useSession();
  const queryClient = useQueryClient();
  const connected = netInfo.isConnected !== false && netInfo.isInternetReachable !== false;
  const taskQuery = useQ('TASK', { taskId }, { enabled: validTaskId });
  const task = taskQuery.data ? taskDetailSchema.parse(taskQuery.data) : null;
  const project = me?.projects.find((item) => item.id === task?.projectId);
  const isTaskCrewLeader = Boolean(
    project?.roles.includes('CREW_LEADER')
      && task?.assignment
      && project.crewIds.includes(task.assignment.crewId),
  );
  const canReadTimeline = me?.channel === 'WEB' || isTaskCrewLeader;
  const timelineQuery = useQ('TASK_TIMELINE', { taskId }, { enabled: validTaskId && task !== null && canReadTimeline });
  const issuesQuery = useQ('ISSUES', { projectId: task?.projectId ?? 0, taskId, page: 1, pageSize: 5 }, { enabled: validTaskId && task !== null, allPages: true });
  const photoQuery = useQ('INSPECTION', { inspectionId: photoViewer?.inspectionId ?? 0 }, { enabled: photoViewer !== null });
  const accept = useCmd('TASK_ACCEPT', { invalidate: ['TASK', 'MY_CREW_TASKS'] });
  const start = useCmd('TASK_START', { invalidate: ['TASK', 'MY_CREW_TASKS', 'TASK_START_BLOCKERS'] });
  const withdrawDone = useCmd('TASK_WITHDRAW_DONE', { invalidate: ['TASK', 'MY_CREW_TASKS'] });
  const suspendTask = useCmd('TASK_SUSPEND', { invalidate: ['TASK', 'TASK_TRACKING', 'TASK_TIMELINE', 'MY_CREW_TASKS', 'INSPECTION_QUEUE'] });
  const resumeTask = useCmd('TASK_RESUME', { invalidate: ['TASK', 'TASK_TRACKING', 'TASK_TIMELINE', 'MY_CREW_TASKS', 'INSPECTION_QUEUE'] });
  const confirmComplete = useCmd('TASK_CONFIRM_COMPLETE', { invalidate: ['TASK', 'MY_CREW_TASKS', 'TASK_TRACKING', 'TASK_TIMELINE', 'TASK_COMPLETE_BLOCKERS'] });
  const requestRevision = useCmd('TASK_REQUEST_REVISION', { invalidate: ['TASK', 'MY_CREW_TASKS', 'TASK_TRACKING', 'TASK_TIMELINE'] });
  const requestSupplementary = useCmd('INSPECTION_REQUEST_SUPPLEMENTARY', { invalidate: ['TASK', 'TASK_TIMELINE', 'INSPECTION_QUEUE', 'TASK_COMPLETE_BLOCKERS'] });
  const parsedTimeline = timelineItemSchema.array().safeParse(timelineQuery.data);
  const parsedIssuePage = issuePageSchema.safeParse(issuesQuery.data);
  const issueRows = parsedIssuePage.success ? parsedIssuePage.data.items : [];
  const issueTotal = parsedIssuePage.success ? parsedIssuePage.data.total : 0;
  const fallbackTimelineItems: TimelineItem[] = task && !canReadTimeline
    ? [
      ...task.progressUpdates.map((item): TimelineItem => ({
        at: item.recordedAt,
        deviceTime: item.recordedAt,
        receivedAt: item.receivedAt,
        actorName: item.recordedByName,
        actorRole: null,
        kind: 'PROGRESS',
        title: `Cập nhật tiến độ: ${PROGRESS_STEP_LABEL[item.step]}`,
        reason: null,
        refId: item.id,
      })),
      ...task.dailyLogs.map((item): TimelineItem => ({
        at: item.recordedAt,
        deviceTime: item.recordedAt,
        receivedAt: item.receivedAt,
        actorName: item.recordedByName,
        actorRole: null,
        kind: 'LOG',
        title: `Nhật ký ngày ${item.logDate}`,
        reason: item.content,
        refId: item.id,
      })),
      ...task.points.flatMap((point) => point.inspections.map((inspection): TimelineItem => ({
        at: inspection.recordedAt,
        deviceTime: inspection.recordedAt,
        receivedAt: inspection.receivedAt,
        actorName: inspection.inspectorName,
        actorRole: 'QC',
        kind: 'INSPECTION',
        title: `Kiểm tra ${point.name}: ${CONCLUSION_LABEL[inspection.conclusion]}`,
        reason: null,
        refId: inspection.id,
      }))),
      ...issueRows.map((issue): TimelineItem => ({
        at: issue.recordedAt,
        deviceTime: null,
        receivedAt: null,
        actorName: issue.reporterName,
        actorRole: null,
        kind: 'ISSUE',
        title: `Ghi nhận vướng mắc (${ISSUE_STATUS_LABEL[issue.status]})`,
        reason: issue.content,
        refId: issue.id,
      })),
    ].sort((left, right) => Date.parse(right.at) - Date.parse(left.at))
    : [];
  const timelineItems = canReadTimeline
    ? (parsedTimeline.success ? parsedTimeline.data : [])
    : fallbackTimelineItems;
  const completeAction = task?.allowedActions.find((action) => action.action === 'CONFIRM_COMPLETE');
  const revisionAction = task?.allowedActions.find((action) => action.action === 'REQUEST_REVISION');
  const supplementaryAction = task?.allowedActions.find((action) => action.action === 'REQUEST_SUPPLEMENTARY');
  const acceptAction = task?.allowedActions.find((action) => action.action === 'ACCEPT' && action.enabled);
  const startAction = task?.allowedActions.find((action) => action.action === 'START');
  const progressAction = task?.allowedActions.find((action) => action.action === 'UPDATE_PROGRESS' && action.enabled);
  const suspendAction = task?.allowedActions.find((action) => action.action === 'SUSPEND');
  const resumeAction = task?.allowedActions.find((action) => action.action === 'RESUME');
  const crewReportAction = task?.allowedActions.find((action) => action.action === 'SUBMIT_REPORT' || action.action === 'SUBMIT_REPORT_PROXY');
  const showStartAction = Boolean(startAction && (startAction.enabled || startAction.blockers.length > 0));
  const parsedPhotoDetail = inspectionPhotosSchema.safeParse(photoQuery.data);
  const viewerPhotos: InspectionPhotoEntry[] = parsedPhotoDetail.success
    ? parsedPhotoDetail.data.photos.map((photo) => {
      const criterion = photo.criterionId === null
        ? null
        : parsedPhotoDetail.data.criteria.find((row) => row.criterionId === photo.criterionId) ?? null;
      return {
        fileKey: photo.fileKey,
        url: photo.url,
        takenAt: photo.takenAt,
        criterion: criterion ? criterion.content : 'Ảnh kiểm chung',
        defect: criterion ? criterion.defectDescription : parsedPhotoDetail.data.inspection.remark,
      };
    })
    : [];
  const viewerInspection = photoViewer === null
    ? null
    : task?.points.flatMap((point) => point.inspections).find((inspection) => inspection.id === photoViewer.inspectionId) ?? null;

  function openInspectionPhotos(inspectionId: number, index = 0): void {
    setPhotoViewer({ inspectionId, index });
  }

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
        await flushOutbox(me.accountId, token);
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

  async function confirmReportFixed(note: string) {
    if (!task || !me) return;
    try {
      const added = await queueTaskReportFixed(me.accountId, task.id, task.code, note);
      setReportFixedVisible(false);
      if (!added) {
        Alert.alert('Đã có trong hàng chờ', 'Báo Đã khắc phục của Công việc này đang chờ đồng bộ.');
        return;
      }
      if (connected) {
        await flushOutbox(me.accountId, token);
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ['TASK'] }),
          queryClient.invalidateQueries({ queryKey: ['MY_CREW_TASKS'] }),
          queryClient.invalidateQueries({ queryKey: ['INSPECTION_QUEUE'] }),
        ]);
      }
      Alert.alert('Đã lưu báo cáo', connected
        ? 'Báo cáo đã được đưa vào hàng chờ và sẽ tự đồng bộ.'
        : 'Đang mất kết nối. Báo cáo sẽ tự gửi khi có mạng.');
    } catch (error) {
      Alert.alert('Chưa lưu được', error instanceof Error ? error.message : 'Không thể lưu báo cáo trên thiết bị.');
    }
  }

  function openLatestDefect() {
    if (!task) return;
    const failures = task.points.flatMap((point) => point.inspections)
      .filter((inspection) => inspection.conclusion === 'FAIL' && inspection.applyStatus === 'APPLIED')
      .sort((left, right) => Date.parse(left.recordedAt) - Date.parse(right.recordedAt));
    const latestFailure = failures[failures.length - 1];
    if (latestFailure) router.push(`/m/inspections/${latestFailure.id}` as never);
  }

  async function openExceptionRequest() {
    if (!task) return;
    try {
      const [taskData, blockersData] = await Promise.all([
        queryClient.fetchQuery({ ...buildQueryOptions('TASK', { taskId }), staleTime: 0 }),
        queryClient.fetchQuery({ ...buildQueryOptions('TASK_START_BLOCKERS', { taskId }), staleTime: 0 }),
      ]);
      const currentTask = taskDetailSchema.parse(taskData);
      const blockers = z.array(blockerSchema).parse(blockersData);
      if (!hasRequestableExceptionItem(currentTask, blockers)) {
        Alert.alert('Thông báo', noEligibleExceptionMessage(currentTask, blockers));
        return;
      }
      router.push(`/m/tasks/${currentTask.id}/exception` as never);
    } catch (cause) {
      Alert.alert('Không tải được điều kiện bắt đầu', cause instanceof Error ? cause.message : 'Vui lòng thử lại.');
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

  async function confirmSuspend(reason: string) {
    if (!task || !suspendAction) return;
    if (!connected) {
      Alert.alert('Cần kết nối', `${suspendAction.label} Công việc cần kết nối mạng.`);
      return;
    }
    try {
      await suspendTask.mutateAsync({ taskId: task.id, reason });
      setSuspendVisible(false);
    } catch (error) {
      const message = error instanceof ApiClientError ? error.body.error.message : error instanceof Error ? error.message : 'Không thể thực hiện thao tác này.';
      Alert.alert('Chưa thực hiện được', message);
    }
  }

  async function confirmResume() {
    if (!task || !resumeAction) return;
    if (!connected) {
      Alert.alert('Cần kết nối', `${resumeAction.label} Công việc cần kết nối mạng.`);
      return;
    }
    try {
      await resumeTask.mutateAsync({ taskId: task.id });
      setResumeVisible(false);
    } catch (error) {
      const message = error instanceof ApiClientError ? error.body.error.message : error instanceof Error ? error.message : 'Không thể thực hiện thao tác này.';
      Alert.alert('Chưa thực hiện được', message);
    }
  }

  function chooseComplete() {
    if (!task || !completeAction) return;
    if (!connected) {
      Alert.alert('Cần kết nối', 'Xác nhận Hoàn tất cần kết nối mạng.');
      return;
    }
    if (completeAction.blockers.length > 0) {
      setCompleteRefusal({
        message: completeBlockerMessage(completeAction.blockers, completeAction.disabledReason ?? 'Chưa đủ điều kiện xác nhận Hoàn tất.'),
        blockers: completeAction.blockers,
      });
      return;
    }
    if (completeAction.enabled) setCompleteConfirmVisible(true);
    else Alert.alert('Chưa xác nhận Hoàn tất được', completeAction.disabledReason ?? 'Chưa đủ điều kiện xác nhận Hoàn tất.');
  }

  async function confirmCompletion() {
    if (!task || !connected) {
      Alert.alert('Cần kết nối', 'Xác nhận Hoàn tất cần kết nối mạng.');
      return;
    }
    try {
      await confirmComplete.mutateAsync({ taskId: task.id });
      setCompleteConfirmVisible(false);
    } catch (error) {
      if (error instanceof ApiClientError && error.body.error.code === 'BLOCKED') {
        const blockers = error.body.error.blockers ?? [];
        setCompleteConfirmVisible(false);
        setCompleteRefusal({
          message: completeBlockerMessage(blockers, error.body.error.message),
          blockers,
        });
        return;
      }
      Alert.alert('Chưa xác nhận được', error instanceof Error ? error.message : 'Không thể xác nhận Hoàn tất.');
    }
  }

  async function confirmRevision(reason: string) {
    if (!task || !revisionAction) return;
    if (!connected) {
      Alert.alert('Cần kết nối', 'Yêu cầu xem lại cần kết nối mạng.');
      return;
    }
    try {
      await requestRevision.mutateAsync({ taskId: task.id, reason });
      setRevisionVisible(false);
    } catch (error) {
      Alert.alert('Chưa gửi được yêu cầu', error instanceof Error ? error.message : 'Không thể yêu cầu xem lại báo cáo cấp tổ.');
    }
  }

  async function confirmSupplementaryRequest() {
    if (!task || !supplementaryAction) return;
    if (!connected) {
      Alert.alert('Cần kết nối', 'Yêu cầu kiểm bổ sung cần kết nối mạng.');
      return;
    }
    const inspectionPointId = Number(supplementaryPointId);
    if (!Number.isSafeInteger(inspectionPointId) || inspectionPointId <= 0) return;
    try {
      await requestSupplementary.mutateAsync({
        taskId: task.id,
        inspectionPointId,
        ...(supplementaryNote.trim() ? { note: supplementaryNote.trim() } : {}),
      });
      setSupplementaryVisible(false);
      setSupplementaryNote('');
    } catch (error) {
      Alert.alert('Chưa gửi được yêu cầu', error instanceof Error ? error.message : 'Không thể yêu cầu kiểm bổ sung.');
    }
  }

  function openCompleteBlocker(blocker: Blocker) {
    if (!task) return;
    if (blocker.screen === 'MH-M10') router.push(`/m/p/${task.projectId}/issues?taskId=${task.id}` as never);
    setCompleteRefusal(null);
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
  const projectName = project?.name ?? 'Dự án';
  const createIssueAction = task.allowedActions.find((action) => action.action === 'CREATE_ISSUE');
  const latestCrewReportEvent = task.latestCrewReport
    ? timelineItems.find((item) => item.kind === 'CREW_REPORT' && item.refId === task.latestCrewReport?.id)
    : undefined;
  const summaryInspections = task.points.flatMap((point) => [...point.inspections]
    .sort((left, right) => Date.parse(left.recordedAt) - Date.parse(right.recordedAt))
    .map((inspection, index) => ({ point, inspection, inspectionNo: index + 1 })))
    .sort((left, right) => Date.parse(right.inspection.recordedAt) - Date.parse(left.inspection.recordedAt));
  const supplementaryPoints = task.points.filter((point) => point.timing === 'AFTER');
  const waitingRequest = task.points.find((point) => point.waitingRequest?.status === 'WAITING')?.waitingRequest ?? null;

  return (
    <View style={styles.page}>
      <View style={styles.header}>
        <Pressable accessibilityRole="button" accessibilityLabel="Quay lại danh sách Công việc" onPress={() => router.back()} style={styles.back}>
          <Text style={styles.backText}>‹</Text>
        </Pressable>
          <View style={styles.headerCopy}>
            <Text numberOfLines={1} style={styles.headerTitle}>{task.code} {task.name}</Text>
            <Text numberOfLines={1} style={styles.headerSubtitle}>{projectName}</Text>
          </View>
      </View>

        {task.status === 'CREW_REPORTED' ? <View style={styles.statusCard}>
          <View style={styles.rowBetween}>
            <Text style={styles.statusCode}>{task.code}</Text>
            <TaskStatusChip status={task.status} />
          </View>
          <Text style={styles.statusMeta}>{`${task.areaName} · ${task.assignment?.crewName ?? 'Chưa giao Tổ'} · ${fmtDue(task)}`}</Text>
        </View> : null}

        <View style={styles.tabs} accessibilityRole="tablist">
          {([
            ['INFO', 'Thông tin'],
            ['INSPECTION', 'Kiểm tra'],
            ['ISSUES', 'Vướng mắc'],
            ['TIMELINE', 'Dòng thời gian'],
          ] as const).map(([tab, label]) => <Pressable key={tab} accessibilityRole="tab" accessibilityState={{ selected: activeTab === tab }} onPress={() => setActiveTab(tab)} style={[styles.tab, activeTab === tab && styles.tabSelected]}>
            <Text numberOfLines={1} style={[styles.tabText, activeTab === tab && styles.tabTextSelected]}>{label}</Text>
          </Pressable>)}
        </View>

      <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
          {activeTab === 'INFO' ? <>
              <DetailSection title="Báo cáo cấp tổ">
                {task.latestCrewReport ? <View style={styles.summaryContent}>
                  <Text style={styles.body}>{task.latestCrewReport.summary}</Text>
                  <Text style={styles.meta}>{`Lần gửi #${task.latestCrewReport.submissionNo} · ${latestCrewReportEvent?.actorName ?? task.assignment?.leaderName ?? 'Tổ trưởng'} · Tổ trưởng${latestCrewReportEvent ? ` · ${fmtDate(latestCrewReportEvent.at.slice(0, 10))}` : ''}`}</Text>
                  {task.latestCrewReport.isProxy ? <Text style={styles.warningNote}>Điều phối viên gửi thay</Text> : null}
                  <Text style={styles.meta}>{`Tồn đọng: ${task.latestCrewReport.hasBacklog ? 'Có' : 'Không'}`}</Text>
                  {task.latestCrewReport.hasBacklog && task.latestCrewReport.backlogNote ? <Text style={styles.meta}>{`Nội dung tồn đọng: ${task.latestCrewReport.backlogNote}`}</Text> : null}
                  {task.latestCrewReport.revisionReason ? <Text style={styles.revisionNote}>{`Yêu cầu xem lại: ${task.latestCrewReport.revisionReason}`}</Text> : null}
                </View> : <Text style={styles.meta}>Chưa có báo cáo cấp tổ.</Text>}
              </DetailSection>
              <DetailSection title="Kiểm tra">
                {summaryInspections.length === 0 ? <Text style={styles.meta}>Chưa có lần kiểm được ghi nhận.</Text> : summaryInspections.map(({ point, inspection, inspectionNo }) => {
                  const inspectionType = inspection.isSupplementary
                    ? 'SUPPLEMENTARY'
                    : inspection.previousInspectionId !== null ? 'REINSPECT' : point.timing;
                  const inspectionCopy = <>
                    <Text style={styles.itemTitle}>{`Lần ${inspectionNo} · ${INSPECTION_REQUEST_TYPE_LABEL[inspectionType]}`}</Text>
                    <Text style={styles.meta}>{point.name}</Text>
                    <Text style={styles.meta}>{`${inspection.inspectorName} · ${fmtDate(inspection.recordedAt)}`}</Text>
                  </>;
                  return <View key={inspection.id} style={styles.summaryInspectionRow}>
                    <View style={styles.summaryInspectionCopy}>
                      {isTaskCrewLeader ? <Pressable accessibilityRole="link" onPress={() => router.push(`/m/inspections/${inspection.id}` as never)}>{inspectionCopy}</Pressable> : inspectionCopy}
                      <View style={styles.inspectionSummaryActions}>
                        {inspection.photoCount > 0 ? <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={`Mở ${inspection.photoCount} ảnh của lần kiểm ${inspectionNo}`}
                          onPress={() => openInspectionPhotos(inspection.id)}
                          style={styles.photoCountButton}
                        >
                          <Text style={styles.link}>{`${inspection.photoCount} ảnh`}</Text>
                        </Pressable> : <Text style={styles.meta}>{`${inspection.photoCount} ảnh`}</Text>}
                      </View>
                    </View>
                    <StatusChip label={CONCLUSION_LABEL[inspection.conclusion]} colorName={inspection.conclusion === 'PASS' ? 'green' : 'red'} />
                  </View>;
                })}
              </DetailSection>
              <DetailSection title="Vướng mắc">
                {issuesQuery.isLoading ? <ActivityIndicator color={color.primary} /> : null}
                {issuesQuery.error ? <Text accessibilityRole="alert" style={styles.error}>{issuesQuery.error instanceof Error ? issuesQuery.error.message : 'Không tải được vướng mắc.'}</Text> : null}
                {!issuesQuery.isLoading && !issuesQuery.error && issueRows.length === 0 ? <Text style={styles.meta}>Chưa ghi nhận vướng mắc.</Text> : null}
                {issueRows.map((issue) => <View key={issue.id} style={styles.summaryIssueRow}>
                  <View style={styles.summaryIssueCopy}>
                    <Text style={styles.group}>{ISSUE_CATEGORY_LABEL[issue.category]}</Text>
                    <Text style={styles.body}>{issue.content}</Text>
                  </View>
                  <StatusChip label={ISSUE_STATUS_LABEL[issue.status]} colorName={issue.status === 'CLOSED' || issue.status === 'RESOLVED' ? 'green' : issue.status === 'NEW' ? 'orange' : 'gray'} />
                </View>)}
              </DetailSection>
            <View style={styles.summaryCard}>
              <View style={styles.rowBetween}>
                <Text style={styles.code}>{task.code}</Text>
                <TaskStatusChip status={task.status} />
              </View>
              <Text style={styles.title}>{task.name}</Text>
              <Text style={styles.meta}>{task.areaCode} · {task.areaName}</Text>
              <Text style={styles.meta}>{task.workTypeCode} · {task.workTypeName} · Phiên bản {task.catalogVersionNo}</Text>
                {task.status === 'SUSPENDED' && task.suspendReason ? <Text style={styles.note}>Lý do tạm dừng: {task.suspendReason}</Text> : null}
              <WarningChips warnings={task.warnings} />
            </View>
            <DetailSection title="Thông tin Công việc">
              <InfoRow label="Ngày bắt đầu" value={fmtDate(task.plannedStartDate)} />
                <InfoRow label="Hạn" value={fmtDue(task).replace(/^Hạn /, '')} />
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
              {task.predecessors.length === 0 ? <Text style={styles.meta}>Không có việc tiền nhiệm.</Text> : task.predecessors.map((predecessor) => <View key={predecessor.id} style={styles.predecessor}>
                <View style={styles.predecessorText}>
                  <Text style={styles.itemTitle}>{predecessor.code} · {predecessor.name}</Text>
                  <Text style={styles.meta}>{TASK_STATUS_LABEL[predecessor.status]}</Text>
                </View>
              </View>)}
            </DetailSection>
          </> : null}

          {activeTab === 'INSPECTION' ? <>
            <DetailSection title="Checklist điều kiện bắt đầu">
              {task.checklist.length === 0 ? <Text style={styles.meta}>Danh mục chưa có mục checklist.</Text> : task.checklist.map((item) => <View key={item.itemId} style={styles.listItem}>
                <View style={styles.itemBody}>
                  <Text style={styles.group}>{CHECKLIST_GROUP_LABEL[item.group]}{item.isMandatory ? ' · Bắt buộc' : ''}</Text>
                  <Text style={styles.itemTitle}>{item.content}</Text>
                  {item.note ? <Text style={styles.meta}>{item.note}</Text> : null}
                </View>
                <StatusChip label={CHECKLIST_RESULT_LABEL[item.waived ? 'WAIVED' : item.result ?? 'NOT_PASS']} colorName={item.waived ? 'orange' : item.result === 'PASS' ? 'green' : 'gray'} />
              </View>)}
            </DetailSection>
            <DetailSection title="Mốc kiểm và tiêu chí">
              {task.points.length === 0 ? <Text style={styles.meta}>Danh mục chưa có mốc kiểm.</Text> : task.points.map((point) => <View key={point.id} style={styles.pointCard}>
                <View style={styles.rowBetween}>
                  <Text style={styles.itemTitle}>{point.name}</Text>
                  {point.latestConclusion ? <StatusChip label={CONCLUSION_LABEL[point.latestConclusion]} colorName={point.latestConclusion === 'PASS' ? 'green' : 'red'} /> : null}
                </View>
                <Text style={styles.group}>{POINT_TIMING_LABEL[point.timing]}</Text>
                {point.waitingRequest ? <Text style={styles.meta}>{INSPECTION_REQUEST_TYPE_LABEL[point.waitingRequest.isSupplementary ? 'SUPPLEMENTARY' : point.waitingRequest.type]} · {INSPECTION_REQUEST_STATUS_LABEL[point.waitingRequest.status]}</Text> : null}
                {point.criteria.map((criterion) => <View key={criterion.id} style={styles.criterion}>
                  <Text style={styles.body}>{criterion.content}</Text>
                  {criterion.methodTolerance ? <Text style={styles.meta}>{criterion.methodTolerance}</Text> : null}
                </View>)}
                  {point.inspections.filter((inspection) => APPLY_STATUS_LABEL[inspection.applyStatus] !== null && (inspection.applyStatus !== 'HELD' || task.status === 'SUSPENDED')).map((inspection) => <View key={inspection.id} style={styles.inspectionSummary}>
                  <Text style={styles.note}>{APPLY_STATUS_LABEL[inspection.applyStatus]}</Text>
                  {inspection.photoCount > 0 ? <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Mở ${inspection.photoCount} ảnh của lần kiểm ${inspection.inspectorName}`}
                    onPress={() => openInspectionPhotos(inspection.id)}
                    style={styles.photoCountButton}
                  >
                    <Text style={styles.link}>{`${inspection.photoCount} ảnh`}</Text>
                  </Pressable> : null}
                  {inspection.conclusion === 'FAIL' && isTaskCrewLeader ? <Pressable accessibilityRole="link" onPress={() => router.push(`/m/inspections/${inspection.id}` as never)}><Text style={styles.link}>Xem lỗi ›</Text></Pressable> : null}
                </View>)}
              </View>)}
            </DetailSection>
          </> : null}

          {activeTab === 'ISSUES' ? <DetailSection title="Vướng mắc">
            {parsedIssuePage.success ? <Text style={styles.meta}>{`${issueTotal} vướng mắc`}</Text> : null}
            {issuesQuery.isLoading ? <ActivityIndicator color={color.primary} /> : null}
            {issuesQuery.error ? <Text accessibilityRole="alert" style={styles.error}>{issuesQuery.error instanceof Error ? issuesQuery.error.message : 'Không tải được vướng mắc.'}</Text> : null}
            {!issuesQuery.isLoading && !issuesQuery.error && issueRows.length === 0 ? <Text style={styles.meta}>Chưa ghi nhận vướng mắc cho Công việc này.</Text> : issueRows.map((issue) => <View key={issue.id} style={styles.issueRow}>
              <View style={styles.rowBetween}>
                <StatusChip label={ISSUE_STATUS_LABEL[issue.status]} colorName={issue.status === 'CLOSED' || issue.status === 'RESOLVED' ? 'green' : issue.status === 'NEW' ? 'orange' : 'gray'} />
                {issue.isBlocking ? <Text style={styles.issueBlocking}>Chặn Công việc</Text> : null}
              </View>
              <Text style={styles.itemTitle}>{`${ISSUE_CATEGORY_LABEL[issue.category]} · ${ISSUE_LEVEL_LABEL[issue.level]}`}</Text>
              <Text style={styles.body}>{issue.content}</Text>
              <Text style={styles.meta}>{`Người ghi: ${issue.reporterName} · ${fmtDateTime(issue.recordedAt)}`}</Text>
            </View>)}
            {createIssueAction ? <Button kind="secondary" label={createIssueAction.label} disabled={!createIssueAction.enabled} onPress={() => router.push(`/m/tasks/${task.id}/issue-new` as never)} /> : null}
          </DetailSection> : null}

          {activeTab === 'TIMELINE' ? <DetailSection title="Dòng thời gian">
            {canReadTimeline && timelineQuery.isLoading ? <ActivityIndicator color={color.primary} /> : null}
            {canReadTimeline && timelineQuery.error ? <Text accessibilityRole="alert" style={styles.error}>{timelineQuery.error instanceof Error ? timelineQuery.error.message : 'Không tải được dòng thời gian.'}</Text> : null}
              {(!canReadTimeline || !timelineQuery.isLoading) && timelineItems.length === 0 ? <Text style={styles.meta}>Chưa có hoạt động được ghi nhận.</Text> : timelineItems.map((item, index) => {
                const roleLabel = item.actorRole === 'SYSTEM' ? 'Hệ thống' : item.actorRole ? ROLE_LABEL[item.actorRole as keyof typeof ROLE_LABEL] ?? item.actorRole : null;
                const inspection = item.kind === 'INSPECTION' && item.refId !== null
                  ? task.points.flatMap((point) => point.inspections).find((row) => row.id === item.refId) ?? null
                  : null;
                const content = <>
                  <Text style={styles.itemTitle}>{item.title}</Text>
                  <Text style={styles.meta}>{fmtDateTime(item.at)} · {item.actorName}{roleLabel ? ` · ${roleLabel}` : ''}</Text>
                  {item.reason ? <Text style={styles.body}>{item.reason}</Text> : null}
                  {inspection && inspection.photoCount > 0 ? <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Mở ${inspection.photoCount} ảnh của lần kiểm`}
                    onPress={() => openInspectionPhotos(inspection.id)}
                    style={styles.photoCountButton}
                  >
                    <Text style={styles.link}>{`${inspection.photoCount} ảnh`}</Text>
                  </Pressable> : null}
                </>;
                return item.kind === 'INSPECTION' && item.refId !== null && isTaskCrewLeader
                  ? <Pressable key={`${item.kind}-${item.refId}-${item.at}-${index}`} accessibilityRole="link" onPress={() => router.push(`/m/inspections/${item.refId}` as never)} style={styles.timelineRow}>{content}</Pressable>
                  : <View key={`${item.kind}-${item.refId}-${item.at}-${index}`} style={styles.timelineRow}>{content}</View>;
              })}
          </DetailSection> : null}
      </ScrollView>

            {completeAction || acceptAction || showStartAction || progressAction || crewReportAction || task.allowedActions.some((action) => !action.primary) ? <View style={styles.bottomBar}>
              {completeAction ? <Button
                style={styles.primaryButton}
                label={!connected ? 'Xác nhận Hoàn tất · Cần kết nối' : completeAction.label}
                kind={completeAction.enabled && connected ? 'primary' : 'disabled'}
                disabled={!connected || !completeAction.enabled || confirmComplete.isPending}
                allowDisabledPress={!connected ? false : !completeAction.enabled && !confirmComplete.isPending}
                onPress={chooseComplete}
              /> : null}
            {acceptAction ? <Button style={styles.primaryButton} label={acceptAction.label} onPress={() => setConfirmVisible(true)} /> : null}
            {progressAction ? <Button style={styles.primaryButton} label={progressAction.label} onPress={() => router.push(`/m/tasks/${task.id}/progress` as never)} /> : null}
              {crewReportAction?.primary ? <Button style={styles.primaryButton} label={crewReportAction.label} onPress={() => router.push(`/m/tasks/${task.id}/crew-report` as never)} /> : null}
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
            includePrimaryActions={Boolean(completeAction)}
              actions={task.allowedActions.map((action) => {
                if (['WITHDRAW_DONE', 'SUSPEND', 'RESUME', 'CONFIRM_COMPLETE', 'REQUEST_REVISION', 'REQUEST_SUPPLEMENTARY'].includes(action.action) && !connected) {
                  return { ...action, enabled: false, disabledReason: 'Cần kết nối' };
                }
                if (action.action === 'REQUEST_SUPPLEMENTARY' && supplementaryPoints.length === 0) {
                  return { ...action, enabled: false, disabledReason: 'Không có mốc kiểm sau thi công' };
                }
                return action;
              })}
          onClose={() => setMenuVisible(false)}
          onAction={(action) => {
            setMenuVisible(false);
            if (action.action === 'CONFIRM_COMPLETE') {
              chooseComplete();
            } else if (action.action === 'REQUEST_REVISION') {
              if (!connected) Alert.alert('Cần kết nối', 'Yêu cầu xem lại cần kết nối mạng.');
              else setRevisionVisible(true);
            } else if (action.action === 'REQUEST_SUPPLEMENTARY') {
              if (!connected) Alert.alert('Cần kết nối', 'Yêu cầu kiểm bổ sung cần kết nối mạng.');
              else {
                setSupplementaryPointId(String(supplementaryPoints[0]?.id ?? ''));
                setSupplementaryNote('');
                setSupplementaryVisible(true);
              }
            } else if (action.action === 'INSPECT') {
              if (waitingRequest) router.push(`/m/inspection-requests/${waitingRequest.id}` as never);
            } else if (action.action === 'UPDATE_PROGRESS') {
              router.push(`/m/tasks/${task.id}/progress` as never);
            } else if (action.action === 'REPORT_DONE') {
              setReportDoneVisible(true);
            } else if (action.action === 'REPORT_FIXED') {
              setReportFixedVisible(true);
            } else if (action.action === 'VIEW_DEFECTS') {
              openLatestDefect();
            } else if (action.action === 'EXCEPTION_REQUEST') {
              void openExceptionRequest();
            } else if (action.action === 'EXCEPTION_DECIDE') {
              router.push(`/m/p/${task.projectId}/exceptions` as never);
            } else if (action.action === 'WRITE_LOG') {
              router.push(`/m/tasks/${task.id}/log` as never);
            } else if (action.action === 'CREATE_ISSUE') {
              router.push(`/m/tasks/${task.id}/issue-new` as never);
            } else if (action.action === 'SUBMIT_REPORT' || action.action === 'SUBMIT_REPORT_PROXY') {
              router.push(`/m/tasks/${task.id}/crew-report` as never);
            } else if (action.action === 'WITHDRAW_DONE') {
              if (!connected) Alert.alert('Cần kết nối', 'Rút lại Thi công xong cần kết nối mạng.');
              else setWithdrawDoneVisible(true);
            } else if (action.action === 'SUSPEND') {
              if (!connected) Alert.alert('Cần kết nối', `${action.label} Công việc cần kết nối mạng.`);
              else setSuspendVisible(true);
            } else if (action.action === 'RESUME') {
              if (!connected) Alert.alert('Cần kết nối', `${action.label} Công việc cần kết nối mạng.`);
              else setResumeVisible(true);
            } else if (action.action === 'CHECKLIST' || action.action === 'REQUEST_INSPECTION' || action.action === 'WITHDRAW_INSPECTION_REQUEST' || action.action === 'EXCEPTION_WITHDRAW') {
              router.push(`/m/tasks/${task.id}/checklist` as never);
            } else if (action.action === 'REVIEW_REQUEST' || action.action === 'REVIEW_WITHDRAW') {
              router.push(`/m/tasks/${task.id}/review-request` as never);
            } else if (action.action === 'REVIEW_DECIDE') {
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
          visible={reportFixedVisible}
          title={`Báo Đã khắc phục ${task.code}?`}
          message={`Công việc “${task.name}” sẽ trở về Thi công xong. QC sẽ nhận yêu cầu kiểm lại các mốc sau thi công chưa đạt.`}
          noteLabel="Ghi chú khắc phục (không bắt buộc)"
          notePlaceholder="Nhập ghi chú, tối đa 255 ký tự"
          noteMaxLength={255}
          onCancel={() => setReportFixedVisible(false)}
          onConfirm={(note) => void confirmReportFixed(note)}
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
        {suspendAction ? <ConfirmDialog
          visible={suspendVisible}
          title={`${suspendAction.label} ${task.code}?`}
          message={`Công việc dừng đến khi Tiếp tục; số ngày dừng được cộng vào hạn. Trong lúc dừng, Tổ không cập nhật tiến độ, không báo Thi công xong nhưng vẫn ghi được vướng mắc.${task.assignment?.leaderName ? ` Tổ trưởng ${task.assignment.leaderName} nhận thông báo.` : ''}`}
          requireReason
          noteLabel="Lý do *"
          notePlaceholder="Nhập lý do"
          noteMaxLength={1000}
          confirmLabel="Xác nhận"
          onCancel={() => setSuspendVisible(false)}
          onConfirm={(reason) => void confirmSuspend(reason)}
        /> : null}
        {resumeAction ? <ConfirmDialog
          visible={resumeVisible}
          title={`${resumeAction.label} ${task.code}?`}
          message={task.points.some((point) => point.inspections.some((inspection) => inspection.applyStatus === 'HELD'))
            ? 'Công việc trở về trạng thái trước khi dừng, hạn hiệu lực được lùi theo số ngày dừng và kết quả kiểm đang chờ sẽ được áp dụng.'
            : 'Công việc trở về trạng thái trước khi dừng; số ngày dừng được cộng vào hạn hiệu lực.'}
          confirmLabel={resumeAction.label}
          onCancel={() => setResumeVisible(false)}
          onConfirm={() => void confirmResume()}
        /> : null}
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
          <ConfirmDialog
            visible={completeConfirmVisible}
            title={`Xác nhận Hoàn tất ${task.code}?`}
            message={`Công việc chuyển sang Hoàn tất${task.assignment?.leaderName ? `; Tổ trưởng ${task.assignment.leaderName} nhận thông báo` : '; Tổ trưởng nhận thông báo'}. Các Công việc phụ thuộc đã đủ việc tiền nhiệm Hoàn tất được báo để bắt đầu khi đủ các điều kiện khác.`}
            confirmLabel="Xác nhận"
            onCancel={() => setCompleteConfirmVisible(false)}
            onConfirm={() => void confirmCompletion()}
          />
          <ConfirmDialog
            visible={revisionVisible}
            title={`Yêu cầu xem lại báo cáo cấp tổ ${task.code}?`}
            message={`Công việc trở về Đạt. ${task.assignment?.leaderName ? `Tổ trưởng ${task.assignment.leaderName}` : 'Tổ trưởng'} nhận thông báo kèm lý do và gửi lại báo cáo cấp tổ.`}
            requireReason
            noteLabel="Lý do *"
            notePlaceholder="Nhập lý do"
            noteMaxLength={4000}
            confirmLabel="Xác nhận"
            onCancel={() => setRevisionVisible(false)}
            onConfirm={(reason) => void confirmRevision(reason)}
          />
          <RefusalDialog
            visible={completeRefusal !== null}
            title={`Chưa xác nhận Hoàn tất được ${task.code}`}
            tone="danger"
            closeLabel="Quay lại"
            message={completeRefusal?.message ?? ''}
            blockers={completeRefusal?.blockers ?? []}
            onClose={() => setCompleteRefusal(null)}
            onOpenBlocker={openCompleteBlocker}
          />
          <Modal transparent visible={supplementaryVisible} animationType="fade" onRequestClose={() => setSupplementaryVisible(false)}>
            <View style={styles.dialogOverlay}>
              <View style={[styles.dialog, styles.supplementaryDialog]}>
                <Text style={styles.dialogTitle}>{`Yêu cầu kiểm bổ sung ${task.code}`}</Text>
                <SelectField
                  label="Mốc kiểm"
                  required
                  value={supplementaryPointId}
                  options={supplementaryPoints.map((point) => ({ value: String(point.id), label: point.name }))}
                  onChange={setSupplementaryPointId}
                  placeholder="Chọn mốc kiểm sau thi công"
                />
                <View style={styles.fieldGroup}>
                  <Text style={styles.dialogLabel}>Ghi chú (không bắt buộc)</Text>
                  <TextInput
                    value={supplementaryNote}
                    onChangeText={setSupplementaryNote}
                    multiline
                    maxLength={255}
                    placeholder="Nhập ghi chú"
                    textAlignVertical="top"
                    style={styles.supplementaryInput}
                  />
                </View>
                <Text style={styles.dialogMessage}>Mốc vào lại hàng chờ của QC, đánh dấu Kiểm bổ sung. Trạng thái Công việc giữ nguyên.</Text>
                <View style={styles.dialogActions}>
                  <Button style={styles.dialogButton} kind="secondary" label="Quay lại" onPress={() => setSupplementaryVisible(false)} />
                  <Button style={styles.dialogButton} label={requestSupplementary.isPending ? 'Đang gửi…' : 'Xác nhận'} disabled={!supplementaryPointId || requestSupplementary.isPending} onPress={() => void confirmSupplementaryRequest()} />
                </View>
              </View>
            </View>
          </Modal>
        <InspectionPhotoViewer
          visible={photoViewer !== null}
          title={`Ảnh kiểm · ${task.code}`}
          photos={viewerPhotos}
          initialIndex={photoViewer?.index ?? 0}
          inspectorName={viewerInspection?.inspectorName ?? 'Chưa có'}
          token={token}
          loading={photoQuery.isLoading}
          errorMessage={photoQuery.error instanceof Error ? photoQuery.error.message : null}
          onClose={() => setPhotoViewer(null)}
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

function completeBlockerMessage(blockers: readonly Blocker[], fallback: string): string {
  if (blockers.some((blocker) => blocker.kind === 'SELF_CONFIRM')) {
    return 'Bạn là Tổ trưởng của Tổ thực hiện; Điều phối viên khác cần xác nhận Hoàn tất.';
  }
  const issueCount = blockers.filter((blocker) => blocker.kind === 'OPEN_ISSUE').length;
  const supplementaryCount = blockers.filter((blocker) => blocker.kind === 'SUPPLEMENTARY_REQUEST').length;
  if (issueCount > 0 && supplementaryCount === 0) return `Còn ${issueCount} vướng mắc chưa đóng:`;
  if (supplementaryCount > 0 && issueCount === 0) return `Còn ${supplementaryCount} yêu cầu kiểm bổ sung chưa có kết quả:`;
  return blockers.length > 0 ? `Còn ${blockers.length} mục phải xử lý trước:` : fallback;
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: color.bgMuted },
  scroll: { flex: 1 },
  header: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 12, borderBottomWidth: 1, borderColor: color.border, backgroundColor: color.bg },
  back: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  backText: { color: color.primary, fontSize: 34, lineHeight: 40 },
    headerCopy: { flex: 1, minWidth: 0, gap: 1 },
    headerTitle: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 23, fontWeight: '700' },
    headerSubtitle: { color: color.textMuted, fontFamily: font.family, fontSize: 16, lineHeight: 24 },
    statusCard: { gap: 8, marginHorizontal: 16, marginTop: 12, padding: 16, borderWidth: 1, borderColor: color.border, borderRadius: 12, backgroundColor: color.bg },
    statusCode: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '700' },
    statusMeta: { color: color.textMuted, fontFamily: font.family, fontSize: 16, lineHeight: 24 },
    tabs: { minHeight: 48, flexDirection: 'row', borderBottomWidth: 1, borderColor: color.border, backgroundColor: color.bg },
    tab: { flex: 1, minWidth: 0, minHeight: 48, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 3, borderBottomWidth: 2, borderBottomColor: 'transparent' },
    tabSelected: { borderBottomColor: color.primary },
    tabText: { color: color.textMuted, fontFamily: font.family, fontSize: 16, lineHeight: 24 },
    tabTextSelected: { color: color.primary, fontWeight: '700' },
  content: { gap: 12, padding: 16, paddingBottom: 24 },
  summaryCard: { gap: 10, padding: 16, borderWidth: 1, borderColor: color.border, borderRadius: 12, backgroundColor: color.bg },
  rowBetween: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  code: { color: color.textMuted, fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '600' },
  title: { color: color.text, fontFamily: font.family, fontSize: 20, lineHeight: 28, fontWeight: '700' },
  section: { gap: 10, padding: 16, borderRadius: 12, backgroundColor: color.bg },
  sectionTitle: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '700' },
  sectionBody: { gap: 12 },
    summaryContent: { gap: 8 },
    summaryInspectionRow: { minHeight: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, paddingVertical: 8, borderTopWidth: 1, borderColor: color.border },
    summaryInspectionCopy: { flex: 1, gap: 3 },
    inspectionSummaryActions: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    photoCountButton: { minHeight: 48, minWidth: 48, justifyContent: 'center', alignSelf: 'flex-start' },
    summaryIssueRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingTop: 10, borderTopWidth: 1, borderColor: color.border },
    summaryIssueCopy: { flex: 1, gap: 2 },
    issueRow: { gap: 6, paddingVertical: 10, borderTopWidth: 1, borderColor: color.border },
    issueBlocking: { color: '#991B1B', fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '700' },
    warningNote: { color: '#9A3412', fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '600' },
    revisionNote: { color: '#9A3412', fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  infoRow: { gap: 4 },
  logItem: { gap: 5, paddingVertical: 10, borderTopWidth: 1, borderColor: color.border },
  logAction: { minHeight: 48, justifyContent: 'center', alignSelf: 'flex-start' },
  meta: { color: color.textMuted, fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  body: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  group: { color: color.textMuted, fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '600' },
  itemTitle: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 22, fontWeight: '600' },
  listItem: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: color.border },
  itemBody: { flex: 1, gap: 4 },
  predecessor: { flexDirection: 'row', alignItems: 'center', paddingVertical: 8 },
  predecessorText: { flex: 1, gap: 4 },
  pointCard: { gap: 10, padding: 12, borderWidth: 1, borderColor: color.border, borderRadius: 10 },
  criterion: { gap: 4, paddingLeft: 10, borderLeftWidth: 2, borderLeftColor: color.primaryLight },
    inspectionSummary: { gap: 4 },
    timelineRow: { gap: 4, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: color.border },
  note: { color: color.textMuted, fontFamily: font.family, fontSize: 16, lineHeight: 24 },
    link: { color: color.primary, fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '600' },
    bottomBar: { flexDirection: 'row', gap: 8, paddingHorizontal: 16, paddingVertical: 12, borderTopWidth: 1, borderColor: color.border, backgroundColor: color.bg },
    primaryButton: { flex: 1 },
    menuButton: { minWidth: 104 },
    dialogOverlay: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 16, backgroundColor: color.overlay },
    dialog: { width: '100%', maxWidth: 520, gap: 16, padding: 20, borderRadius: 12, backgroundColor: color.bg },
    supplementaryDialog: { maxWidth: 480 },
    dialogTitle: { color: color.text, fontFamily: font.family, fontSize: 20, lineHeight: 28, fontWeight: '600' },
    dialogMessage: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24 },
    dialogLabel: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '500' },
    fieldGroup: { gap: 6 },
    supplementaryInput: { minHeight: 88, borderWidth: 1, borderColor: color.border, borderRadius: 8, padding: 12, color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24, outlineWidth: 0 },
    dialogActions: { flexDirection: 'row', gap: 12 },
    dialogButton: { flex: 1, minWidth: 0 },
  loading: { flex: 1 },
  error: { padding: 16, color: '#991B1B', fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  state: { padding: 16, color: color.text },
});
