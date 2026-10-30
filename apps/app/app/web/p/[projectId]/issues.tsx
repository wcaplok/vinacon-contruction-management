// MH-W19 Danh sách và chi tiết Vướng mắc
import { useEffect, useMemo, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { ISSUE_CATEGORIES, ISSUE_CATEGORY_LABEL, ISSUE_LEVELS, ISSUE_LEVEL_LABEL, ISSUE_STATUSES, ISSUE_STATUS_LABEL, SCREENS, issueSchema, taskCardSchema, taskDetailSchema, type IssueCategory, type IssueDto, type IssueLevel, type IssueStatus, type TaskCardDto } from '@vinacon/shared';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { z } from 'zod';
import { useCmd, useQ } from '../../../../src/api/hooks';
import { useSession } from '../../../../src/session';
import { fmtDateTime } from '../../../../src/format';
import { Button } from '../../../../src/ui/Button';
import { DataTable, type DataColumn } from '../../../../src/ui/DataTable';
import { SelectField, type SelectOption } from '../../../../src/ui/SelectField';
import { color, font } from '../../../../src/ui/theme';

export const SCREEN = SCREENS.find((screen) => screen.code === 'MH-W19')!;

const issuePageSchema = z.object({ items: z.array(issueSchema), total: z.number() });
const taskPageSchema = z.object({ items: z.array(taskCardSchema), total: z.number() });
type MineFilter = '' | 'REPORTED' | 'HANDLING';

export default function WebIssuesScreen() {
  const { projectId: rawProjectId, taskId: rawTaskId, create: rawCreate } = useLocalSearchParams<{ projectId: string; taskId?: string | string[]; create?: string | string[] }>();
  const projectId = Number(rawProjectId);
  const linkedTaskText = firstParam(rawTaskId);
  const linkedTaskId = linkedTaskText ? Number(linkedTaskText) : null;
  const createParam = firstParam(rawCreate);
  const validProjectId = Number.isSafeInteger(projectId) && projectId > 0;
  const { width } = useWindowDimensions();
  const narrow = width < 1000;
  const { me } = useSession();
  const project = me?.projects.find((item) => item.id === projectId);
  const canManage = Boolean(project?.roles.some((role) => role === 'COORDINATOR' || role === 'PROJECT_MANAGER')) && me?.channel === 'WEB';
  const canCreate = Boolean(project?.roles.includes('COORDINATOR')) && me?.channel === 'WEB';
  const [mine, setMine] = useState<MineFilter>('');
  const [status, setStatus] = useState<IssueStatus | ''>('');
  const [categoryFilter, setCategoryFilter] = useState<IssueCategory | ''>('');
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [page, setPage] = useState(1);
  const [dialogOpen, setDialogOpen] = useState(createParam === '1' && canCreate);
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
    ...(mine ? { mine } : {}),
    ...(status ? { status } : {}),
    ...(categoryFilter ? { category: categoryFilter } : {}),
    ...(linkedTaskId && Number.isSafeInteger(linkedTaskId) && linkedTaskId > 0 ? { taskId: linkedTaskId } : {}),
  }), [projectId, page, mine, status, categoryFilter, linkedTaskId]);
  const issuesQuery = useQ('ISSUES', issueParams, { enabled: validProjectId && canManage });
  const parsedIssues = issuePageSchema.safeParse(issuesQuery.data);
  const issues = parsedIssues.success ? parsedIssues.data.items : [];
  const total = parsedIssues.success ? parsedIssues.data.total : 0;
  const selected = issues.find((item) => item.id === selectedId) ?? null;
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
  const displayTaskOptions: SelectOption[] = selectedTask && !taskOptions.some((option) => option.value === String(selectedTask.id))
    ? [{ value: String(selectedTask.id), label: `${selectedTask.code} · ${selectedTask.name}` }, ...taskOptions]
    : taskOptions;
  const createAction = selectedTask?.allowedActions.find((action) => action.action === 'CREATE_ISSUE');
  const createIssue = useCmd('ISSUE_CREATE', { invalidate: ['ISSUES', 'TASK', 'TASK_TRACKING'] });
  const markExternal = useCmd('ISSUE_MARK_EXTERNAL', { invalidate: ['ISSUES'] });

  useEffect(() => {
    if (issues.length === 0) {
      setSelectedId(null);
      return;
    }
    if (selectedId === null || !issues.some((item) => item.id === selectedId)) setSelectedId(issues[0]!.id);
  }, [issues, selectedId]);

  function changeFilter(nextMine: MineFilter) {
    setMine(nextMine);
    setPage(1);
    setSelectedId(null);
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
    { key: 'task', label: 'Công việc', width: 170, render: (item) => <Text numberOfLines={2} style={styles.cellStrong}>{item.taskCode}</Text> },
    { key: 'category', label: 'Loại', width: 126, render: (item) => <Text numberOfLines={2} style={styles.cell}>{ISSUE_CATEGORY_LABEL[item.category]}</Text> },
    { key: 'level', label: 'Cấp', width: 104, render: (item) => <Text style={styles.cell}>{ISSUE_LEVEL_LABEL[item.level]}</Text> },
    { key: 'status', label: 'Trạng thái', width: 112, render: (item) => <Text style={styles.cell}>{ISSUE_STATUS_LABEL[item.status]}</Text> },
    { key: 'blocking', label: 'Chặn', width: 76, render: (item) => <Text style={[styles.cell, item.isBlocking && styles.blockingText]}>{item.isBlocking ? 'Có' : 'Không'}</Text> },
  ];

  if (!SCREEN || !validProjectId) return <Text style={styles.state}>Không tìm thấy dự án.</Text>;
  if (!canManage) return <Text style={styles.state}>Màn hình này dành cho Điều phối viên hoặc Quản lý dự án trên Web.</Text>;

  return (
    <ScrollView contentContainerStyle={styles.page}>
      <View style={[styles.heading, narrow && styles.headingNarrow]}>
        <View style={styles.titleBlock}>
          <Text style={styles.title}>{SCREEN.name}</Text>
          <Text style={styles.subtitle}>{project?.name ?? 'Dự án'}</Text>
        </View>
        {canCreate ? <Button label="Ghi vướng mắc" onPress={openCreate} /> : null}
      </View>

      {message ? <Text accessibilityLiveRegion="polite" style={styles.message}>{message}</Text> : null}
      {issuesQuery.error ? <Text accessibilityRole="alert" style={styles.error}>{issuesQuery.error instanceof Error ? issuesQuery.error.message : 'Không tải được danh sách vướng mắc.'}</Text> : null}

      <View style={[styles.layout, narrow && styles.layoutNarrow]}>
        <View style={[styles.listPanel, narrow && styles.panelNarrow]}>
          <View style={styles.tabs} accessibilityRole="tablist">
            {([
              ['HANDLING', 'Tôi xử lý'],
              ['REPORTED', 'Tôi ghi'],
              ['', 'Tất cả'],
            ] as const).map(([value, label]) => <Pressable key={value || 'ALL'} accessibilityRole="tab" accessibilityState={{ selected: mine === value }} onPress={() => changeFilter(value)} style={[styles.tab, mine === value && styles.tabSelected]}>
              <Text style={[styles.tabText, mine === value && styles.tabTextSelected]}>{label}</Text>
            </Pressable>)}
          </View>
          <View style={[styles.filters, narrow && styles.filtersNarrow]}>
            <SelectField label="Trạng thái" value={status} options={[{ value: '', label: 'Tất cả trạng thái' }, ...ISSUE_STATUSES.map((value) => ({ value, label: ISSUE_STATUS_LABEL[value] }))]} onChange={(value) => { setStatus(value as IssueStatus | ''); setPage(1); setSelectedId(null); }} />
            <SelectField label="Loại vướng mắc" value={categoryFilter} options={[{ value: '', label: 'Tất cả loại' }, ...ISSUE_CATEGORIES.map((value) => ({ value, label: ISSUE_CATEGORY_LABEL[value] }))]} onChange={(value) => { setCategoryFilter(value as IssueCategory | ''); setPage(1); setSelectedId(null); }} />
          </View>
          {issuesQuery.isLoading ? <ActivityIndicator color={color.primary} /> : null}
          <DataTable
            columns={columns}
            rows={issues}
            tableWidth={588}
            getRowKey={(item) => item.id}
            getRowBackgroundColor={(item) => item.id === selectedId ? '#EFF6FF' : undefined}
            onRowPress={(item) => setSelectedId(item.id)}
            emptyLabel={mine === 'HANDLING' ? 'Bạn chưa có vướng mắc đang xử lý.' : mine === 'REPORTED' ? 'Bạn chưa ghi vướng mắc nào.' : 'Chưa có vướng mắc.'}
          />
          <View style={styles.pagination}>
            <Text style={styles.muted}>{total === 0 ? '0 vướng mắc' : `${(page - 1) * 20 + 1}–${Math.min(page * 20, total)} trong ${total} vướng mắc`}</Text>
            <View style={styles.pageButtons}>
              <Button kind="secondary" size="compact" label="‹" disabled={page <= 1} onPress={() => setPage((current) => Math.max(1, current - 1))} />
              <Text style={styles.pageNumber}>{page} / {Math.max(1, Math.ceil(total / 20))}</Text>
              <Button kind="secondary" size="compact" label="›" disabled={page * 20 >= total} onPress={() => setPage((current) => current + 1)} />
            </View>
          </View>
        </View>

        <View style={[styles.detailPanel, narrow && styles.panelNarrow]}>
          {selected ? <>
            <View style={styles.detailHeader}>
              <Text style={styles.statusPill}>{ISSUE_STATUS_LABEL[selected.status]}</Text>
              {selected.isBlocking ? <Text style={styles.blockingPill}>Đang chặn Công việc</Text> : null}
            </View>
            <Text style={styles.taskTitle}>{selected.taskCode}</Text>
            <View style={styles.card}>
              <Info label="Loại" value={ISSUE_CATEGORY_LABEL[selected.category]} />
              <Info label="Cấp xử lý" value={ISSUE_LEVEL_LABEL[selected.level]} />
              <Info label="Người ghi" value={selected.reporterName} />
              <Info label="Người xử lý" value={selected.handlerName} />
              <Info label="Ghi nhận lúc" value={fmtDateTime(selected.recordedAt)} />
              <Info label="Đã nhận lúc" value={fmtDateTime(selected.receivedAt)} />
              <Info label="Nội dung" value={selected.content} />
              {selected.resolution ? <Info label="Cách xử lý" value={selected.resolution} /> : null}
              {selected.inspectionId !== null ? <Info label="Lần kiểm liên quan" value={`#${selected.inspectionId}`} /> : null}
              {selected.externalCause !== null ? <Info label="Nguyên nhân ngoài Tổ" value={selected.externalCause ? 'Có' : 'Không'} /> : null}
            </View>
            {selected.allowedActions.includes('MARK_EXTERNAL') ? <Button
              kind="secondary"
              label={selected.externalCause === true ? 'Bỏ đánh dấu nguyên nhân ngoài Tổ' : 'Đánh dấu nguyên nhân ngoài Tổ'}
              disabled={markExternal.isPending}
              onPress={() => void changeExternalCause(selected)}
            /> : null}
            <Button kind="secondary" label="Mở Công việc" onPress={() => router.push(`/web/p/${projectId}/tasks/${selected.taskId}` as never)} />
          </> : <View style={styles.emptyDetail}>
            <Text style={styles.emptyTitle}>Chọn một vướng mắc</Text>
            <Text style={styles.muted}>Thông tin chi tiết sẽ hiển thị tại đây.</Text>
          </View>}
        </View>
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
    </ScrollView>
  );
}

