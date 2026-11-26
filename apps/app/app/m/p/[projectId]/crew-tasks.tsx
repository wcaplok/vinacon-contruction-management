import { useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { useNetInfo } from '@react-native-community/netinfo';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { CREW_TASK_GROUP_LABEL, CREW_TASK_GROUP_STATUSES, CREW_TASK_GROUPS, PROCESSED_TASK_STATUSES, SCREENS, TASK_LIST_VIEW_LABEL, TASK_STATUSES, TASK_STATUS_LABEL, WARNING_LABEL, blockerSchema, listViewCountsSchema, taskCardSchema, taskDetailSchema, type Blocker, type TaskCardDto, type TaskStatus } from '@vinacon/shared';
import { ApiClientError } from '../../../../src/api/client';
import { buildQueryOptions, useCmd, useQ } from '../../../../src/api/hooks';
import { fmtNumber } from '../../../../src/format';
import { hasRequestableExceptionItem, noEligibleExceptionMessage } from '../../../../src/exception-eligibility';
import { useSession } from '../../../../src/session';
import { queueTaskReportDone } from '../../../../src/offline/task-report-done';
import { queueTaskReportFixed } from '../../../../src/offline/task-report-fixed';
import { flushOutbox } from '../../../../src/offline/sync';
import { ConfirmDialog } from '../../../../src/ui/ConfirmDialog';
import { RefusalDialog } from '../../../../src/ui/RefusalDialog';
import { TaskCard } from '../../../../src/ui/TaskCard';
import { TaskActionSheet } from '../../../../src/ui/TaskActionSheet';
import { color, font } from '../../../../src/ui/theme';
import { RetainedListTabs } from '../../../../src/ui/RetainedListTabs';
import { useRetainedListView } from '../../../../src/api/use-retained-list-view';

const SCREEN = SCREENS.find((screen) => screen.code === 'MH-M01');
const crewTaskGroups = CREW_TASK_GROUPS.map((group) => ({ group, statuses: CREW_TASK_GROUP_STATUSES[group] }));
const crewTaskListSchema = z.object({ items: taskCardSchema.array(), total: z.number(), viewCounts: listViewCountsSchema });
type UrgentFilter = TaskStatus | 'DUE_SOON';

export default function CrewTasksScreen() {
  const { projectId: rawProjectId } = useLocalSearchParams<{ projectId: string }>();
  const projectId = Number(rawProjectId);
  const validProjectId = Number.isSafeInteger(projectId) && projectId > 0;
  const { me, token } = useSession();
  const [selectedStatus, setSelectedStatus] = useState<TaskStatus | null>(null);
  const [urgentFilter, setUrgentFilter] = useState<UrgentFilter | null>(null);
  const [view, setView] = useRetainedListView(`vinacon:list-view:crew-tasks:${projectId}:${me?.accountId ?? 0}`);
  const [selectedTask, setSelectedTask] = useState<TaskCardDto | null>(null);
  const [reportTask, setReportTask] = useState<TaskCardDto | null>(null);
  const [fixedTask, setFixedTask] = useState<TaskCardDto | null>(null);
  const [withdrawTask, setWithdrawTask] = useState<TaskCardDto | null>(null);
  const [startTask, setStartTask] = useState<TaskCardDto | null>(null);
  const [startRefusal, setStartRefusal] = useState<{ task: TaskCardDto; message: string; blockers: Blocker[] } | null>(null);
  const [menuTask, setMenuTask] = useState<TaskCardDto | null>(null);
  const netInfo = useNetInfo();
  const queryClient = useQueryClient();
  const connected = netInfo.isConnected !== false && netInfo.isInternetReachable !== false;
  const params = { projectId, view: 'ALL' as const };
  const tasksQuery = useQ('MY_CREW_TASKS', params, { enabled: validProjectId });
  const accept = useCmd('TASK_ACCEPT', { invalidate: ['MY_CREW_TASKS', 'TASK'] });
  const start = useCmd('TASK_START', { invalidate: ['MY_CREW_TASKS', 'TASK', 'TASK_START_BLOCKERS'] });
  const withdrawDone = useCmd('TASK_WITHDRAW_DONE', { invalidate: ['MY_CREW_TASKS', 'TASK'] });
  const parsedTasks = crewTaskListSchema.safeParse(tasksQuery.data);
  const allTasks = parsedTasks.success ? parsedTasks.data.items : [];
  const viewCounts = parsedTasks.success ? parsedTasks.data.viewCounts : { open: 0, processed: 0, total: 0 };
  const summaryTaskStatuses = {
    rework: CREW_TASK_GROUP_STATUSES.NEEDS_FIX[0],
    awaitingAcceptance: CREW_TASK_GROUP_STATUSES.NEEDS_ACCEPTANCE[0],
    needsCrewReport: CREW_TASK_GROUP_STATUSES.NEEDS_REPORT[0],
  };
  const urgentTasks = allTasks.filter((task) => !PROCESSED_TASK_STATUSES.some((status) => status === task.status));
  const summaryItems: Array<{ key: UrgentFilter; label: string; count: number }> = [
    {
      key: summaryTaskStatuses.rework,
      label: TASK_STATUS_LABEL[summaryTaskStatuses.rework],
      count: urgentTasks.filter((task) => task.status === summaryTaskStatuses.rework).length,
    },
    {
      key: 'DUE_SOON',
      label: WARNING_LABEL.DUE_SOON,
      count: urgentTasks.filter((task) => task.warnings.dueSoon).length,
    },
    {
      key: summaryTaskStatuses.awaitingAcceptance,
      label: 'Chờ tiếp nhận',
      count: urgentTasks.filter((task) => task.status === summaryTaskStatuses.awaitingAcceptance).length,
    },
    {
      key: summaryTaskStatuses.needsCrewReport,
      label: 'Cần gửi báo cáo cấp Tổ',
      count: urgentTasks.filter((task) => task.status === summaryTaskStatuses.needsCrewReport).length,
    },
  ];
  const hasUrgentTasks = summaryItems.some((item) => item.count > 0);
  const tasksInView = allTasks.filter((task) => view === 'ALL'
    || (view === 'PROCESSED' && PROCESSED_TASK_STATUSES.some((status) => status === task.status))
    || (view === 'OPEN' && !PROCESSED_TASK_STATUSES.some((status) => status === task.status)));
  const tasks = tasksInView.filter((task) => urgentFilter === 'DUE_SOON'
    ? task.warnings.dueSoon
    : urgentFilter !== null
      ? task.status === urgentFilter
      : selectedStatus === null || task.status === selectedStatus);
  const processedTasks = tasks.filter((task) => PROCESSED_TASK_STATUSES.some((status) => status === task.status));
  const renderedGroups = view === 'PROCESSED'
    ? (processedTasks.length ? [{ key: 'PROCESSED', title: TASK_LIST_VIEW_LABEL.PROCESSED, rows: processedTasks, muted: true }] : [])
    : [
      ...crewTaskGroups.map(({ group, statuses }) => ({
        key: group,
        title: CREW_TASK_GROUP_LABEL[group],
        rows: tasks.filter((task) => statuses.includes(task.status)),
        muted: false,
      })).filter((group) => group.rows.length > 0),
      ...(view === 'ALL' && processedTasks.length ? [{
        key: 'PROCESSED', title: TASK_LIST_VIEW_LABEL.PROCESSED, rows: processedTasks, muted: true,
      }] : []),
    ];

  function toggleUrgentFilter(filter: UrgentFilter) {
    const next = urgentFilter === filter ? null : filter;
    setUrgentFilter(next);
    setSelectedStatus(null);
    if (next !== null) setView('OPEN');
  }

  async function confirmAcceptance() {
    if (!selectedTask) return;
    try {
      await accept.mutateAsync({ taskId: selectedTask.id });
      setSelectedTask(null);
    } catch (error) {
      const message = error instanceof ApiClientError ? error.body.error.message : error instanceof Error ? error.message : 'Không thể tiếp nhận Công việc.';
      Alert.alert('Không thể tiếp nhận', message);
    }
  }

  async function confirmReportDone(note: string) {
    if (!reportTask || !me) return;
    try {
      const added = await queueTaskReportDone(me.accountId, reportTask.id, reportTask.code, note);
      setReportTask(null);
      if (!added) {
        Alert.alert('Đã có trong hàng chờ', 'Báo Thi công xong của Công việc này đang chờ đồng bộ.');
        return;
      }
        if (connected) {
          await flushOutbox(me.accountId, token);
          await Promise.all([
            queryClient.invalidateQueries({ queryKey: ['MY_CREW_TASKS'] }),
            queryClient.invalidateQueries({ queryKey: ['TASK'] }),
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
    if (!fixedTask || !me) return;
    try {
      const added = await queueTaskReportFixed(me.accountId, fixedTask.id, fixedTask.code, note);
      setFixedTask(null);
      if (!added) {
        Alert.alert('Đã có trong hàng chờ', 'Báo Đã khắc phục của Công việc này đang chờ đồng bộ.');
        return;
      }
      if (connected) {
        await flushOutbox(me.accountId, token);
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ['MY_CREW_TASKS'] }),
          queryClient.invalidateQueries({ queryKey: ['TASK'] }),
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

  async function confirmWithdrawDone() {
    if (!withdrawTask) return;
    if (!connected) {
      Alert.alert('Cần kết nối', 'Rút lại Thi công xong cần kết nối mạng.');
      return;
    }
    try {
      await withdrawDone.mutateAsync({ taskId: withdrawTask.id });
      setWithdrawTask(null);
      Alert.alert('Đã rút lại', 'Công việc đã được chuyển về trạng thái trước khi báo Thi công xong.');
    } catch (error) {
      const message = error instanceof ApiClientError ? error.body.error.message : error instanceof Error ? error.message : 'Không thể rút lại Thi công xong.';
      Alert.alert('Chưa rút lại được', message);
    }
  }

  function chooseStart(task: TaskCardDto) {
    const action = task.actions?.find((item) => item.action === 'START');
    if (!action || !connected) return;
    if (action.blockers.length > 0) {
      setStartRefusal({
        task,
        blockers: action.blockers,
        message: `Còn thiếu ${action.blockers.length} điều kiện:`,
      });
      return;
    }
    if (action.enabled) setStartTask(task);
  }

  async function confirmStart() {
    if (!startTask) return;
    if (!connected) {
      Alert.alert('Cần kết nối', 'Bắt đầu Công việc cần kết nối mạng.');
      return;
    }
    try {
      await start.mutateAsync({ taskId: startTask.id });
      setStartTask(null);
    } catch (error) {
      if (error instanceof ApiClientError && error.body.error.code === 'BLOCKED') {
        const blockers = error.body.error.blockers ?? [];
        setStartRefusal({
          task: startTask,
          message: blockers.length > 0 ? `Còn thiếu ${blockers.length} điều kiện:` : error.body.error.message,
          blockers,
        });
        setStartTask(null);
        return;
      }
      const message = error instanceof Error ? error.message : 'Không thể bắt đầu Công việc.';
      Alert.alert('Không thể bắt đầu', message);
    }
  }

  function openStartBlocker(blocker: Blocker) {
    const blockedTaskId = startRefusal?.task.id;
    setStartRefusal(null);
    if (blockedTaskId === undefined) return;
    if (blocker.screen === 'MH-M03') router.push(`/m/tasks/${blockedTaskId}/checklist` as never);
    else if (blocker.screen === 'MH-M02' && blocker.refId !== null) router.push(`/m/tasks/${blocker.refId}` as never);
  }

  async function openExceptionRequest(taskId: number) {
    try {
      const [taskData, blockersData] = await Promise.all([
        queryClient.fetchQuery({ ...buildQueryOptions('TASK', { taskId }), staleTime: 0 }),
        queryClient.fetchQuery({ ...buildQueryOptions('TASK_START_BLOCKERS', { taskId }), staleTime: 0 }),
      ]);
      const task = taskDetailSchema.parse(taskData);
      const blockers = z.array(blockerSchema).parse(blockersData);
      if (!hasRequestableExceptionItem(task, blockers)) {
        Alert.alert('Thông báo', noEligibleExceptionMessage(task, blockers));
        return;
      }
      router.push(`/m/tasks/${taskId}/exception` as never);
    } catch (cause) {
      Alert.alert('Không tải được điều kiện bắt đầu', cause instanceof Error ? cause.message : 'Vui lòng thử lại.');
    }
  }

  if (!SCREEN || !validProjectId) return <Text style={styles.state}>Không tìm thấy dự án.</Text>;

  return (
    <View style={styles.page}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.title}>{SCREEN.name}</Text>
        {hasUrgentTasks ? <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.urgentSummary}>
          {summaryItems.filter((item) => item.count > 0).map((item) => (
            <Pressable
              key={item.key}
              accessibilityRole="button"
              accessibilityState={{ selected: urgentFilter === item.key }}
              onPress={() => toggleUrgentFilter(item.key)}
              style={[styles.urgentCard, urgentFilter === item.key && styles.urgentCardActive]}
            >
              <Text style={[styles.urgentCount, urgentFilter === item.key && styles.urgentTextActive]}>{fmtNumber(item.count)}</Text>
              <Text style={[styles.urgentLabel, urgentFilter === item.key && styles.urgentTextActive]}>{item.label}</Text>
            </Pressable>
          ))}
        </ScrollView> : parsedTasks.success ? <Text style={styles.noUrgent}>Tổ không có việc gấp</Text> : null}
        <RetainedListTabs value={view} counts={viewCounts} onChange={(next) => { setView(next); setUrgentFilter(null); setSelectedStatus(null); }} taskLabels />
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filters}>
          <FilterChip label="Tất cả" active={selectedStatus === null && urgentFilter === null} onPress={() => { setSelectedStatus(null); setUrgentFilter(null); }} />
          {TASK_STATUSES.filter((status) => status !== 'UNASSIGNED').map((status) => (
            <FilterChip
              key={status}
              label={TASK_STATUS_LABEL[status]}
              active={selectedStatus === status && urgentFilter === null}
              onPress={() => { setUrgentFilter(null); setSelectedStatus(status); }}
            />
          ))}
        </ScrollView>

        {tasksQuery.isLoading ? <ActivityIndicator color={color.primary} /> : null}
        {tasksQuery.error ? <Text accessibilityRole="alert" style={styles.error}>{tasksQuery.error instanceof Error ? tasksQuery.error.message : 'Không tải được danh sách Công việc.'}</Text> : null}
        {!tasksQuery.isLoading && !tasksQuery.error && tasks.length === 0 ? (
          <Text style={styles.empty}>{view === 'PROCESSED'
            ? 'Chưa có Công việc đã xong phù hợp với bộ lọc.'
            : selectedStatus ? 'Chưa có Công việc phù hợp với bộ lọc.' : 'Chưa có Công việc được giao cho Tổ.'}</Text>
        ) : null}
        {renderedGroups.map((group) => (
          <View key={group.key} style={styles.taskGroup}>
            <Text style={styles.groupTitle}>{group.title} ({group.rows.length})</Text>
            <View style={[styles.list, group.muted && styles.processedGroup]}>
              {group.rows.map((task) => (
                <TaskCard
                  key={task.id}
                  task={task}
                  startRequiresConnection={!connected}
                  onPress={() => router.push(`/m/tasks/${task.id}` as never)}
                  onActionMenu={() => setMenuTask(task)}
                  onAction={(action) => {
                    if (action === 'ACCEPT') setSelectedTask(task);
                    else if (action === 'START') chooseStart(task);
                    else if (action === 'REPORT_DONE') setReportTask(task);
                    else if (action === 'SUBMIT_REPORT') router.push(`/m/tasks/${task.id}/crew-report` as never);
                    else if (action === 'UPDATE_PROGRESS') router.push(`/m/tasks/${task.id}/progress` as never);
                    if (action === 'VIEW_DEFECTS' && task.firstDefect) router.push(`/m/inspections/${task.firstDefect.inspectionId}` as never);
                  }}
                />
              ))}
            </View>
          </View>
        ))}
      </ScrollView>

      <ConfirmDialog
        visible={selectedTask !== null}
        title={selectedTask ? `Tiếp nhận ${selectedTask.code}?` : 'Tiếp nhận Công việc?'}
        message={selectedTask ? `Xác nhận Tổ của bạn tiếp nhận Công việc “${selectedTask.name}”. Việc tiếp nhận chưa có nghĩa là Công việc đủ điều kiện bắt đầu.` : ''}
        onCancel={() => setSelectedTask(null)}
        onConfirm={() => void confirmAcceptance()}
      />
      <ConfirmDialog
        visible={reportTask !== null}
        title={reportTask ? `Báo Thi công xong ${reportTask.code}?` : 'Báo Thi công xong?'}
        message={reportTask ? `Xác nhận Tổ của bạn đã thi công xong Công việc “${reportTask.name}”. QC sẽ nhận yêu cầu kiểm tra sau thi công.` : ''}
        noteLabel="Ghi chú (không bắt buộc)"
        notePlaceholder="Nhập ghi chú, tối đa 255 ký tự"
        noteMaxLength={255}
        onCancel={() => setReportTask(null)}
        onConfirm={(note) => void confirmReportDone(note)}
      />
        <ConfirmDialog
          visible={fixedTask !== null}
          title={fixedTask ? `Báo Đã khắc phục ${fixedTask.code}?` : 'Báo Đã khắc phục?'}
          message={fixedTask ? `Công việc “${fixedTask.name}” sẽ trở về Thi công xong. QC sẽ nhận yêu cầu kiểm lại các mốc sau thi công chưa đạt.` : ''}
          noteLabel="Ghi chú khắc phục (không bắt buộc)"
          notePlaceholder="Nhập ghi chú, tối đa 255 ký tự"
          noteMaxLength={255}
          onCancel={() => setFixedTask(null)}
          onConfirm={(note) => void confirmReportFixed(note)}
        />
      <ConfirmDialog
        visible={withdrawTask !== null}
        title={withdrawTask ? `Rút lại Thi công xong ${withdrawTask.code}?` : 'Rút lại Thi công xong?'}
        message={withdrawTask ? `Công việc “${withdrawTask.name}” sẽ trở về trạng thái trước lần báo Thi công xong gần nhất. Chỉ rút được trước khi QC ghi lần kiểm.` : ''}
        onCancel={() => setWithdrawTask(null)}
        onConfirm={() => void confirmWithdrawDone()}
      />
        <ConfirmDialog
          visible={startTask !== null}
          title={startTask ? `Bắt đầu ${startTask.code}?` : 'Bắt đầu Công việc?'}
          message="Đã đủ điều kiện bắt đầu. Công việc chuyển sang Đang thực hiện. Điều phối viên phụ trách khu vực sẽ nhận thông báo."
          onCancel={() => setStartTask(null)}
          onConfirm={() => void confirmStart()}
        />
        <RefusalDialog
          visible={startRefusal !== null}
          title={startRefusal ? `Chưa bắt đầu được ${startRefusal.task.code}` : 'Chưa bắt đầu được'}
          tone="danger"
          closeLabel="Quay lại"
          message={startRefusal?.message ?? ''}
          blockers={startRefusal?.blockers ?? []}
          onClose={() => setStartRefusal(null)}
          onOpenBlocker={openStartBlocker}
        />
      {menuTask ? <TaskActionSheet
        visible={menuTask !== null}
        taskCode={menuTask.code}
        taskName={menuTask.name}
          actions={(menuTask.actions ?? []).map((action) => action.action === 'WITHDRAW_DONE' && !connected
            ? { ...action, enabled: false, disabledReason: 'Cần kết nối' }
            : action)}
        onClose={() => setMenuTask(null)}
        onViewDetail={() => {
          const taskId = menuTask.id;
          setMenuTask(null);
          router.push(`/m/tasks/${taskId}` as never);
        }}
        onAction={(action) => {
          const taskId = menuTask.id;
          setMenuTask(null);
          if (action.action === 'UPDATE_PROGRESS') {
            router.push(`/m/tasks/${taskId}/progress` as never);
          } else if (action.action === 'WRITE_LOG') {
            router.push(`/m/tasks/${taskId}/log` as never);
          } else if (action.action === 'CREATE_ISSUE') {
            router.push(`/m/tasks/${taskId}/issue-new` as never);
          } else if (action.action === 'SUBMIT_REPORT') {
            router.push(`/m/tasks/${taskId}/crew-report` as never);
          } else if (action.action === 'REPORT_DONE') {
            setReportTask(menuTask);
          } else if (action.action === 'REPORT_FIXED') {
            setFixedTask(menuTask);
          } else if (action.action === 'VIEW_DEFECTS' && menuTask.firstDefect) {
            router.push(`/m/inspections/${menuTask.firstDefect.inspectionId}` as never);
          } else if (action.action === 'WITHDRAW_DONE') {
            if (connected) setWithdrawTask(menuTask);
          } else if (action.action === 'EXCEPTION_REQUEST') {
            void openExceptionRequest(taskId);
          } else if (action.action === 'CHECKLIST' || action.action === 'REQUEST_INSPECTION' || action.action === 'WITHDRAW_INSPECTION_REQUEST' || action.action === 'EXCEPTION_WITHDRAW') {
            router.push(`/m/tasks/${taskId}/checklist` as never);
          } else if (action.action === 'REVIEW_REQUEST' || action.action === 'REVIEW_WITHDRAW') {
            router.push(`/m/tasks/${taskId}/review-request` as never);
          }
        }}
      /> : null}
    </View>
  );
}

function FilterChip({ label, active, onPress }: { label: string; active: boolean; onPress(): void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected: active }} onPress={onPress} style={[styles.filter, active && styles.filterActive]}>
      <Text style={[styles.filterText, active && styles.filterTextActive]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: color.bgMuted },
  content: { gap: 16, padding: 16, paddingBottom: 28 },
  title: { color: color.text, fontFamily: font.family, fontSize: 20, lineHeight: 28, fontWeight: '700' },
  urgentSummary: { gap: 8, paddingRight: 16 },
  urgentCard: { width: 140, minHeight: 72, justifyContent: 'center', gap: 2, paddingHorizontal: 12, paddingVertical: 8, borderWidth: 1, borderColor: color.border, borderRadius: 12, backgroundColor: color.bg },
  urgentCardActive: { borderColor: color.primary, backgroundColor: color.primaryLight },
  urgentCount: { color: color.primary, fontFamily: font.family, fontSize: 20, lineHeight: 26, fontWeight: '700' },
  urgentLabel: { color: color.textMuted, fontFamily: font.family, fontSize: 16, lineHeight: 22 },
  urgentTextActive: { color: color.primary },
  noUrgent: { color: '#166534', fontFamily: font.family, fontSize: 16, lineHeight: 24, padding: 12, borderRadius: 10, backgroundColor: '#DCFCE7' },
  filters: { gap: 8, paddingRight: 16 },
  filter: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 14, borderWidth: 1, borderColor: color.border, borderRadius: 24, backgroundColor: color.bg },
  filterActive: { borderColor: color.primary, backgroundColor: color.primaryLight },
  filterText: { color: color.textMuted, fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  filterTextActive: { color: color.primary, fontWeight: '700' },
  list: { gap: 12 },
  taskGroup: { gap: 8 },
  groupTitle: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '700' },
  processedGroup: { opacity: 0.55 },
  empty: { paddingVertical: 20, color: color.textMuted, fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  error: { color: '#991B1B', fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  state: { padding: 16, color: color.text },
});
