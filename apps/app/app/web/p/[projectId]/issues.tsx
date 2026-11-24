// MH-W19 Danh sách và chi tiết Vướng mắc
import { useEffect, useMemo, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { ISSUE_CATEGORIES, ISSUE_CATEGORY_LABEL, ISSUE_LEVELS, ISSUE_LEVEL_LABEL, ISSUE_STATUS_LABEL, ISSUE_STATUSES, SCREENS, issueSchema, taskCardSchema, taskDetailSchema, type IssueCategory, type IssueDto, type IssueLevel, type ListView, type TaskCardDto } from '@vinacon/shared';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { z } from 'zod';
import { useCmd, useQ } from '../../../../src/api/hooks';
import { useSession } from '../../../../src/session';
import { fmtDateTime } from '../../../../src/format';
import { Button } from '../../../../src/ui/Button';
import { DataTable, type DataColumn } from '../../../../src/ui/DataTable';
import type { TableSort } from '../../../../src/ui/table-sort';
import { SelectField, type SelectOption } from '../../../../src/ui/SelectField';
import { StatusChip } from '../../../../src/ui/StatusChip';
import { IssueListFilters, type IssueMineFilter } from '../../../../src/ui/IssueListFilters';
import { useRetainedListView } from '../../../../src/api/use-retained-list-view';
import { color, font } from '../../../../src/ui/theme';

export const SCREEN = SCREENS.find((screen) => screen.code === 'MH-W19')!;

const issuePageSchema = z.object({ items: z.array(issueSchema), total: z.number() });
const issueDetailSchema = issueSchema.extend({
  history: z.array(z.object({
    id: z.number(),
    action: z.string(),
    actionLabel: z.string(),
    actorName: z.string(),
    actorRole: z.string().nullable(),
    occurredAt: z.string(),
    reason: z.string().nullable(),
    fromLevel: z.enum(ISSUE_LEVELS).nullable(),
    toLevel: z.enum(ISSUE_LEVELS).nullable(),
    newHandlerName: z.string().nullable(),
  })),
});
const taskPageSchema = z.object({ items: z.array(taskCardSchema), total: z.number() });
type IssueHistory = z.infer<typeof issueDetailSchema>['history'];

function issueTotal(data: unknown): number | undefined {
  const parsed = issuePageSchema.safeParse(data);
  return parsed.success ? parsed.data.total : undefined;
}

export default function WebIssuesScreen() {
  const { projectId: rawProjectId, taskId: rawTaskId, create: rawCreate, issueId: rawIssueId, ids: rawIds, level: rawLevel } = useLocalSearchParams<{ projectId: string; taskId?: string | string[]; create?: string | string[]; issueId?: string | string[]; ids?: string | string[]; level?: string | string[] }>();
  const projectId = Number(rawProjectId);
  const linkedTaskText = firstParam(rawTaskId);
  const linkedTaskId = linkedTaskText ? Number(linkedTaskText) : null;
  const linkedIssueText = firstParam(rawIssueId);
  const linkedIssueNumber = linkedIssueText ? Number(linkedIssueText) : null;
  const linkedIssueId = linkedIssueNumber !== null && Number.isSafeInteger(linkedIssueNumber) && linkedIssueNumber > 0 ? linkedIssueNumber : null;
  const linkedIds = firstParam(rawIds);
  const hasIssueIds = Boolean(linkedIds && /^\d+(,\d+)*$/.test(linkedIds));
  const linkedLevel = ISSUE_LEVELS.find((value) => value === firstParam(rawLevel));
  const hasLinkedContext = linkedIssueId !== null || hasIssueIds || linkedLevel !== undefined
    || (linkedTaskId !== null && Number.isSafeInteger(linkedTaskId) && linkedTaskId > 0);
  const createParam = firstParam(rawCreate);
  const validProjectId = Number.isSafeInteger(projectId) && projectId > 0;
  const { width } = useWindowDimensions();
  const narrow = width < 1120;
  const { me } = useSession();
  const project = me?.projects.find((item) => item.id === projectId);
  const canManage = Boolean(project?.roles.some((role) => role === 'COORDINATOR' || role === 'PROJECT_MANAGER')) && me?.channel === 'WEB';
  const canCreate = Boolean(project?.roles.includes('COORDINATOR')) && me?.channel === 'WEB';
  const [mine, setMine] = useState<IssueMineFilter>(hasLinkedContext ? 'ALL' : 'HANDLING');
  const linkedViewKey = linkedIssueId ?? linkedIds ?? linkedTaskId ?? linkedLevel ?? 'list';
  const [view, setView] = useRetainedListView(`vinacon:list-view:issues:${projectId}:${me?.accountId ?? 0}:${linkedViewKey}`, hasLinkedContext ? 'ALL' : 'OPEN');
  const [selectedId, setSelectedId] = useState<number | null>(linkedIssueId);
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState<TableSort | null>(null);
  const [dialogOpen, setDialogOpen] = useState(createParam === '1' && canCreate);
  const [escalationOpen, setEscalationOpen] = useState(false);
  const [resolutionOpen, setResolutionOpen] = useState(false);
  const [closeConfirmOpen, setCloseConfirmOpen] = useState(false);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [escalationLevel, setEscalationLevel] = useState<IssueLevel>('COORDINATION');
  const [escalationReason, setEscalationReason] = useState('');
  const [resolution, setResolution] = useState('');
  const [rejectReason, setRejectReason] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);
  const [selectedTaskId, setSelectedTaskId] = useState(linkedTaskId && Number.isSafeInteger(linkedTaskId) && linkedTaskId > 0 ? linkedTaskId : 0);
  const [taskSearch, setTaskSearch] = useState('');
  const [category, setCategory] = useState<IssueCategory>('OTHER');
  const [level, setLevel] = useState<IssueLevel>('COORDINATION');
  const [isBlocking, setIsBlocking] = useState(false);
  const [content, setContent] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [createError, setCreateError] = useState<string | null>(null);

  const issueParams = useMemo(() => ({
    projectId,
    page,
    pageSize: 20,
    view,
    ...(mine !== 'ALL' ? { mine } : {}),
    ...(linkedTaskId && Number.isSafeInteger(linkedTaskId) && linkedTaskId > 0 ? { taskId: linkedTaskId } : {}),
      ...(linkedLevel ? { level: linkedLevel } : {}),
      ...(hasIssueIds ? { ids: linkedIds } : {}),
      }), [projectId, page, view, mine, linkedTaskId, linkedLevel, hasIssueIds, linkedIds]);
  const issuesQuery = useQ('ISSUES', issueParams, { allPages: sort !== null, enabled: validProjectId && canManage });
  // Số lượng theo trạng thái là tổng độc lập với bộ lọc người liên quan bên dưới.
  const issueCountBase = {
    projectId,
    page: 1,
    pageSize: 1,
    ...(linkedTaskId && Number.isSafeInteger(linkedTaskId) && linkedTaskId > 0 ? { taskId: linkedTaskId } : {}),
    ...(linkedLevel ? { level: linkedLevel } : {}),
    ...(hasIssueIds ? { ids: linkedIds } : {}),
  };
  const openIssueCountQuery = useQ('ISSUES', { ...issueCountBase, view: 'OPEN' }, { enabled: validProjectId && canManage });
  const processedIssueCountQuery = useQ('ISSUES', { ...issueCountBase, view: 'PROCESSED' }, { enabled: validProjectId && canManage });
  const allIssueCountQuery = useQ('ISSUES', { ...issueCountBase, view: 'ALL' }, { enabled: validProjectId && canManage });
  const handlingIssueCountQuery = useQ('ISSUES', { ...issueCountBase, view, mine: 'HANDLING' }, { enabled: validProjectId && canManage });
  const reportedIssueCountQuery = useQ('ISSUES', { ...issueCountBase, view, mine: 'REPORTED' }, { enabled: validProjectId && canManage });
  const parsedIssues = issuePageSchema.safeParse(issuesQuery.data);
  const issues = parsedIssues.success ? parsedIssues.data.items : [];
  const total = parsedIssues.success ? parsedIssues.data.total : 0;
  const issueViewCounts = {
    open: issueTotal(openIssueCountQuery.data),
    processed: issueTotal(processedIssueCountQuery.data),
    total: issueTotal(allIssueCountQuery.data),
  };
  const selectedViewTotal = view === 'OPEN' ? issueViewCounts.open : view === 'PROCESSED' ? issueViewCounts.processed : issueViewCounts.total;
  const issueMineCounts = {
    HANDLING: issueTotal(handlingIssueCountQuery.data),
    REPORTED: issueTotal(reportedIssueCountQuery.data),
    ALL: selectedViewTotal,
  };
  const selectedIssueQuery = useQ('ISSUE', { issueId: selectedId ?? 0 }, { enabled: selectedId !== null });
  const parsedSelectedIssue = issueDetailSchema.safeParse(selectedIssueQuery.data);
  const selectedIssue = parsedSelectedIssue.success ? parsedSelectedIssue.data : null;
  const selected = issues.find((item) => item.id === selectedId) ?? selectedIssue;
  const taskTrackingQuery = useQ('TASK_TRACKING', {
    projectId,
    page: 1,
    pageSize: 20,
    ...(taskSearch.trim() ? { q: taskSearch.trim() } : {}),
  }, { enabled: dialogOpen && canCreate && validProjectId });
  const parsedTaskPage = taskPageSchema.safeParse(taskTrackingQuery.data);
  const taskOptions: SelectOption[] = parsedTaskPage.success
    ? parsedTaskPage.data.items.map((task: TaskCardDto) => ({ value: String(task.id), label: `${task.code} · ${task.name}` }))
    : [];
  const selectedTaskQuery = useQ('TASK', { taskId: selectedTaskId }, { enabled: dialogOpen && selectedTaskId > 0 });
  const parsedTask = taskDetailSchema.safeParse(selectedTaskQuery.data);
  const selectedTask = parsedTask.success ? parsedTask.data : null;
  const issueTaskQuery = useQ('TASK', { taskId: selectedIssue?.taskId ?? 0 }, { enabled: escalationOpen && selectedIssue !== null });
  const parsedIssueTask = taskDetailSchema.safeParse(issueTaskQuery.data);
  const issueTask = parsedIssueTask.success ? parsedIssueTask.data : null;
  const displayTaskOptions: SelectOption[] = selectedTask && !taskOptions.some((option) => option.value === String(selectedTask.id))
    ? [{ value: String(selectedTask.id), label: `${selectedTask.code} · ${selectedTask.name}` }, ...taskOptions]
    : taskOptions;
  const createAction = selectedTask?.allowedActions.find((action) => action.action === 'CREATE_ISSUE');
  const createIssue = useCmd('ISSUE_CREATE', { invalidate: ['ISSUES', 'TASK', 'TASK_TRACKING'] });
  const markExternal = useCmd('ISSUE_MARK_EXTERNAL', { invalidate: ['ISSUES'] });
  const acceptIssue = useCmd('ISSUE_ACCEPT', { invalidate: ['ISSUES', 'ISSUE'] });
  const escalateIssue = useCmd('ISSUE_ESCALATE', { invalidate: ['ISSUES', 'ISSUE'] });
  const resolveIssue = useCmd('ISSUE_RESOLVE', { invalidate: ['ISSUES', 'ISSUE'] });
  const closeIssue = useCmd('ISSUE_CONFIRM_CLOSE', { invalidate: ['ISSUES', 'ISSUE'] });
  const rejectResolution = useCmd('ISSUE_REJECT_RESOLUTION', { invalidate: ['ISSUES', 'ISSUE'] });

  useEffect(() => {
    if (selectedId === linkedIssueId && linkedIssueId !== null) return;
    if (issues.length === 0) {
      setSelectedId(null);
      return;
    }
    if (selectedId === null || !issues.some((item) => item.id === selectedId)) setSelectedId(issues[0]!.id);
  }, [issues, selectedId]);

  function changeFilter(nextMine: IssueMineFilter) {
    setMine(nextMine);
    setPage(1);
    setSelectedId(null);
  }

  function changeView(nextView: ListView) {
    setView(nextView);
    setPage(1);
    setSelectedId(null);
  }

  useEffect(() => {
    if (!selectedIssue) return;
    const nextLevel = ISSUE_LEVELS.find((value) => value !== selectedIssue.level) ?? 'COORDINATION';
    setEscalationLevel(nextLevel);
    setEscalationReason('');
    setActionError(null);
  }, [selectedIssue?.id, selectedIssue?.level]);

  useEffect(() => {
    if (!selectedIssue || issueTask?.assignment !== null || escalationLevel !== 'CREW') return;
    const nextLevel = ISSUE_LEVELS.find((value) => value !== 'CREW' && value !== selectedIssue.level);
    if (nextLevel) setEscalationLevel(nextLevel);
  }, [issueTask?.assignment, selectedIssue?.id, selectedIssue?.level, escalationLevel]);

  async function acceptSelectedIssue() {
    if (!selectedIssue || !selectedIssue.allowedActions.includes('ACCEPT') || acceptIssue.isPending) return;
    setActionError(null);
    try {
      await acceptIssue.mutateAsync({ issueId: selectedIssue.id });
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : 'Không thể nhận xử lý vướng mắc.');
    }
  }

  async function submitEscalation() {
    if (!selectedIssue || !selectedIssue.allowedActions.includes('ESCALATE') || !escalationReason.trim() || escalateIssue.isPending) return;
    setActionError(null);
    try {
      await escalateIssue.mutateAsync({ issueId: selectedIssue.id, level: escalationLevel, reason: escalationReason.trim() });
      setEscalationOpen(false);
      setEscalationReason('');
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : 'Không thể chuyển cấp vướng mắc.');
    }
  }

  async function submitResolution() {
    if (!selectedIssue || !selectedIssue.allowedActions.includes('RESOLVE') || !resolution.trim() || resolveIssue.isPending) return;
    setActionError(null);
    try {
      await resolveIssue.mutateAsync({ issueId: selectedIssue.id, resolution: resolution.trim() });
      setResolutionOpen(false);
      setResolution('');
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : 'Không thể ghi cách giải quyết.');
    }
  }

  async function confirmClose() {
    if (!selectedIssue || !selectedIssue.allowedActions.includes('CLOSE') || closeIssue.isPending) return;
    setActionError(null);
    try {
      await closeIssue.mutateAsync({ issueId: selectedIssue.id });
      setCloseConfirmOpen(false);
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : 'Không thể xác nhận đóng vướng mắc.');
    }
  }

  async function submitRejectResolution() {
    if (!selectedIssue || !selectedIssue.allowedActions.includes('REJECT') || !rejectReason.trim() || rejectResolution.isPending) return;
    setActionError(null);
    try {
      await rejectResolution.mutateAsync({ issueId: selectedIssue.id, reason: rejectReason.trim() });
      setRejectOpen(false);
      setRejectReason('');
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : 'Không thể gửi yêu cầu xem lại cách giải quyết.');
    }
  }

  function openResolution() {
    setResolution('');
    setActionError(null);
    setResolutionOpen(true);
  }

  function openRejectResolution() {
    setRejectReason('');
    setActionError(null);
    setRejectOpen(true);
  }

  function openCreate() {
    setMessage(null);
    setCreateError(null);
    setTaskSearch('');
    setSelectedTaskId(linkedTaskId && Number.isSafeInteger(linkedTaskId) && linkedTaskId > 0 ? linkedTaskId : 0);
    setCategory('OTHER');
    setLevel('COORDINATION');
    setIsBlocking(false);
    setContent('');
    setDialogOpen(true);
  }

  async function submitIssue() {
    if (!selectedTask || !createAction?.enabled || !content.trim() || createIssue.isPending) return;
    try {
      await createIssue.mutateAsync({ taskId: selectedTask.id, category, level, content: content.trim(), isBlocking });
      setDialogOpen(false);
      setPage(1);
      setMine('REPORTED');
      setMessage(`Đã ghi vướng mắc cho Công việc ${selectedTask.code}.`);
    } catch (cause) {
      setCreateError(cause instanceof Error ? cause.message : 'Không thể ghi vướng mắc.');
    }
  }

  async function changeExternalCause(issue: IssueDto) {
    const external = issue.externalCause !== true;
    try {
      await markExternal.mutateAsync({ issueId: issue.id, external });
      setMessage(external ? 'Đã đánh dấu nguyên nhân ngoài Tổ.' : 'Đã bỏ đánh dấu nguyên nhân ngoài Tổ.');
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : 'Không thể cập nhật nguyên nhân vướng mắc.');
    }
  }

  const columns: DataColumn<IssueDto>[] = [
    { key: 'content', label: 'Nội dung', width: 220, sortValue: (row) => row.content, render: (item) => <Text numberOfLines={2} style={styles.cellStrong}>{item.content}</Text> },
    { key: 'task', label: 'Công việc', width: 100, sortValue: (row) => row.taskCode, render: (item) => <Text numberOfLines={2} style={styles.cell}>{item.taskCode}</Text> },
    { key: 'category', label: 'Loại', width: 110, sortValue: (row) => ISSUE_CATEGORY_LABEL[row.category], render: (item) => <Text numberOfLines={2} style={styles.cell}>{ISSUE_CATEGORY_LABEL[item.category]}</Text> },
    { key: 'level', label: 'Cấp', width: 90, sortValue: (row) => ISSUE_LEVEL_LABEL[row.level], render: (item) => <Text style={styles.cell}>{ISSUE_LEVEL_LABEL[item.level]}</Text> },
    { key: 'blocking', label: 'Chặn', width: 70, sortValue: (row) => row.isBlocking, render: (item) => <Text style={[styles.cell, item.isBlocking && styles.blockingText]}>{item.isBlocking ? 'Có' : 'Không'}</Text> },
    { key: 'handler', label: 'Người xử lý', width: 130, sortValue: (row) => row.handlerName, render: (item) => <Text numberOfLines={2} style={styles.cell}>{item.handlerName}</Text> },
    { key: 'status', label: 'Trạng thái', width: 106, sortValue: (row) => ISSUE_STATUS_LABEL[row.status], render: (item) => <Text style={styles.cell}>{ISSUE_STATUS_LABEL[item.status]}</Text> },
  ];

  if (!SCREEN || !validProjectId) return <Text style={styles.state}>Không tìm thấy dự án.</Text>;
  if (!canManage) return <Text style={styles.state}>Màn hình này dành cho Điều phối viên hoặc Quản lý dự án trên Web.</Text>;

  return (
      <View style={styles.page}>
      <View style={[styles.heading, narrow && styles.headingNarrow]}>
        <View style={styles.titleBlock}>
          <Text style={styles.title}>{SCREEN.name}</Text>
        </View>
        {canCreate ? <Button label="Ghi vướng mắc" onPress={openCreate} /> : null}
      </View>

      {message ? <Text accessibilityLiveRegion="polite" style={styles.message}>{message}</Text> : null}
      {issuesQuery.error ? <Text accessibilityRole="alert" style={styles.error}>{issuesQuery.error instanceof Error ? issuesQuery.error.message : 'Không tải được danh sách vướng mắc.'}</Text> : null}

      <View style={styles.layout}>
        <ScrollView
          style={styles.layoutScroll}
          contentContainerStyle={[styles.layoutScrollContent, narrow ? styles.layoutScrollContentNarrow : styles.layoutScrollContentWide]}
          scrollEnabled={narrow}
          showsVerticalScrollIndicator={narrow}
        >
        <View style={[styles.listPanel, narrow && styles.listPanelNarrow]}>
          <IssueListFilters view={view} counts={issueViewCounts} mineCounts={issueMineCounts} mine={mine} onViewChange={changeView} onMineChange={changeFilter} />
          {issuesQuery.isLoading ? <ActivityIndicator color={color.primary} /> : null}
          <ScrollView style={styles.tableScroll}>
            <DataTable
              columns={columns}
              rows={issues}
              sorting={{ value: sort, onChange: (next) => { setSort(next); setPage(1); } }}
              pagination={sort ? { page, pageSize: 20 } : undefined}
              tableWidth={826}
              getRowKey={(item) => item.id}
              getRowBackgroundColor={(item) => item.id === selectedId ? '#EFF6FF' : undefined}
              getRowOpacity={(item) => item.status === ISSUE_STATUSES.at(-1) ? 0.55 : 1}
              onRowPress={(item) => setSelectedId(item.id)}
              emptyLabel={mine === 'HANDLING' ? 'Bạn chưa có vướng mắc đang xử lý.' : mine === 'REPORTED' ? 'Bạn chưa ghi vướng mắc nào.' : 'Chưa có vướng mắc.'}
            />
          </ScrollView>
          <View style={styles.pagination}>
            <Text style={styles.muted}>{total === 0 ? '0 vướng mắc' : `${(page - 1) * 20 + 1}–${Math.min(page * 20, total)} trong ${total} vướng mắc`}</Text>
            <View style={styles.pageButtons}>
              <Button kind="secondary" size="compact" label="‹" disabled={page <= 1} onPress={() => setPage((current) => Math.max(1, current - 1))} />
              <Text style={styles.pageNumber}>{page} / {Math.max(1, Math.ceil(total / 20))}</Text>
              <Button kind="secondary" size="compact" label="›" disabled={page * 20 >= total} onPress={() => setPage((current) => current + 1)} />
            </View>
          </View>
        </View>

        <View style={[styles.detailPanel, narrow && styles.detailPanelNarrow]}>
          <ScrollView style={[styles.detailScroll, narrow && styles.detailScrollNarrow]} contentContainerStyle={styles.detailScrollContent}>
              {selected ? <>
                <View style={styles.detailHeader}>
                  <StatusChip label={ISSUE_STATUS_LABEL[selected.status]} colorName={issueStatusColor(selected.status)} />
                  {selected.isBlocking ? <StatusChip label="Có chặn" colorName="orange" /> : null}
                </View>
              <Text style={styles.taskTitle}>{selected.content}</Text>
              <View style={styles.card}>
                <Info label="Công việc" value={selected.taskCode} />
                  <Info label="Loại · Cấp" value={`${ISSUE_CATEGORY_LABEL[selected.category]} · ${ISSUE_LEVEL_LABEL[selected.level]}`} />
                  <Info label="Người ghi nhận" value={selected.reporterName} />
                <Info label="Người xử lý" value={selected.handlerName} />
              </View>
                {selected.resolution ? <View style={styles.card}>
                  <Text style={styles.historyTitle}>Cách giải quyết</Text>
                  <Text style={styles.infoValue}>{selected.resolution}</Text>
                </View> : null}
                <View style={styles.card}>
                  <Info label="Số lần chuyển cấp" value={String(selected.escalationCount)} />
                </View>
                {selectedIssue ? <IssueHistoryPanels issue={selectedIssue} history={selectedIssue.history} /> : null}
                {selected.allowedActions.includes('MARK_EXTERNAL') ? <View style={styles.causeCard}>
                  <Text style={styles.historyTitle}>Nguyên nhân</Text>
                  <Button
                    kind={selected.externalCause === true ? undefined : 'secondary'}
                    label="Nguyên nhân ngoài Tổ"
                    disabled={markExternal.isPending}
                    onPress={() => void changeExternalCause(selected)}
                  />
                  <Text style={styles.muted}>Khi vướng mắc đóng, lần kiểm Không đạt này không tính cho báo cáo chất lượng của Tổ.</Text>
                </View> : selected.externalCause !== null ? <View style={styles.causeCard}>
                  <Text style={styles.historyTitle}>Nguyên nhân</Text>
                  <Text style={styles.infoValue}>{selected.externalCause ? 'Nguyên nhân ngoài Tổ' : 'Trong phạm vi Tổ'}</Text>
                </View> : null}
              </> : selectedId === linkedIssueId && linkedIssueId !== null ? <View style={styles.emptyDetail}>
                {selectedIssueQuery.isLoading ? <ActivityIndicator color={color.primary} /> : null}
                <Text style={styles.emptyTitle}>{selectedIssueQuery.isLoading ? 'Đang tải vướng mắc…' : 'Không còn quyền xem'}</Text>
                <Text style={styles.muted}>{selectedIssueQuery.isLoading ? 'Thông tin chi tiết sẽ hiển thị tại đây.' : 'Bạn không còn quyền xem vướng mắc này.'}</Text>
              </View> : <View style={styles.emptyDetail}>
                <Text style={styles.emptyTitle}>Chọn một vướng mắc</Text>
                <Text style={styles.muted}>Thông tin chi tiết sẽ hiển thị tại đây.</Text>
              </View>}
          </ScrollView>
          {selected ? <View style={styles.detailActions}>
            {actionError ? <Text accessibilityRole="alert" style={styles.error}>{actionError}</Text> : null}
            {selectedIssue?.allowedActions.includes('ACCEPT') ? <Button label={acceptIssue.isPending ? 'Đang nhận…' : 'Nhận xử lý'} disabled={acceptIssue.isPending} onPress={() => void acceptSelectedIssue()} /> : null}
            {selectedIssue?.allowedActions.includes('ESCALATE') ? <Button kind="secondary" label="Chuyển cấp" onPress={() => setEscalationOpen(true)} /> : null}
            {selectedIssue?.allowedActions.includes('RESOLVE') ? <Button label="Ghi cách giải quyết" onPress={openResolution} /> : null}
            {selectedIssue?.allowedActions.includes('CLOSE') ? <Button label="Xác nhận đóng" onPress={() => setCloseConfirmOpen(true)} /> : null}
            {selectedIssue?.allowedActions.includes('REJECT') ? <Button kind="secondary" label="Chưa đồng ý" onPress={openRejectResolution} /> : null}
          </View> : null}
        </View>
        </ScrollView>
      </View>

      <Modal transparent visible={dialogOpen} animationType="fade" onRequestClose={() => setDialogOpen(false)}>
        <View style={styles.overlay}>
          <ScrollView contentContainerStyle={styles.dialogScroll} keyboardShouldPersistTaps="handled">
            <View style={styles.dialog}>
              <Text style={styles.dialogTitle}>Ghi vướng mắc</Text>
              <Text style={styles.muted}>Ghi nhận trở ngại gắn với Công việc. Việc ghi vướng mắc không đổi trạng thái Công việc hoặc Tổ được giao.</Text>
              <View style={styles.fieldGroup}>
                <Text style={styles.label}>Tìm Công việc</Text>
                <TextInput value={taskSearch} onChangeText={setTaskSearch} placeholder="Nhập mã hoặc tên Công việc" style={styles.input} />
              </View>
              <SelectField label="Công việc" required value={selectedTaskId > 0 ? String(selectedTaskId) : ''} options={displayTaskOptions} onChange={(value) => setSelectedTaskId(Number(value))} placeholder={taskTrackingQuery.isLoading ? 'Đang tải Công việc…' : 'Chọn Công việc'} />
              {selectedTask ? <Text style={styles.muted}>{selectedTask.areaCode} · {selectedTask.areaName}</Text> : null}
              {selectedTaskId > 0 && selectedTask && !createAction?.enabled ? <Text style={styles.error}>{createAction?.disabledReason ?? 'Bạn chưa thể ghi vướng mắc cho Công việc này.'}</Text> : null}
              <View style={[styles.formRow, narrow && styles.formRowNarrow]}>
                <SelectField label="Loại" required value={category} options={ISSUE_CATEGORIES.map((value) => ({ value, label: ISSUE_CATEGORY_LABEL[value] }))} onChange={(value) => setCategory(value as IssueCategory)} />
                <SelectField label="Cấp xử lý" required value={level} options={ISSUE_LEVELS.map((value) => ({ value, label: ISSUE_LEVEL_LABEL[value] }))} onChange={(value) => setLevel(value as IssueLevel)} />
              </View>
              <View style={styles.fieldGroup}>
                <Text style={styles.label}>Chặn Công việc *</Text>
                <View style={styles.choiceRow}>
                  {[true, false].map((value) => <Pressable key={String(value)} accessibilityRole="radio" accessibilityState={{ checked: isBlocking === value }} onPress={() => setIsBlocking(value)} style={[styles.choice, isBlocking === value && styles.choiceSelected]}>
                    <Text style={[styles.choiceText, isBlocking === value && styles.choiceTextSelected]}>{value ? 'Có' : 'Không'}</Text>
                  </Pressable>)}
                </View>
              </View>
              <View style={styles.fieldGroup}>
                <Text style={styles.label}>Nội dung *</Text>
                <TextInput value={content} onChangeText={setContent} multiline maxLength={4000} placeholder="Mô tả trở ngại đang gặp" textAlignVertical="top" style={styles.textArea} />
              </View>
              {taskTrackingQuery.error ? <Text style={styles.error}>{taskTrackingQuery.error instanceof Error ? taskTrackingQuery.error.message : 'Không tải được danh sách Công việc.'}</Text> : null}
              {createError ? <Text accessibilityRole="alert" style={styles.error}>{createError}</Text> : null}
              <View style={styles.dialogActions}>
                <Button kind="secondary" label="Quay lại" onPress={() => setDialogOpen(false)} />
                <Button label={createIssue.isPending ? 'Đang lưu…' : 'Ghi vướng mắc'} disabled={!selectedTask || !createAction?.enabled || !content.trim() || createIssue.isPending} onPress={() => void submitIssue()} />
              </View>
              </View>
            </ScrollView>
          </View>
      </Modal>

        <Modal transparent visible={escalationOpen} animationType="fade" onRequestClose={() => setEscalationOpen(false)}>
          <View style={styles.overlay}>
            <ScrollView contentContainerStyle={styles.dialogScroll} keyboardShouldPersistTaps="handled">
              <View style={styles.escalationDialog}>
                <Text style={styles.dialogTitle}>Chuyển cấp vướng mắc</Text>
                <SelectField label="Cấp mới" required value={escalationLevel} options={ISSUE_LEVELS.filter((value) => value !== selectedIssue?.level).map((value) => ({
                  value,
                  label: ISSUE_LEVEL_LABEL[value],
                  ...(value === 'CREW' ? { disabled: issueTaskQuery.isLoading || !issueTask?.assignment } : {}),
                }))} onChange={(value) => setEscalationLevel(value as IssueLevel)} />
                {issueTaskQuery.error ? <Text style={styles.error}>{issueTaskQuery.error instanceof Error ? issueTaskQuery.error.message : 'Không tải được phân công Công việc.'}</Text> : null}
                {escalationLevel === 'CREW' && !issueTaskQuery.isLoading && issueTask?.assignment === null ? <Text style={styles.muted}>Công việc chưa được phân Tổ nên chưa thể chuyển cấp Tổ.</Text> : null}
                <View style={styles.fieldGroup}>
                  <Text style={styles.label}>Lý do *</Text>
                  <TextInput value={escalationReason} onChangeText={setEscalationReason} multiline maxLength={1000} placeholder="Nêu lý do chuyển cấp" placeholderTextColor={color.textMuted} textAlignVertical="top" style={styles.textArea} />
                </View>
                <Text style={styles.muted}>Người xử lý sẽ đổi theo cấp mới. Trạng thái vướng mắc được giữ nguyên.</Text>
                {actionError ? <Text accessibilityRole="alert" style={styles.error}>{actionError}</Text> : null}
                <View style={styles.dialogActions}>
                  <Button kind="secondary" label="Quay lại" onPress={() => setEscalationOpen(false)} />
                  <Button label={escalateIssue.isPending ? 'Đang chuyển…' : 'Xác nhận'} disabled={!escalationReason.trim() || (escalationLevel === 'CREW' && !issueTask?.assignment) || escalateIssue.isPending} onPress={() => void submitEscalation()} />
                </View>
                </View>
              </ScrollView>
            </View>
          </Modal>
        <Modal transparent visible={resolutionOpen} animationType="fade" onRequestClose={() => setResolutionOpen(false)}>
          <View style={styles.overlay}>
            <ScrollView contentContainerStyle={styles.dialogScroll} keyboardShouldPersistTaps="handled">
              <View style={styles.escalationDialog}>
                  <Text style={styles.dialogTitle}>Ghi cách giải quyết</Text>
                  <Text style={styles.muted}>Vướng mắc chuyển sang {ISSUE_STATUS_LABEL.RESOLVED}. {selectedIssue?.reporterName ?? 'Người ghi nhận'} nhận thông báo.</Text>
                <View style={styles.fieldGroup}>
                  <Text style={styles.label}>Cách giải quyết *</Text>
                  <TextInput
                    accessibilityLabel="Cách giải quyết"
                    value={resolution}
                    onChangeText={setResolution}
                    multiline
                    maxLength={4000}
                      placeholder="Nhập cách giải quyết"
                      placeholderTextColor={color.textMuted}
                    textAlignVertical="top"
                    style={styles.textArea}
                  />
                </View>
                {actionError ? <Text accessibilityRole="alert" style={styles.error}>{actionError}</Text> : null}
                <View style={styles.dialogActions}>
                    <Button kind="secondary" label="Quay lại" onPress={() => setResolutionOpen(false)} />
                    <Button label={resolveIssue.isPending ? 'Đang ghi…' : 'Xác nhận'} disabled={!resolution.trim() || resolveIssue.isPending} onPress={() => void submitResolution()} />
                </View>
              </View>
            </ScrollView>
          </View>
        </Modal>
        <Modal transparent visible={closeConfirmOpen} animationType="fade" onRequestClose={() => setCloseConfirmOpen(false)}>
          <View style={styles.overlay}>
              <View style={[styles.dialog, styles.confirmDialog]}>
                <Text style={styles.dialogTitle}>Xác nhận đóng vướng mắc?</Text>
                <Text style={styles.muted}>Vướng mắc chuyển sang {ISSUE_STATUS_LABEL.CLOSED}. {selectedIssue?.reporterName ?? 'Người ghi nhận'} nhận thông báo.</Text>
              {actionError ? <Text accessibilityRole="alert" style={styles.error}>{actionError}</Text> : null}
              <View style={styles.dialogActions}>
                  <Button kind="secondary" label="Quay lại" onPress={() => setCloseConfirmOpen(false)} />
                  <Button label={closeIssue.isPending ? 'Đang xác nhận…' : 'Xác nhận'} disabled={closeIssue.isPending} onPress={() => void confirmClose()} />
              </View>
            </View>
          </View>
        </Modal>
        <Modal transparent visible={rejectOpen} animationType="fade" onRequestClose={() => setRejectOpen(false)}>
          <View style={styles.overlay}>
            <ScrollView contentContainerStyle={styles.dialogScroll} keyboardShouldPersistTaps="handled">
              <View style={styles.escalationDialog}>
                  <Text style={styles.dialogTitle}>Chưa đồng ý cách giải quyết?</Text>
                  <Text style={styles.muted}>Vướng mắc chuyển về {ISSUE_STATUS_LABEL.IN_PROGRESS} để {selectedIssue?.handlerName ?? 'người xử lý'} giải quyết tiếp.</Text>
                <View style={styles.fieldGroup}>
                    <Text style={styles.label}>Lý do *</Text>
                  <TextInput
                    accessibilityLabel="Lý do chưa đồng ý"
                    value={rejectReason}
                    onChangeText={setRejectReason}
                    multiline
                    maxLength={255}
                      placeholder="Nhập lý do"
                    textAlignVertical="top"
                    style={styles.textArea}
                  />
                </View>
                {actionError ? <Text accessibilityRole="alert" style={styles.error}>{actionError}</Text> : null}
                <View style={styles.dialogActions}>
                    <Button kind="secondary" label="Quay lại" onPress={() => setRejectOpen(false)} />
                    <Button label={rejectResolution.isPending ? 'Đang gửi…' : 'Xác nhận'} disabled={!rejectReason.trim() || rejectResolution.isPending} onPress={() => void submitRejectResolution()} />
                </View>
              </View>
            </ScrollView>
          </View>
        </Modal>
      </View>
  );
}

