// MH-M10 Danh sách và chi tiết Vướng mắc
import { useEffect, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { ISSUE_CATEGORY_LABEL, ISSUE_LEVELS, ISSUE_LEVEL_LABEL, ISSUE_STATUS_LABEL, ISSUE_STATUSES, SCREENS, issueSchema, taskDetailSchema, type IssueDto, type IssueLevel, type ListView } from '@vinacon/shared';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { z } from 'zod';
import { useCmd, useQ } from '../../../../src/api/hooks';
import { useSession } from '../../../../src/session';
import { fmtDateTime } from '../../../../src/format';
import { Button } from '../../../../src/ui/Button';
import { SelectField } from '../../../../src/ui/SelectField';
import { StatusChip } from '../../../../src/ui/StatusChip';
import { IssueListFilters, type IssueMineFilter } from '../../../../src/ui/IssueListFilters';
import { useRetainedListView } from '../../../../src/api/use-retained-list-view';
import { color, font } from '../../../../src/ui/theme';

const SCREEN = SCREENS.find((screen) => screen.code === 'MH-M10')!;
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
type IssueHistory = z.infer<typeof issueDetailSchema>['history'];

function issueTotal(data: unknown): number | undefined {
  const parsed = issuePageSchema.safeParse(data);
  return parsed.success ? parsed.data.total : undefined;
}

export default function MobileIssuesScreen() {
  const { projectId: rawProjectId, issueId: rawIssueId, ids: rawIds, level: rawLevel, taskId: rawTaskId } = useLocalSearchParams<{ projectId: string; issueId?: string | string[]; ids?: string | string[]; level?: string | string[]; taskId?: string | string[] }>();
  const projectId = Number(rawProjectId);
  const linkedIssueText = Array.isArray(rawIssueId) ? rawIssueId[0] : rawIssueId;
  const linkedIssueNumber = linkedIssueText ? Number(linkedIssueText) : null;
  const linkedIssueId = linkedIssueNumber !== null && Number.isSafeInteger(linkedIssueNumber) && linkedIssueNumber > 0 ? linkedIssueNumber : null;
  const linkedIds = Array.isArray(rawIds) ? rawIds[0] : rawIds;
  const hasIssueIds = Boolean(linkedIds && /^\d+(,\d+)*$/.test(linkedIds));
  const linkedLevelText = Array.isArray(rawLevel) ? rawLevel[0] : rawLevel;
  const linkedLevel = ISSUE_LEVELS.find((value) => value === linkedLevelText);
  const linkedTaskText = Array.isArray(rawTaskId) ? rawTaskId[0] : rawTaskId;
  const linkedTaskNumber = linkedTaskText ? Number(linkedTaskText) : null;
  const linkedTaskId = linkedTaskNumber !== null && Number.isSafeInteger(linkedTaskNumber) && linkedTaskNumber > 0 ? linkedTaskNumber : null;
  const hasLinkedContext = linkedIssueId !== null || hasIssueIds || linkedLevel !== undefined || linkedTaskId !== null;
  const validProjectId = Number.isSafeInteger(projectId) && projectId > 0;
  const { me } = useSession();
  const project = me?.projects.find((item) => item.id === projectId);
  const allowedRole = project?.roles.some((role) => ['CREW_LEADER', 'QC', 'COORDINATOR', 'PROJECT_MANAGER'].includes(role)) ?? false;
  const [tab, setTab] = useState<IssueMineFilter>(hasLinkedContext ? 'ALL' : 'HANDLING');
  const linkedViewKey = linkedIssueId ?? linkedIds ?? linkedTaskId ?? linkedLevel ?? 'list';
  const [view, setView] = useRetainedListView(`vinacon:list-view:issues:${projectId}:${me?.accountId ?? 0}:${linkedViewKey}`, hasLinkedContext ? 'ALL' : 'OPEN');
  const [selectedId, setSelectedId] = useState<number | null>(linkedIssueId);
  const [escalationOpen, setEscalationOpen] = useState(false);
  const [resolutionOpen, setResolutionOpen] = useState(false);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [escalationLevel, setEscalationLevel] = useState<IssueLevel>('COORDINATION');
  const [escalationReason, setEscalationReason] = useState('');
  const [resolution, setResolution] = useState('');
  const [rejectReason, setRejectReason] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);
  const query = useQ('ISSUES', {
    projectId,
    page: 1,
    pageSize: 50,
    view,
    ...(tab === 'ALL' || hasIssueIds || linkedLevel ? {} : { mine: tab }),
    ...(linkedLevel ? { level: linkedLevel } : {}),
    ...(hasIssueIds ? { ids: linkedIds } : {}),
    ...(linkedTaskId !== null ? { taskId: linkedTaskId } : {}),
  }, { enabled: validProjectId && allowedRole && me?.channel === 'MOBILE' });
  // Số lượng theo trạng thái là tổng độc lập với bộ lọc người liên quan bên dưới.
  const issueCountBase = {
    projectId,
    page: 1,
    pageSize: 1,
    ...(linkedLevel ? { level: linkedLevel } : {}),
    ...(hasIssueIds ? { ids: linkedIds } : {}),
    ...(linkedTaskId !== null ? { taskId: linkedTaskId } : {}),
  };
  const openIssueCountQuery = useQ('ISSUES', { ...issueCountBase, view: 'OPEN' }, { enabled: validProjectId && allowedRole && me?.channel === 'MOBILE' });
  const processedIssueCountQuery = useQ('ISSUES', { ...issueCountBase, view: 'PROCESSED' }, { enabled: validProjectId && allowedRole && me?.channel === 'MOBILE' });
  const allIssueCountQuery = useQ('ISSUES', { ...issueCountBase, view: 'ALL' }, { enabled: validProjectId && allowedRole && me?.channel === 'MOBILE' });
  const handlingIssueCountQuery = useQ('ISSUES', { ...issueCountBase, view, mine: 'HANDLING' }, { enabled: validProjectId && allowedRole && me?.channel === 'MOBILE' });
  const reportedIssueCountQuery = useQ('ISSUES', { ...issueCountBase, view, mine: 'REPORTED' }, { enabled: validProjectId && allowedRole && me?.channel === 'MOBILE' });
  const parsed = issuePageSchema.safeParse(query.data);
  const issues = parsed.success ? parsed.data.items : [];
  const total = parsed.success ? parsed.data.total : 0;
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
  const detailQuery = useQ('ISSUE', { issueId: selectedId ?? 0 }, { enabled: selectedId !== null });
  const parsedDetail = issueDetailSchema.safeParse(detailQuery.data);
  const detail = parsedDetail.success ? parsedDetail.data : null;
  const selected = issues.find((item) => item.id === selectedId) ?? detail;
  const issueTaskQuery = useQ('TASK', { taskId: detail?.taskId ?? 0 }, { enabled: escalationOpen && detail !== null });
  const parsedIssueTask = taskDetailSchema.safeParse(issueTaskQuery.data);
  const issueTask = parsedIssueTask.success ? parsedIssueTask.data : null;
  const acceptIssue = useCmd('ISSUE_ACCEPT', { invalidate: ['ISSUES', 'ISSUE'] });
  const escalateIssue = useCmd('ISSUE_ESCALATE', { invalidate: ['ISSUES', 'ISSUE'] });
  const resolveIssue = useCmd('ISSUE_RESOLVE', { invalidate: ['ISSUES', 'ISSUE'] });
  const closeIssue = useCmd('ISSUE_CONFIRM_CLOSE', { invalidate: ['ISSUES', 'ISSUE'] });
  const rejectResolution = useCmd('ISSUE_REJECT_RESOLUTION', { invalidate: ['ISSUES', 'ISSUE'] });
  const markExternal = useCmd('ISSUE_MARK_EXTERNAL', { invalidate: ['ISSUES', 'ISSUE'] });

  useEffect(() => {
    if (selectedId === linkedIssueId && linkedIssueId !== null) return;
    if (selectedId !== null && !issues.some((item) => item.id === selectedId)) setSelectedId(null);
  }, [issues, selectedId]);

  useEffect(() => {
    if (!detail) return;
    setEscalationLevel(ISSUE_LEVELS.find((value) => value !== detail.level) ?? 'COORDINATION');
    setEscalationReason('');
    setActionError(null);
  }, [detail?.id, detail?.level]);

  useEffect(() => {
    if (!detail || issueTask?.assignment !== null || escalationLevel !== 'CREW') return;
    const nextLevel = ISSUE_LEVELS.find((value) => value !== 'CREW' && value !== detail.level);
    if (nextLevel) setEscalationLevel(nextLevel);
  }, [issueTask?.assignment, detail?.id, detail?.level, escalationLevel]);

  async function acceptSelectedIssue() {
    if (!detail || !detail.allowedActions.includes('ACCEPT') || acceptIssue.isPending) return;
    setActionError(null);
    try {
      await acceptIssue.mutateAsync({ issueId: detail.id });
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : 'Không thể nhận xử lý vướng mắc.');
    }
  }

  async function submitEscalation() {
    if (!detail || !detail.allowedActions.includes('ESCALATE') || !escalationReason.trim() || escalateIssue.isPending) return;
    setActionError(null);
    try {
      await escalateIssue.mutateAsync({ issueId: detail.id, level: escalationLevel, reason: escalationReason.trim() });
      setEscalationOpen(false);
      setEscalationReason('');
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : 'Không thể chuyển cấp vướng mắc.');
    }
  }

  async function submitResolution() {
    if (!detail || !detail.allowedActions.includes('RESOLVE') || !resolution.trim() || resolveIssue.isPending) return;
    setActionError(null);
    try {
      await resolveIssue.mutateAsync({ issueId: detail.id, resolution: resolution.trim() });
      setResolutionOpen(false);
      setResolution('');
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : 'Không thể ghi cách giải quyết.');
    }
  }

  async function confirmClose() {
    if (!detail || !detail.allowedActions.includes('CLOSE') || closeIssue.isPending) return;
    setActionError(null);
    try {
      await closeIssue.mutateAsync({ issueId: detail.id });
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : 'Không thể xác nhận đóng vướng mắc.');
    }
  }

  async function submitRejectResolution() {
    if (!detail || !detail.allowedActions.includes('REJECT') || !rejectReason.trim() || rejectResolution.isPending) return;
    setActionError(null);
    try {
      await rejectResolution.mutateAsync({ issueId: detail.id, reason: rejectReason.trim() });
      setRejectOpen(false);
      setRejectReason('');
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : 'Không thể gửi yêu cầu xem lại cách giải quyết.');
    }
  }

  async function changeExternalCause() {
    if (!detail || !detail.allowedActions.includes('MARK_EXTERNAL') || markExternal.isPending) return;
    try {
      await markExternal.mutateAsync({ issueId: detail.id, external: detail.externalCause !== true });
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : 'Không thể cập nhật nguyên nhân vướng mắc.');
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

  if (!SCREEN || !validProjectId) return <Text style={styles.state}>Không tìm thấy dự án.</Text>;
  if (me?.channel !== 'MOBILE' || !allowedRole) return <Text style={styles.state}>Màn hình này dành cho thành viên có quyền trong dự án trên Mobile.</Text>;
  if (!selected && linkedIssueId !== null && selectedId === linkedIssueId) return (
    <View style={styles.page}>
      <View style={styles.header}>
        <Pressable accessibilityRole="button" accessibilityLabel="Quay lại danh sách vướng mắc" onPress={() => setSelectedId(null)} style={styles.back}><Text style={styles.backText}>‹</Text></Pressable>
        <View style={styles.headerCopy}>
          <Text style={styles.title}>Vướng mắc</Text>
          <Text numberOfLines={1} style={styles.subtitle}>{project?.name ?? 'Dự án'}</Text>
        </View>
      </View>
      <View style={styles.linkedIssueState}>
        {detailQuery.isLoading ? <ActivityIndicator color={color.primary} /> : null}
        <Text style={styles.emptyTitle}>{detailQuery.isLoading ? 'Đang tải vướng mắc…' : 'Không còn quyền xem'}</Text>
        <Text style={styles.muted}>{detailQuery.isLoading ? 'Thông tin chi tiết sẽ hiển thị tại đây.' : 'Bạn không còn quyền xem vướng mắc này.'}</Text>
      </View>
    </View>
  );

  return (
    <View style={styles.page}>
      {!selected ? <>
        <View style={styles.header}>
          <Pressable accessibilityRole="button" accessibilityLabel="Quay lại" onPress={() => router.back()} style={styles.back}><Text style={styles.backText}>‹</Text></Pressable>
          <View style={styles.headerCopy}>
            <Text style={styles.title}>{SCREEN.name}</Text>
            <Text numberOfLines={1} style={styles.subtitle}>{project?.name ?? 'Dự án'}</Text>
          </View>
        </View>
        <IssueListFilters view={view} counts={issueViewCounts} mineCounts={issueMineCounts} mine={tab} onViewChange={setView} onMineChange={setTab} />
        <ScrollView style={styles.scroll} contentContainerStyle={styles.listContent}>
          {query.error ? <Text accessibilityRole="alert" style={styles.error}>{query.error instanceof Error ? query.error.message : 'Không tải được danh sách vướng mắc.'}</Text> : null}
          {query.isLoading ? <ActivityIndicator color={color.primary} /> : null}
          {!query.isLoading && !query.error && issues.length === 0 ? <View style={styles.emptyCard}>
            <Text style={styles.emptyTitle}>Chưa có vướng mắc</Text>
            <Text style={styles.muted}>{tab === 'REPORTED' ? 'Vướng mắc do bạn ghi sẽ hiển thị tại đây.' : tab === 'HANDLING' ? 'Vướng mắc được giao cho bạn xử lý sẽ hiển thị tại đây.' : 'Vướng mắc trong phạm vi dự án sẽ hiển thị tại đây.'}</Text>
          </View> : null}
          {issues.map((issue) => <IssueCard key={issue.id} issue={issue} onPress={() => setSelectedId(issue.id)} onOpenTask={() => router.push(`/m/tasks/${issue.taskId}` as never)} />)}
          {total > issues.length ? <Text style={styles.muted}>Đang hiển thị {issues.length} trong {total} vướng mắc.</Text> : null}
        </ScrollView>
      </> : <>
        <View style={styles.header}>
          <Pressable accessibilityRole="button" accessibilityLabel="Quay lại danh sách vướng mắc" onPress={() => setSelectedId(null)} style={styles.back}><Text style={styles.backText}>‹</Text></Pressable>
          <View style={styles.headerCopy}>
            <Text style={styles.title}>Vướng mắc · {selected.taskCode}</Text>
            <Text numberOfLines={1} style={styles.subtitle}>{project?.name ?? 'Dự án'}</Text>
          </View>
        </View>
        <ScrollView style={styles.scroll} contentContainerStyle={styles.detailContent}>
          {detailQuery.isLoading ? <ActivityIndicator color={color.primary} /> : null}
          {detailQuery.error ? <Text accessibilityRole="alert" style={styles.error}>{detailQuery.error instanceof Error ? detailQuery.error.message : 'Không tải được chi tiết vướng mắc.'}</Text> : null}
          {detail ? <>
            <View style={styles.infoCard}>
                <View style={styles.badges}>
                  <StatusChip label={ISSUE_STATUS_LABEL[detail.status]} colorName={issueStatusColor(detail.status)} />
                  {detail.isBlocking ? <StatusChip label="Có chặn" colorName="orange" /> : null}
                </View>
                <Text style={styles.issueContent}>{detail.content}</Text>
              <Info label="Công việc" value={detail.taskCode} />
                <Info label="Loại · Cấp" value={`${ISSUE_CATEGORY_LABEL[detail.category]} · ${ISSUE_LEVEL_LABEL[detail.level]}`} />
                <Info label="Người ghi nhận" value={detail.reporterName} />
              <Info label="Người xử lý" value={detail.handlerName} />
            </View>
              {detail.resolution ? <View style={styles.infoCard}>
                <Text style={styles.historyTitle}>Cách giải quyết</Text>
                <Text style={styles.infoValue}>{detail.resolution}</Text>
              </View> : null}
              <View style={styles.infoCard}>
                <Info label="Số lần chuyển cấp" value={String(detail.escalationCount)} />
              </View>
              <IssueHistoryPanels issue={detail} history={detail.history} />
              {detail.allowedActions.includes('MARK_EXTERNAL') ? <View style={styles.causeCard}>
                <Text style={styles.historyTitle}>Nguyên nhân</Text>
                <Button
                  kind={detail.externalCause === true ? undefined : 'secondary'}
                  label="Nguyên nhân ngoài Tổ"
                  disabled={markExternal.isPending}
                  onPress={() => void changeExternalCause()}
                />
                  <Text style={styles.detailHint}>Khi vướng mắc đóng, lần Không đạt này không tính cho Tổ trong báo cáo chất lượng.</Text>
              </View> : detail.externalCause !== null ? <View style={styles.infoCard}>
                <Text style={styles.historyTitle}>Nguyên nhân</Text>
                <Text style={styles.infoValue}>{detail.externalCause ? 'Nguyên nhân ngoài Tổ' : 'Trong phạm vi Tổ'}</Text>
              </View> : null}
          </> : null}
          {actionError ? <Text accessibilityRole="alert" style={styles.error}>{actionError}</Text> : null}
        </ScrollView>
        {detail ? <View style={styles.stickyActions}>
          {detail.allowedActions.includes('ESCALATE') ? <Button kind="secondary" label="Chuyển cấp" style={styles.actionButton} onPress={() => setEscalationOpen(true)} /> : null}
          {detail.allowedActions.includes('ACCEPT') ? <Button label={acceptIssue.isPending ? 'Đang nhận…' : 'Nhận xử lý'} disabled={acceptIssue.isPending} style={styles.actionButton} onPress={() => void acceptSelectedIssue()} /> : null}
          {detail.allowedActions.includes('RESOLVE') ? <Button label="Ghi cách giải quyết" style={styles.actionButton} onPress={openResolution} /> : null}
          {detail.allowedActions.includes('REJECT') ? <Button kind="secondary" label="Chưa đồng ý" style={styles.actionButton} onPress={openRejectResolution} /> : null}
            {detail.allowedActions.includes('CLOSE') ? <Button label={closeIssue.isPending ? 'Đang xác nhận…' : 'Xác nhận đóng'} disabled={closeIssue.isPending} style={styles.actionButton} onPress={() => void confirmClose()} /> : null}
          {!detail.allowedActions.some((action) => ['ESCALATE', 'ACCEPT', 'RESOLVE', 'CLOSE', 'REJECT'].includes(action)) ? <Text style={styles.readOnlyHint}>Bạn có thể xem chi tiết vướng mắc.</Text> : null}
        </View> : null}
        <Modal transparent visible={escalationOpen} animationType="fade" onRequestClose={() => setEscalationOpen(false)}>
          <View style={styles.overlay}>
            <ScrollView contentContainerStyle={styles.dialogScroll} keyboardShouldPersistTaps="handled">
              <View style={styles.dialog}>
                <Text style={styles.dialogTitle}>Chuyển cấp</Text>
                <SelectField label="Cấp mới" required value={escalationLevel} options={ISSUE_LEVELS.filter((value) => value !== detail?.level).map((value) => ({
                  value,
                  label: ISSUE_LEVEL_LABEL[value],
                  ...(value === 'CREW' ? { disabled: issueTaskQuery.isLoading || !issueTask?.assignment } : {}),
                }))} onChange={(value) => setEscalationLevel(value as IssueLevel)} />
                {issueTaskQuery.error ? <Text style={styles.error}>{issueTaskQuery.error instanceof Error ? issueTaskQuery.error.message : 'Không tải được phân công Công việc.'}</Text> : null}
                {escalationLevel === 'CREW' && !issueTaskQuery.isLoading && issueTask?.assignment === null ? <Text style={styles.muted}>Công việc chưa được phân Tổ nên chưa thể chuyển cấp Tổ.</Text> : null}
                <View style={styles.fieldGroup}>
                  <Text style={styles.label}>Lý do *</Text>
                  <TextInput value={escalationReason} onChangeText={setEscalationReason} multiline maxLength={1000} placeholder="Nêu lý do chuyển cấp" textAlignVertical="top" style={styles.textArea} />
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
        <Modal transparent visible={resolutionOpen} animationType="slide" onRequestClose={() => setResolutionOpen(false)}>
          <View style={styles.sheetOverlay}>
            <ScrollView contentContainerStyle={styles.sheetScroll} keyboardShouldPersistTaps="handled">
              <View style={styles.sheet}>
                  <Text style={styles.dialogTitle}>Ghi cách giải quyết</Text>
                  <Text style={styles.muted}>Vướng mắc chuyển sang {ISSUE_STATUS_LABEL.RESOLVED}. {detail?.reporterName ?? 'Người ghi nhận'} nhận thông báo.</Text>
                <View style={styles.fieldGroup}>
                  <Text style={styles.label}>Cách giải quyết *</Text>
                  <TextInput
                    accessibilityLabel="Cách giải quyết"
                    value={resolution}
                    onChangeText={setResolution}
                    multiline
                    maxLength={4000}
                      placeholder="Nhập cách giải quyết"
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
        <Modal transparent visible={rejectOpen} animationType="fade" onRequestClose={() => setRejectOpen(false)}>
          <View style={styles.overlay}>
            <ScrollView contentContainerStyle={styles.dialogScroll} keyboardShouldPersistTaps="handled">
              <View style={styles.dialog}>
                  <Text style={styles.dialogTitle}>Chưa đồng ý cách giải quyết?</Text>
                  <Text style={styles.muted}>Vướng mắc chuyển về {ISSUE_STATUS_LABEL.IN_PROGRESS} để {detail?.handlerName ?? 'người xử lý'} giải quyết tiếp.</Text>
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
      </>}
    </View>
  );
}