function Info({ label, value }: { label: string; value: string }) {
  return <View style={styles.info}><Text style={styles.infoLabel}>{label}</Text><Text style={styles.infoValue}>{value}</Text></View>;
}

function firstParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

const styles = StyleSheet.create({
  page: { flexGrow: 1, gap: 12, paddingBottom: 24, backgroundColor: color.bg },
  heading: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', gap: 12 },
  headingNarrow: { flexDirection: 'column', alignItems: 'stretch' },
  titleBlock: { gap: 2 },
  title: { color: color.text, fontFamily: font.family, fontSize: 20, lineHeight: 28, fontWeight: '700' },
  subtitle: { color: color.textMuted, fontFamily: font.family, fontSize: 13, lineHeight: 19 },
  layout: { flex: 1, minHeight: 0, flexDirection: 'row', alignItems: 'stretch' },
  layoutNarrow: { flexDirection: 'column' },
  listPanel: { flex: 1, minWidth: 0, backgroundColor: color.bg },
  detailPanel: { width: 420, flexShrink: 0, gap: 12, paddingLeft: 18, borderLeftWidth: 1, borderColor: color.border, backgroundColor: color.bg },
  panelNarrow: { width: '100%', minWidth: 0, paddingLeft: 0, paddingTop: 16, marginTop: 12, borderLeftWidth: 0, borderTopWidth: 1 },
  tabs: { minHeight: 40, flexDirection: 'row', flexWrap: 'wrap', gap: 16, borderBottomWidth: 1, borderColor: color.border },
  tab: { minHeight: 40, justifyContent: 'center', paddingHorizontal: 2, borderBottomWidth: 2, borderColor: 'transparent' },
  tabSelected: { borderColor: color.primary },
  tabText: { color: color.textMuted, fontFamily: font.family, fontSize: 13, lineHeight: 18 },
  tabTextSelected: { color: color.primary, fontWeight: '700' },
  filters: { flexDirection: 'row', gap: 12, paddingVertical: 12 },
  filtersNarrow: { flexDirection: 'column' },
  cell: { color: color.text, fontFamily: font.family, fontSize: 13, lineHeight: 18 },
  cellStrong: { color: color.text, fontFamily: font.family, fontSize: 13, lineHeight: 18, fontWeight: '600' },
  blockingText: { color: '#991B1B', fontWeight: '700' },
  pagination: { minHeight: 46, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8, paddingTop: 8 },
  pageButtons: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  pageNumber: { color: color.textMuted, fontFamily: font.family, fontSize: 13 },
  detailHeader: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  statusPill: { alignSelf: 'flex-start', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12, overflow: 'hidden', color: '#1E40AF', backgroundColor: '#DBEAFE', fontFamily: font.family, fontSize: 13, lineHeight: 18, fontWeight: '600' },
  blockingPill: { alignSelf: 'flex-start', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12, overflow: 'hidden', color: '#991B1B', backgroundColor: '#FEE2E2', fontFamily: font.family, fontSize: 12, lineHeight: 18, fontWeight: '600' },
  taskTitle: { color: color.text, fontFamily: font.family, fontSize: 18, lineHeight: 26, fontWeight: '700' },
  card: { gap: 10, padding: 14, borderWidth: 1, borderColor: color.border, borderRadius: 8, backgroundColor: color.bg },
  info: { gap: 3 },
  infoLabel: { color: color.textMuted, fontFamily: font.family, fontSize: 12, lineHeight: 17 },
  infoValue: { color: color.text, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  emptyDetail: { flex: 1, minHeight: 180, justifyContent: 'center', gap: 8 },
  emptyTitle: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '600' },
  muted: { color: color.textMuted, fontFamily: font.family, fontSize: 13, lineHeight: 19 },
  message: { color: '#166534', fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  error: { color: '#991B1B', fontFamily: font.family, fontSize: 13, lineHeight: 19 },
  state: { padding: 16, color: color.text, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  overlay: { flex: 1, justifyContent: 'center', padding: 16, backgroundColor: color.overlay },
  dialogScroll: { flexGrow: 1, justifyContent: 'center', paddingVertical: 16 },
  dialog: { width: '100%', maxWidth: 620, alignSelf: 'center', gap: 14, padding: 20, borderRadius: 10, backgroundColor: color.bg },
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