function Info({ label, value }: { label: string; value: string }) {
  return <View style={styles.info}><Text style={styles.infoLabel}>{label}</Text><Text style={styles.infoValue}>{value}</Text></View>;
}

function IssueHistoryPanels({ issue, history }: { issue: IssueDto; history: IssueHistory }) {
  const statusByAction: Record<string, IssueDto['status']> = {
    ISSUE_CREATE: ISSUE_STATUSES[0]!,
    ISSUE_ACCEPT: ISSUE_STATUSES[1]!,
    ISSUE_REJECT: ISSUE_STATUSES[1]!,
    ISSUE_RESOLVE: ISSUE_STATUSES[2]!,
    ISSUE_CLOSE: ISSUE_STATUSES.at(-1)!,
  };
  const orderedHistory = [...history].sort((left, right) =>
    Date.parse(left.occurredAt) - Date.parse(right.occurredAt) || left.id - right.id);
  const durations: Array<{ id: number; status: IssueDto['status']; since: number; elapsed: number }> = [];
  let currentStatus: IssueDto['status'] = ISSUE_STATUSES[0]!;
  let currentSince = Date.parse(issue.recordedAt);
  for (const event of orderedHistory) {
    const nextStatus = statusByAction[event.action];
    const occurredAt = Date.parse(event.occurredAt);
    if (!nextStatus || nextStatus === currentStatus || !Number.isFinite(occurredAt)) continue;
    durations.push({ id: event.id, status: currentStatus, since: currentSince, elapsed: Math.max(0, occurredAt - currentSince) });
    currentStatus = nextStatus;
    currentSince = occurredAt;
  }
  if (currentStatus !== issue.status) currentStatus = issue.status;
  durations.push({ id: 0, status: currentStatus, since: currentSince, elapsed: Math.max(0, Date.now() - currentSince) });

  return <>
    <View style={styles.card}>
      <Text style={styles.historyTitle}>Thời gian ở từng trạng thái</Text>
      {durations.map((item) => <View key={item.id || `current-${item.status}`} style={styles.historyRow}>
        <Text style={styles.infoValue}>{ISSUE_STATUS_LABEL[item.status]} · {formatElapsed(item.elapsed)}</Text>
        <Text style={styles.muted}>Từ {fmtDateTime(new Date(item.since).toISOString())}</Text>
      </View>)}
    </View>
    <View style={styles.card}>
      <Text style={styles.historyTitle}>Lịch sử vướng mắc</Text>
      {orderedHistory.map((event) => <View key={event.id} style={styles.historyRow}>
        <Text style={styles.infoValue}>{event.actionLabel} · {event.actorName}</Text>
        <Text style={styles.muted}>{fmtDateTime(event.occurredAt)}</Text>
        {event.reason ? <Text style={styles.infoValue}>Lý do: {event.reason}</Text> : null}
        {event.fromLevel || event.toLevel ? <Text style={styles.muted}>{event.fromLevel ? ISSUE_LEVEL_LABEL[event.fromLevel] : ''}{event.fromLevel && event.toLevel ? ' → ' : ''}{event.toLevel ? ISSUE_LEVEL_LABEL[event.toLevel] : ''}{event.newHandlerName ? ` · ${event.newHandlerName}` : ''}</Text> : null}
      </View>)}
      {orderedHistory.length === 0 ? <Text style={styles.muted}>Chưa có lịch sử thay đổi.</Text> : null}
    </View>
  </>;
}