function IssueCard({ issue, onPress, onOpenTask }: { issue: IssueDto; onPress(): void; onOpenTask(): void }) {
  return <Pressable accessibilityRole="button" onPress={onPress} style={[styles.card, issue.status === ISSUE_STATUSES.at(-1) && styles.processedRow]}>
    <View style={styles.rowBetween}>
      <Text style={styles.code}>{issue.taskCode}</Text>
      <Text style={styles.status}>{ISSUE_STATUS_LABEL[issue.status]}</Text>
    </View>
    <Text style={styles.contentText} numberOfLines={4}>{issue.content}</Text>
    <View style={styles.metaRow}>
      <Text style={styles.muted}>{ISSUE_CATEGORY_LABEL[issue.category]} · {ISSUE_LEVEL_LABEL[issue.level]}</Text>
      <Text style={[styles.blocking, !issue.isBlocking && styles.muted]}>{issue.isBlocking ? 'Chặn Công việc' : 'Không chặn'}</Text>
    </View>
    <Text style={styles.muted}>Người ghi: {issue.reporterName} · Người xử lý: {issue.handlerName}</Text>
    <Text style={styles.muted}>{fmtDateTime(issue.recordedAt)}</Text>
    {issue.externalCause !== null ? <Text style={styles.external}>{issue.externalCause ? 'Nguyên nhân ngoài Tổ' : 'Trong phạm vi Tổ'}</Text> : null}
    <Pressable accessibilityRole="link" onPress={onOpenTask} style={styles.taskLink}><Text style={styles.link}>Mở Công việc ›</Text></Pressable>
  </Pressable>;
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
    <View style={styles.infoCard}>
      <Text style={styles.historyTitle}>Thời gian ở từng trạng thái</Text>
      {durations.map((item) => <View key={item.id || `current-${item.status}`} style={styles.historyRow}>
        <Text style={styles.infoValue}>{ISSUE_STATUS_LABEL[item.status]} · {formatElapsed(item.elapsed)}</Text>
        <Text style={styles.muted}>Từ {fmtDateTime(new Date(item.since).toISOString())}</Text>
      </View>)}
    </View>
    <View style={styles.infoCard}>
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

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: color.bgMuted },
  header: { minHeight: 58, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 8, borderBottomWidth: 1, borderColor: color.border, backgroundColor: color.bg },
  back: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  backText: { color: color.primary, fontFamily: font.family, fontSize: 28, lineHeight: 34 },
  headerCopy: { flex: 1, minWidth: 0, gap: 1 },
  title: { color: color.text, fontFamily: font.family, fontSize: 17, lineHeight: 24, fontWeight: '700' },
  subtitle: { color: color.textMuted, fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  scroll: { flex: 1 },
  listContent: { gap: 12, padding: 12, paddingBottom: 20 },
  detailContent: { gap: 12, padding: 16, paddingBottom: 24 },
    linkedIssueState: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8, padding: 24, backgroundColor: color.bg },
  card: { gap: 8, padding: 14, borderWidth: 1, borderColor: color.border, borderRadius: 12, backgroundColor: color.bg },
  processedRow: { opacity: 0.55 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  code: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '700' },
  status: { color: '#1E40AF', fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '700' },
  contentText: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 22, fontWeight: '600' },
  metaRow: { flexDirection: 'row', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 },
  muted: { color: color.textMuted, fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  blocking: { color: '#991B1B', fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '700' },
  external: { alignSelf: 'flex-start', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10, overflow: 'hidden', color: '#166534', backgroundColor: '#DCFCE7', fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '600' },
  taskLink: { alignSelf: 'flex-start', minHeight: 48, justifyContent: 'center' },
  link: { color: color.primary, fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '600' },
  emptyCard: { alignItems: 'center', gap: 8, padding: 24, borderRadius: 12, backgroundColor: color.bg },
  emptyTitle: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '700' },
  badges: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  issueContent: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '600' },
  infoCard: { gap: 12, padding: 16, borderRadius: 12, backgroundColor: color.bg },
  causeCard: { gap: 10, padding: 16, borderRadius: 12, backgroundColor: color.bg },
  info: { gap: 3 },
  infoLabel: { color: color.textMuted, fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '500' },
  infoValue: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  historyTitle: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '600' },
  historyRow: { gap: 3, paddingVertical: 8, borderTopWidth: 1, borderColor: color.border },
  detailHint: { color: color.textMuted, fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  stickyActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, padding: 12, borderTopWidth: 1, borderColor: color.border, backgroundColor: color.bg },
  actionButton: { flexGrow: 1, flexBasis: '45%' },
  readOnlyHint: { flex: 1, alignSelf: 'center', color: color.textMuted, fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  error: { color: '#991B1B', fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  state: { padding: 16, color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  overlay: { flex: 1, justifyContent: 'center', padding: 16, backgroundColor: color.overlay },
  dialogScroll: { flexGrow: 1, justifyContent: 'center', paddingVertical: 16 },
  dialog: { width: '100%', maxWidth: 520, alignSelf: 'center', gap: 16, padding: 24, borderRadius: 12, backgroundColor: color.bg },
  sheetOverlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: color.overlay },
  sheetScroll: { flexGrow: 1, justifyContent: 'flex-end' },
  sheet: { width: '100%', maxHeight: '90%', gap: 16, padding: 20, paddingBottom: 28, borderTopLeftRadius: 18, borderTopRightRadius: 18, backgroundColor: color.bg },
    dialogTitle: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '700' },
  fieldGroup: { gap: 6 },
  label: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '600' },
    textArea: { minHeight: 72, borderWidth: 1, borderColor: color.border, borderRadius: 8, padding: 12, color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24, outlineWidth: 0 },
  dialogActions: { flexDirection: 'row', justifyContent: 'flex-end', flexWrap: 'wrap', gap: 8 },
});