function formatElapsed(milliseconds: number): string {
  const totalMinutes = Math.floor(milliseconds / 60_000);
  const days = Math.floor(totalMinutes / 1_440);
  const hours = Math.floor((totalMinutes % 1_440) / 60);
  const minutes = totalMinutes % 60;
  if (days > 0) return `${days} ngày ${hours} giờ`;
  if (hours > 0) return `${hours} giờ ${minutes} phút`;
  return `${minutes} phút`;
}

function issueStatusColor(status: IssueDto['status']): 'blue' | 'green' | 'gray' {
  if (status === 'RESOLVED') return 'green';
  if (status === 'CLOSED') return 'gray';
  return 'blue';
}

function firstParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

const styles = StyleSheet.create({
  page: { flex: 1, minHeight: 0, gap: 12, backgroundColor: color.bg },
  heading: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', gap: 12 },
  headingNarrow: { flexDirection: 'column', alignItems: 'stretch' },
  titleBlock: { gap: 2 },
  title: { color: color.text, fontFamily: font.family, fontSize: 20, lineHeight: 28, fontWeight: '700' },
  subtitle: { color: color.textMuted, fontFamily: font.family, fontSize: 13, lineHeight: 19 },
  layout: { flex: 1, minHeight: 0, flexDirection: 'row', alignItems: 'stretch' },
  layoutScroll: { flex: 1, minHeight: 0 },
  layoutScrollContent: { flexGrow: 1 },
  layoutScrollContentWide: { height: '100%', flexDirection: 'row', alignItems: 'stretch' },
  layoutScrollContentNarrow: { flexDirection: 'column', alignItems: 'stretch' },
  listPanel: { flex: 1, minWidth: 0, minHeight: 0, backgroundColor: color.bg },
  detailPanel: { width: 520, minHeight: 0, flexShrink: 0, gap: 12, paddingLeft: 20, borderLeftWidth: 1, borderColor: color.border, backgroundColor: color.bg },
  listPanelNarrow: { width: '100%', minWidth: 0, height: 320, minHeight: 320, flex: 0 },
  detailPanelNarrow: { width: '100%', minWidth: 0, minHeight: 0, flex: 0, paddingLeft: 0, paddingTop: 16, marginTop: 12, borderLeftWidth: 0, borderTopWidth: 1 },
  tableScroll: { flex: 1, minHeight: 0 },
  detailScroll: { flex: 1, minHeight: 0 },
  detailScrollNarrow: { flex: 0, minHeight: 0 },
  detailScrollContent: { gap: 12, paddingBottom: 12 },
    detailActions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 8, paddingTop: 12, borderTopWidth: 1, borderColor: color.border },
  cell: { color: color.text, fontFamily: font.family, fontSize: 13, lineHeight: 18 },
  cellStrong: { color: color.text, fontFamily: font.family, fontSize: 13, lineHeight: 18, fontWeight: '600' },
  blockingText: { color: '#991B1B', fontWeight: '700' },
  pagination: { minHeight: 46, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8, paddingTop: 8 },
  pageButtons: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  pageNumber: { color: color.textMuted, fontFamily: font.family, fontSize: 13 },
  detailHeader: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
      taskTitle: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '600' },
    card: { gap: 12, padding: 16, borderWidth: 1, borderColor: color.border, borderRadius: 12, backgroundColor: color.bg },
  info: { gap: 3 },
    infoLabel: { color: color.textMuted, fontFamily: font.family, fontSize: 12, lineHeight: 16 },
  infoValue: { color: color.text, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  historyRow: { gap: 3, paddingVertical: 8, borderTopWidth: 1, borderColor: color.border },
  emptyDetail: { flex: 1, minHeight: 180, justifyContent: 'center', gap: 8 },
  emptyTitle: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '600' },
      historyTitle: { color: color.text, fontFamily: font.family, fontSize: 15, lineHeight: 22, fontWeight: '700' },
  muted: { color: color.textMuted, fontFamily: font.family, fontSize: 13, lineHeight: 19 },
  message: { color: '#166534', fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  error: { color: '#991B1B', fontFamily: font.family, fontSize: 13, lineHeight: 19 },
  state: { padding: 16, color: color.text, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  overlay: { flex: 1, justifyContent: 'center', padding: 16, backgroundColor: color.overlay },
  dialogScroll: { flexGrow: 1, justifyContent: 'center', paddingVertical: 16 },
  dialog: { width: '100%', maxWidth: 620, alignSelf: 'center', gap: 14, padding: 20, borderRadius: 10, backgroundColor: color.bg },
    escalationDialog: { width: '100%', maxWidth: 480, alignSelf: 'center', gap: 16, padding: 24, borderRadius: 10, backgroundColor: color.bg },
    confirmDialog: { maxWidth: 480 },
    causeCard: { gap: 10, padding: 14, borderWidth: 1, borderColor: color.border, borderRadius: 8, backgroundColor: color.bg },
  dialogTitle: { color: color.text, fontFamily: font.family, fontSize: 18, lineHeight: 26, fontWeight: '700' },
  fieldGroup: { gap: 6 },
  label: { color: color.text, fontFamily: font.family, fontSize: 13, lineHeight: 19, fontWeight: '600' },
  input: { minHeight: 42, borderWidth: 1, borderColor: color.border, borderRadius: 8, paddingHorizontal: 12, color: color.text, fontFamily: font.family, fontSize: 14, outlineWidth: 0 },
  textArea: { minHeight: 106, borderWidth: 1, borderColor: color.border, borderRadius: 8, padding: 12, color: color.text, fontFamily: font.family, fontSize: 14, lineHeight: 20, outlineWidth: 0 },
  formRow: { flexDirection: 'row', gap: 12 },
  formRowNarrow: { flexDirection: 'column' },
  choiceRow: { flexDirection: 'row', gap: 8 },
  choice: { flex: 1, minHeight: 42, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: color.border, borderRadius: 8, backgroundColor: color.bg },
  choiceSelected: { borderWidth: 2, borderColor: color.primary, backgroundColor: '#DBEAFE' },
  choiceText: { color: color.text, fontFamily: font.family, fontSize: 14, fontWeight: '600' },
  choiceTextSelected: { color: color.primary },
  dialogActions: { flexDirection: 'row', justifyContent: 'flex-end', flexWrap: 'wrap', gap: 8 },
});
