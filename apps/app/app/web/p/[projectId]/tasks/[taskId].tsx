// MH-W16 Chi tiết Công việc
import { useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import {
  CHECKLIST_GROUP_LABEL,
  CHECKLIST_RESULT_LABEL,
  CONCLUSION_LABEL,
  EXCEPTION_STATUSES,
  EXCEPTION_STATUS_LABEL,
  ISSUE_CATEGORY_LABEL,
  ISSUE_LEVEL_LABEL,
  ISSUE_STATUS_LABEL,
  POINT_TIMING_LABEL,
  PROGRESS_STEP_LABEL,
  REVIEW_PROPOSAL_LABEL,
  REVIEW_REASON_LABEL,
  SCREENS,
  TASK_STATUS_LABEL,
  issueSchema,
  taskDetailSchema,
  type IssueDto,
  type TaskStatus,
} from '@vinacon/shared';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { z } from 'zod';
import { useCmd, useQ } from '../../../../../src/api/hooks';
import { useSession } from '../../../../../src/session';
import { fmtDate, fmtDateTime, fmtNumber, fmtQty } from '../../../../../src/format';
import { Button } from '../../../../../src/ui/Button';
import { TaskStatusChip } from '../../../../../src/ui/TaskStatusChip';
import { SelectField, type SelectOption } from '../../../../../src/ui/SelectField';
import { color, font } from '../../../../../src/ui/theme';

export const SCREEN = SCREENS.find((screen) => screen.code === 'MH-W16')!;

const crewOptionsSchema = z.array(z.object({ crewId: z.number(), code: z.string(), name: z.string() }));
const issuePageSchema = z.object({ items: z.array(issueSchema), total: z.number() });

export default function WebTaskDetailScreen() {
  const { projectId: rawProjectId, taskId: rawTaskId } = useLocalSearchParams<{ projectId: string; taskId: string }>();
  const projectId = Number(rawProjectId);
  const taskId = Number(rawTaskId);
  const { width } = useWindowDimensions();
  const narrow = width < 900;
  const { me } = useSession();
  const project = me?.projects.find((item) => item.id === projectId);
  const canCoordinate = Boolean(project?.roles.includes('COORDINATOR')) && me?.channel === 'WEB';
  const [revokeOpen, setRevokeOpen] = useState(false);
  const [reassignImmediately, setReassignImmediately] = useState(false);
  const [reason, setReason] = useState('');
  const [newCrewId, setNewCrewId] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [exceptionDecision, setExceptionDecision] = useState<{ id: number; approve: boolean } | null>(null);
  const [exceptionNote, setExceptionNote] = useState('');
  const [logDialogOpen, setLogDialogOpen] = useState(false);
  const [correctsLogId, setCorrectsLogId] = useState<number | null>(null);
  const [logContent, setLogContent] = useState('');
  const [logWorkerCount, setLogWorkerCount] = useState('');
  const [logMessage, setLogMessage] = useState<string | null>(null);
  const taskQuery = useQ('TASK', { taskId }, { enabled: taskId > 0 });
  const parsedTask = taskDetailSchema.safeParse(taskQuery.data);
  const task = parsedTask.success ? parsedTask.data : null;
    const issuesQuery = useQ('ISSUES', { projectId, taskId, page: 1, pageSize: 5 }, { enabled: projectId > 0 && taskId > 0 });
    const parsedIssues = issuePageSchema.safeParse(issuesQuery.data);
    const issueRows = parsedIssues.success ? parsedIssues.data.items : [];
    const issueTotal = parsedIssues.success ? parsedIssues.data.total : 0;
  const loadQuery = useQ('CREW_LOAD', {
    projectId,
    from: task?.plannedStartDate ?? '2000-01-01',
    to: task?.dueDate ?? '2000-01-01',
    ...(task ? { workTypeId: task.workTypeId } : {}),
  }, { enabled: revokeOpen && reassignImmediately && task !== null });
  const parsedCrews = crewOptionsSchema.safeParse(loadQuery.data);
  const crewOptions: SelectOption[] = parsedCrews.success
    ? parsedCrews.data.map((crew) => ({ value: String(crew.crewId), label: `${crew.code} ${crew.name}` }))
    : [];
  const revoke = useCmd('TASK_REVOKE', { invalidate: ['TASK', 'TASK_TRACKING', 'CREW_LOAD', 'REVIEW_REQUESTS'] });
  const decideException = useCmd('EXCEPTION_DECIDE', { invalidate: ['TASK', 'EXCEPTIONS', 'TASK_START_BLOCKERS', 'MY_CREW_TASKS'] });
  const createLog = useCmd('DAILY_LOG_CREATE', { invalidate: ['TASK', 'DAILY_LOGS'] });

  async function submitRevoke() {
    if (!task || !reason.trim()) return;
    try {
      await revoke.mutateAsync({ taskId: task.id, reason: reason.trim(), ...(reassignImmediately && newCrewId ? { newCrewId: Number(newCrewId) } : {}) });
      setRevokeOpen(false);
      setMessage(reassignImmediately ? 'Đã thu hồi và giao Công việc cho Tổ mới.' : `Đã thu hồi Công việc về trạng thái ${TASK_STATUS_LABEL.UNASSIGNED}.`);
      setReason('');
      setNewCrewId('');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Không thể thu hồi Công việc.');
    }
  }

  async function submitExceptionDecision() {
    if (!exceptionDecision) return;
    try {
      await decideException.mutateAsync({ exceptionId: exceptionDecision.id, approve: exceptionDecision.approve, ...(exceptionNote.trim() ? { note: exceptionNote.trim() } : {}) });
      setExceptionDecision(null);
      setExceptionNote('');
      setMessage('Đã ghi quyết định ngoại lệ.');
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : 'Không thể ghi quyết định ngoại lệ.');
    }
  }

  function openLogDialog(correctionId: number | null = null) {
    setCorrectsLogId(correctionId);
    setLogContent('');
    setLogWorkerCount('');
    setLogMessage(null);
    setLogDialogOpen(true);
  }

  async function submitLog() {
    if (!task || !logContent.trim()) return;
    const normalizedWorkers = logWorkerCount.trim();
    const workerCount = normalizedWorkers ? Number(normalizedWorkers) : undefined;
    if (workerCount !== undefined && (!Number.isSafeInteger(workerCount) || workerCount <= 0)) {
      setLogMessage('Số người phải là số nguyên lớn hơn 0.');
      return;
    }
    try {
      await createLog.mutateAsync({
        taskId: task.id,
        content: logContent.trim(),
        ...(workerCount === undefined ? {} : { workerCount }),
        ...(correctsLogId === null ? {} : { correctsLogId }),
      });
      setLogDialogOpen(false);
      setLogMessage(null);
      setMessage(correctsLogId === null ? 'Đã ghi nhật ký.' : 'Đã ghi dòng đính chính.');
    } catch (error) {
      setLogMessage(error instanceof Error ? error.message : 'Không thể ghi nhật ký.');
    }
  }

  if (!Number.isSafeInteger(taskId) || taskId <= 0) return <Text style={styles.state}>Không tìm thấy Công việc.</Text>;
  if (taskQuery.isLoading) return <ActivityIndicator style={styles.loading} color={color.primary} />;
  if (taskQuery.error || !task) return <Text accessibilityRole="alert" style={styles.error}>{taskQuery.error instanceof Error ? taskQuery.error.message : 'Không tải được chi tiết Công việc.'}</Text>;

  const revokeAction = task.allowedActions.find((action) => action.action === 'REVOKE');
  const reviewAction = task.allowedActions.find((action) => action.action === 'REVIEW_DECIDE');
    const createIssueAction = task.allowedActions.find((action) => action.action === 'CREATE_ISSUE');
    const writeLogAction = task.allowedActions.find((action) => action.action === 'WRITE_LOG');
    const originalLog = correctsLogId === null ? null : task.dailyLogs.find((log) => log.id === correctsLogId) ?? null;
    const exceptionAction = task.allowedActions.find((action) => action.action === 'EXCEPTION_DECIDE');
    const exceptionDecisionLabels = exceptionAction?.label.split(', ') ?? [];

  return (
    <ScrollView contentContainerStyle={styles.page}>
      <View style={[styles.header, narrow && styles.headerNarrow]}>
        <View style={styles.titleBlock}>
          <Pressable accessibilityRole="button" onPress={() => router.push(`/web/p/${projectId}/tasks` as never)} style={styles.backLink}><Text style={styles.backText}>‹ Theo dõi Công việc</Text></Pressable>
          <Text style={styles.title}>{SCREEN.name}</Text>
        </View>
        <View style={styles.headerActions}>
              {createIssueAction ? <Button kind="secondary" label={createIssueAction.label} disabled={!createIssueAction.enabled} onPress={() => router.push(`/web/p/${projectId}/issues?taskId=${task.id}&create=1` as never)} /> : null}
            {writeLogAction ? <Button kind="secondary" label={writeLogAction.label} disabled={!writeLogAction.enabled} onPress={() => openLogDialog()} /> : null}
          {reviewAction ? <Button kind="secondary" label={reviewAction.label} disabled={!reviewAction.enabled} onPress={() => router.push(`/web/p/${projectId}/review-requests?taskId=${task.id}` as never)} /> : null}
            {revokeAction ? <Button label={revokeAction.label} disabled={!revokeAction.enabled} onPress={() => { setReason(''); setNewCrewId(''); setReassignImmediately(false); setRevokeOpen(true); }} /> : null}
        </View>
      </View>

      {message ? <Text accessibilityLiveRegion="polite" style={styles.message}>{message}</Text> : null}
      {revokeAction?.disabledReason ? <Text style={styles.notice}>{revokeAction.disabledReason}</Text> : null}

      <View style={[styles.columns, narrow && styles.columnsNarrow]}>
        <View style={[styles.mainColumn, narrow && styles.columnNarrow]}>
          <View style={styles.card}>
            <View style={styles.rowBetween}>
              <Text style={styles.code}>{task.code}</Text>
              <TaskStatusChip status={task.status} />
            </View>
            <Text style={styles.taskName}>{task.name}</Text>
            <Text style={styles.meta}>{task.areaCode} · {task.areaName}</Text>
            <Text style={styles.meta}>{task.workTypeCode} · {task.workTypeName} · Danh mục v{task.catalogVersionNo}</Text>
            <View style={styles.summaryGrid}>
              <Info label="Ngày bắt đầu" value={fmtDate(task.plannedStartDate)} />
              <Info label="Hạn" value={fmtDate(task.effectiveDueDate)} />
              <Info label="Khối lượng" value={task.plannedQuantity === null ? 'Chưa khai báo' : fmtQty(task.cumulativeQuantity, task.plannedQuantity, task.unit ?? '')} />
            </View>
            <Info label="Nội dung" value={task.description || '—'} />
            <Info label="Yêu cầu kỹ thuật" value={task.technicalRequirements || '—'} />
            <Info label="Bản vẽ, tài liệu tham chiếu" value={task.referenceDocuments || '—'} />
          </View>

          <View style={styles.card}>
            <Text style={styles.sectionTitle}>Rà điều kiện bắt đầu</Text>
            {task.checklist.length === 0 ? <Text style={styles.meta}>Danh mục chưa có mục checklist.</Text> : task.checklist.map((item) => (
              <View key={item.itemId} style={styles.listRow}>
                <View style={styles.rowCopy}>
                  <Text style={styles.meta}>{CHECKLIST_GROUP_LABEL[item.group]}{item.isMandatory ? ' · Bắt buộc' : ''}</Text>
                  <Text style={styles.itemTitle}>{item.content}</Text>
                </View>
                <Text style={[styles.result, item.waived ? styles.waived : item.result === 'PASS' ? styles.pass : styles.notPass]}>{CHECKLIST_RESULT_LABEL[item.waived ? 'WAIVED' : item.result ?? 'NOT_PASS']}</Text>
              </View>
            ))}
          </View>

          <View style={styles.card}>
            <Text style={styles.sectionTitle}>Mốc kiểm và tiêu chí</Text>
            {task.points.length === 0 ? <Text style={styles.meta}>Danh mục chưa có mốc kiểm.</Text> : task.points.map((point) => (
              <View key={point.id} style={styles.pointCard}>
                <View style={styles.rowBetween}>
                  <Text style={styles.itemTitle}>{point.name}</Text>
                  {point.latestConclusion ? <Text style={[styles.result, point.latestConclusion === 'PASS' ? styles.pass : styles.notPass]}>{CONCLUSION_LABEL[point.latestConclusion]}</Text> : null}
                </View>
                <Text style={styles.meta}>{POINT_TIMING_LABEL[point.timing]}</Text>
                {point.waitingRequest ? <Text style={styles.meta}>Yêu cầu kiểm: {fmtDateTime(point.waitingRequest.queuedAt)}</Text> : null}
                {point.criteria.map((criterion) => <Text key={criterion.id} style={styles.meta}>• {criterion.content}{criterion.methodTolerance ? ` · ${criterion.methodTolerance}` : ''}</Text>)}
              </View>
            ))}
          </View>
        </View>

        <View style={[styles.sideColumn, narrow && styles.columnNarrow]}>
          <View style={styles.card}>
            <Text style={styles.sectionTitle}>Phân công Tổ</Text>
            {task.assignment ? <>
              <Info label="Tổ" value={`${task.assignment.crewName} · ${task.assignment.leaderName ?? 'Chưa có Tổ trưởng'}`} />
              <Info label="Người giao" value={task.assignment.assignedByName} />
              <Info label="Thời điểm giao" value={fmtDateTime(task.assignment.assignedAt)} />
              <Info label="Tiếp nhận" value={task.assignment.acceptedAt ? `${task.assignment.acceptedByName ?? ''} · ${fmtDateTime(task.assignment.acceptedAt)}` : 'Chưa tiếp nhận'} />
            </> : <Text style={styles.meta}>Chưa có phân công Tổ.</Text>}
          </View>

            <View style={styles.card}>
              <Text style={styles.sectionTitle}>Tiến độ và nhật ký</Text>
              <Text style={styles.tableTitle}>Tiến độ</Text>
              <View style={styles.table}>
                <View style={styles.tableHeader}>
                  <Text numberOfLines={1} style={[styles.tableHeading, styles.progressTime]}>Thời điểm</Text>
                  <Text numberOfLines={1} style={[styles.tableHeading, styles.progressStep]}>Bước</Text>
                  <Text numberOfLines={1} style={[styles.tableHeading, styles.progressQuantity]}>Khối lượng</Text>
                  <Text numberOfLines={1} style={[styles.tableHeading, styles.progressRecorder]}>Người ghi</Text>
                </View>
                {task.progressUpdates.length === 0 ? <Text style={styles.emptyTable}>Chưa có lần cập nhật tiến độ.</Text> : task.progressUpdates.map((update) => (
                  <View key={update.id} style={styles.tableRow}>
                    <Text numberOfLines={1} style={[styles.tableCell, styles.progressTime]}>{fmtDateTime(update.recordedAt)}</Text>
                    <View style={[styles.tableCellBlock, styles.progressStep]}>
                      <Text numberOfLines={1} style={styles.tableCell}>{PROGRESS_STEP_LABEL[update.step]}</Text>
                      {!update.applied ? <Text numberOfLines={1} style={styles.notApplied}>Không áp dụng</Text> : null}
                    </View>
                    <Text numberOfLines={1} style={[styles.tableCell, styles.progressQuantity]}>
                      {task.plannedQuantity !== null && task.unit
                        ? fmtQty(update.cumulativeQuantity, task.plannedQuantity, task.unit)
                        : update.quantityToday !== null ? `${fmtNumber(update.quantityToday)} ${task.unit ?? ''}` : '—'}
                    </Text>
                    <Text numberOfLines={1} style={[styles.tableCell, styles.progressRecorder]}>{update.recordedByName}</Text>
                  </View>
                ))}
              </View>
              <Text style={styles.tableTitle}>Nhật ký</Text>
              <View style={styles.table}>
                <View style={styles.tableHeader}>
                  <Text numberOfLines={1} style={[styles.tableHeading, styles.logDate]}>Ngày</Text>
                  <Text numberOfLines={1} style={[styles.tableHeading, styles.logContent]}>Nội dung</Text>
                  <Text numberOfLines={1} style={[styles.tableHeading, styles.logWorkers]}>Số người</Text>
                  <Text numberOfLines={1} style={[styles.tableHeading, styles.logRecorder]}>Người ghi</Text>
                </View>
                {task.dailyLogs.length === 0 ? <Text style={styles.emptyTable}>Chưa có nhật ký.</Text> : task.dailyLogs.map((log) => (
                  <View key={log.id} style={styles.tableRow}>
                    <Text numberOfLines={1} style={[styles.tableCell, styles.logDate]}>{fmtDate(log.logDate)}</Text>
                    <View style={[styles.tableCellBlock, styles.logContent]}>
                      <Text numberOfLines={1} style={styles.tableCell}>{log.content}</Text>
                      {!log.applied ? <Text numberOfLines={1} style={styles.notApplied}>Không áp dụng</Text> : null}
                        {log.correctsLogId !== null ? <Text numberOfLines={1} style={styles.notApplied}>Đính chính nhật ký #{log.correctsLogId}</Text> : null}
                        {log.applied && writeLogAction?.enabled ? <Pressable accessibilityRole="button" onPress={() => openLogDialog(log.id)} style={styles.logCorrectionButton}>
                          <Text style={styles.logCorrectionText}>Ghi đính chính</Text>
                        </Pressable> : null}
                    </View>
                    <Text numberOfLines={1} style={[styles.tableCell, styles.logWorkers]}>{log.workerCount ?? '—'}</Text>
                    <Text numberOfLines={1} style={[styles.tableCell, styles.logRecorder]}>{log.recordedByName}</Text>
                  </View>
                ))}
              </View>
            </View>

          <View style={styles.card}>
              <View style={styles.rowBetween}>
                <Text style={styles.sectionTitle}>Vướng mắc</Text>
                <Text style={styles.pendingPill}>{issueTotal}</Text>
              </View>
              {issuesQuery.error ? <Text style={styles.error}>{issuesQuery.error instanceof Error ? issuesQuery.error.message : 'Không tải được vướng mắc.'}</Text> : null}
              {issuesQuery.isLoading ? <Text style={styles.meta}>Đang tải vướng mắc…</Text> : null}
              {!issuesQuery.isLoading && issueRows.length === 0 ? <Text style={styles.meta}>Chưa có vướng mắc được ghi cho Công việc này.</Text> : issueRows.map((issue: IssueDto) => <View key={issue.id} style={styles.issueSummary}>
                <View style={styles.rowBetween}>
                  <Text style={styles.pendingPill}>{ISSUE_STATUS_LABEL[issue.status]}</Text>
                  {issue.isBlocking ? <Text style={styles.issueBlocking}>Chặn Công việc</Text> : null}
                </View>
                <Text style={styles.itemTitle}>{ISSUE_CATEGORY_LABEL[issue.category]} · {ISSUE_LEVEL_LABEL[issue.level]}</Text>
                <Text style={styles.meta}>{issue.content}</Text>
                <Text style={styles.meta}>Người ghi: {issue.reporterName} · {fmtDateTime(issue.recordedAt)}</Text>
              </View>)}
              <View style={styles.dialogActions}>
                <Button kind="secondary" label="Mở danh sách vướng mắc" onPress={() => router.push(`/web/p/${projectId}/issues?taskId=${task.id}` as never)} />
                {createIssueAction ? <Button label="Ghi vướng mắc" disabled={!createIssueAction.enabled} onPress={() => router.push(`/web/p/${projectId}/issues?taskId=${task.id}&create=1` as never)} /> : null}
              </View>
            </View>

            <View style={styles.card}>
            <View style={styles.rowBetween}>
              <Text style={styles.sectionTitle}>Yêu cầu xem xét</Text>
              {task.pendingReview ? <Text style={styles.pendingPill}>Chờ xét</Text> : null}
            </View>
            {task.pendingReview ? <>
              <Info label="Lý do" value={REVIEW_REASON_LABEL[task.pendingReview.reasonCode]} />
              <Info label="Đề xuất" value={task.pendingReview.proposal ? REVIEW_PROPOSAL_LABEL[task.pendingReview.proposal] : 'Chưa nêu'} />
              <Info label="Ghi chú" value={task.pendingReview.note ?? 'Không có ghi chú'} />
              <Info label="Gửi lúc" value={fmtDateTime(task.pendingReview.requestedAt)} />
              <Button kind="secondary" label="Mở yêu cầu xem xét" onPress={() => router.push(`/web/p/${projectId}/review-requests?taskId=${task.id}` as never)} />
            </> : <Text style={styles.meta}>Không có yêu cầu đang chờ xét.</Text>}
          </View>

            {task.exceptions.length > 0 ? <View style={styles.card}>
              <Text style={styles.sectionTitle}>Xem xét, ngoại lệ</Text>
              {task.exceptions.map((exception) => <View key={exception.id} style={styles.exceptionBlock}>
                <View style={styles.rowBetween}>
                  <Text style={styles.pendingPill}>{EXCEPTION_STATUS_LABEL[exception.status]}</Text>
                  <Text style={styles.meta}>Gửi {fmtDateTime(exception.requestedAt)}</Text>
                </View>
                <Info label="Người gửi" value={exception.requestedByName} />
                <Info label="Lý do" value={exception.reason} />
                <Info label="Rủi ro" value={exception.risk} />
                <Info label="Biện pháp giảm thiểu" value={exception.mitigation} />
                <View style={styles.exceptionList}>
                  <Text style={styles.label}>Điều kiện xin ngoại lệ</Text>
                  {exception.items.map((item, index) => <Text key={`${item.kind}-${item.refId}-${index}`} style={styles.meta}>• {item.description}</Text>)}
                </View>
                <View style={styles.exceptionBlockers}>
                  <Text style={styles.label}>Vẫn chặn, không miễn được</Text>
                  {exception.stillBlocking.length === 0 ? <Text style={styles.meta}>Không còn điều kiện chặn nào khác.</Text> : exception.stillBlocking.map((blocker, index) => <Text key={`${blocker.kind}-${blocker.refId}-${index}`} style={styles.notice}>• {blocker.description}</Text>)}
                </View>
                {exception.status === EXCEPTION_STATUSES[0] && exceptionAction?.enabled ? <View style={styles.dialogActions}>
                  <Button kind="secondary" label={exceptionDecisionLabels[1] ?? 'Không duyệt'} onPress={() => { setExceptionNote(''); setExceptionDecision({ id: exception.id, approve: false }); }} />
                  <Button label={exceptionDecisionLabels[0] ?? 'Duyệt'} onPress={() => { setExceptionNote(''); setExceptionDecision({ id: exception.id, approve: true }); }} />
                </View> : <Info label="Quyết định" value={`${exception.decidedByName ?? '—'} · ${exception.decidedAt ? fmtDateTime(exception.decidedAt) : '—'} · ${exception.decisionNote || 'Không có ý kiến'}`} />}
              </View>)}
            </View> : null}

          <View style={styles.card}>
            <Text style={styles.sectionTitle}>Việc tiền nhiệm</Text>
            {task.predecessors.length === 0 ? <Text style={styles.meta}>Không có việc tiền nhiệm.</Text> : task.predecessors.map((item) => (
              <View key={item.id} style={styles.listRow}>
                <Text style={styles.itemTitle}>{item.code} · {item.name}</Text>
                <Text style={styles.meta}>{TASK_STATUS_LABEL[item.status as TaskStatus]}</Text>
              </View>
            ))}
          </View>
        </View>
      </View>

      <Modal transparent visible={revokeOpen} animationType="fade" onRequestClose={() => setRevokeOpen(false)}>
        <View style={styles.overlay}>
          <View style={styles.dialog}>
            <Text style={styles.dialogTitle}>Thu hồi Công việc {task.code}</Text>
            <View style={styles.fieldGroup}>
              <Text style={styles.label}>Lý do thu hồi *</Text>
              <TextInput value={reason} onChangeText={setReason} multiline placeholder="Nhập lý do" style={styles.textArea} />
            </View>
              <Text style={styles.label}>Sau khi thu hồi</Text>
              <View style={styles.revokeChoices}>
                <Pressable
                  accessibilityRole="radio"
                  accessibilityState={{ checked: !reassignImmediately }}
                  onPress={() => { setReassignImmediately(false); setNewCrewId(''); }}
                  style={[styles.revokeChoice, !reassignImmediately && styles.revokeChoiceSelected]}
                >
                  <Text style={[styles.revokeChoiceText, !reassignImmediately && styles.revokeChoiceTextSelected]}>Để Chưa phân tổ</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="radio"
                  accessibilityState={{ checked: reassignImmediately }}
                  onPress={() => setReassignImmediately(true)}
                  style={[styles.revokeChoice, reassignImmediately && styles.revokeChoiceSelected]}
                >
                  <Text style={[styles.revokeChoiceText, reassignImmediately && styles.revokeChoiceTextSelected]}>Giao ngay cho Tổ khác</Text>
                </Pressable>
              </View>
              <SelectField label="Tổ mới" value={newCrewId} options={crewOptions} onChange={setNewCrewId} placeholder="Chọn khi giao ngay" disabled={!reassignImmediately} style={styles.crewSelect} />
              {reassignImmediately && loadQuery.error ? <Text style={styles.error}>{loadQuery.error instanceof Error ? loadQuery.error.message : 'Không tải được danh sách Tổ.'}</Text> : null}
              <Text style={styles.dialogDescription}>{`Sau khi thu hồi, yêu cầu xem xét, ngoại lệ đang chờ và yêu cầu kiểm đang chờ chuyển Đã rút; ngoại lệ đã duyệt hết hiệu lực. Kết quả điều kiện bắt đầu được rà lại, mốc kiểm trước thi công đã Đạt được giữ nguyên. Vướng mắc cấp Trong Tổ được chuyển lên cấp Điều phối. Lịch sử Tổ cũ và các lần kiểm được giữ nguyên. Tổ trưởng ${task.assignment?.leaderName ?? 'Tổ cũ'} nhận thông báo. ${reassignImmediately
                ? `Công việc được giao cho Tổ mới và chuyển sang ${TASK_STATUS_LABEL.AWAITING_ACCEPTANCE}.`
                : `Công việc chuyển về ${TASK_STATUS_LABEL.UNASSIGNED}.`}`}</Text>
            <View style={styles.dialogActions}>
              <Button kind="secondary" label="Quay lại" onPress={() => setRevokeOpen(false)} />
                <Button label="Xác nhận" disabled={!reason.trim() || (reassignImmediately && (!newCrewId || loadQuery.isLoading)) || revoke.isPending} onPress={() => void submitRevoke()} />
            </View>
          </View>
        </View>
      </Modal>
        <Modal transparent visible={exceptionDecision !== null} animationType="fade" onRequestClose={() => setExceptionDecision(null)}>
          <View style={styles.overlay}>
            <View style={styles.dialog}>
              <Text style={styles.dialogTitle}>{exceptionDecision?.approve ? 'Duyệt yêu cầu ngoại lệ?' : 'Không duyệt yêu cầu ngoại lệ?'}</Text>
              <Text style={styles.dialogDescription}>{exceptionDecision?.approve ? 'Các điều kiện được duyệt sẽ được miễn; những điều kiện khác vẫn chặn việc bắt đầu.' : 'Yêu cầu bị từ chối và các điều kiện vẫn chặn việc bắt đầu.'}</Text>
              <View style={styles.fieldGroup}>
                <Text style={styles.label}>{exceptionDecision?.approve ? 'Ý kiến (không bắt buộc)' : 'Ý kiến khi Không duyệt *'}</Text>
                <TextInput value={exceptionNote} onChangeText={setExceptionNote} multiline maxLength={4000} placeholder={exceptionDecision?.approve ? 'Nhập ý kiến nếu cần' : 'Nêu lý do Không duyệt'} style={styles.textArea} />
              </View>
              <View style={styles.dialogActions}>
                <Button kind="secondary" label="Quay lại" onPress={() => setExceptionDecision(null)} />
                <Button label="Xác nhận" disabled={exceptionDecision?.approve === false && !exceptionNote.trim() || decideException.isPending} onPress={() => void submitExceptionDecision()} />
              </View>
            </View>
          </View>
        </Modal>
        <Modal transparent visible={logDialogOpen} animationType="fade" onRequestClose={() => setLogDialogOpen(false)}>
          <View style={styles.overlay}>
            <View style={[styles.dialog, styles.dailyLogDialog]}>
              <Text style={styles.dialogTitle}>{correctsLogId === null ? `Ghi nhật ký ${task.code}` : `Ghi đính chính ${task.code}`}</Text>
              <View style={styles.fieldGroup}>
                <Text style={styles.label}>Ngày ghi</Text>
                <View style={styles.readOnlyLogDate}><Text style={styles.infoValue}>{todayVietnamLabel()} (tự ghi)</Text><Text style={styles.meta}>Khóa</Text></View>
              </View>
              {correctsLogId !== null ? <View style={styles.sourceLog}>
                <Text style={styles.label}>Dòng gốc · giữ nguyên</Text>
                {originalLog ? <>
                  <Text style={styles.meta}>{fmtDate(originalLog.logDate)} · {originalLog.recordedByName} · {fmtDateTime(originalLog.recordedAt)}</Text>
                  <Text style={styles.sourceLogText}>{originalLog.content}</Text>
                </> : <Text style={styles.sourceLogText}>Không tìm thấy dòng nhật ký gốc.</Text>}
              </View> : null}
              <View style={styles.fieldGroup}>
                <Text style={styles.label}>{correctsLogId === null ? 'Nội dung nhật ký *' : 'Nội dung đính chính *'}</Text>
                <TextInput
                  accessibilityLabel="Nội dung nhật ký"
                  nativeID="web-daily-log-content"
                  value={logContent}
                  onChangeText={setLogContent}
                  multiline
                  maxLength={4000}
                  placeholder="Mô tả công việc đã thực hiện"
                  textAlignVertical="top"
                  style={[styles.textArea, styles.dailyLogTextArea]}
                />
              </View>
              <View style={styles.fieldGroup}>
                <Text style={styles.label}>Số người làm (không bắt buộc)</Text>
                <TextInput accessibilityLabel="Số người làm" nativeID="web-daily-log-worker-count" value={logWorkerCount} onChangeText={setLogWorkerCount} keyboardType="number-pad" placeholder="Nhập số người" style={styles.dailyLogWorkers} />
              </View>
              <Text style={styles.dialogDescription}>Nhật ký đã ghi không thể sửa hoặc xóa. Nếu ghi sai, hãy tạo một dòng đính chính.</Text>
              {logMessage ? <Text accessibilityRole="alert" style={styles.error}>{logMessage}</Text> : null}
              <View style={styles.dialogActions}>
                <Button kind="secondary" label="Quay lại" onPress={() => setLogDialogOpen(false)} />
                <Button label={createLog.isPending ? 'Đang lưu…' : correctsLogId === null ? 'Ghi nhật ký' : 'Ghi đính chính'} disabled={!logContent.trim() || createLog.isPending} onPress={() => void submitLog()} />
              </View>
            </View>
          </View>
        </Modal>
    </ScrollView>
  );
}

function Info({ label, value }: { label: string; value: string }) {
  return <View style={styles.info}><Text style={styles.infoLabel}>{label}</Text><Text style={styles.infoValue}>{value}</Text></View>;
}

function todayVietnamLabel(): string {
  return new Intl.DateTimeFormat('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date());
}

const styles = StyleSheet.create({
  page: { flexGrow: 1, gap: 16, paddingBottom: 24, backgroundColor: color.bg },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', gap: 16 },
  headerNarrow: { flexDirection: 'column', alignItems: 'stretch' },
  titleBlock: { gap: 4 },
  backLink: { alignSelf: 'flex-start', minHeight: 28, justifyContent: 'center' },
  backText: { color: color.primary, fontFamily: font.family, fontSize: 13, lineHeight: 19, fontWeight: '600' },
  title: { color: color.text, fontFamily: font.family, fontSize: 20, lineHeight: 28, fontWeight: '700' },
  headerActions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 8 },
  columns: { flexDirection: 'row', alignItems: 'flex-start', gap: 16 },
  columnsNarrow: { flexDirection: 'column' },
  mainColumn: { flex: 1.6, minWidth: 0, gap: 14 },
  sideColumn: { flex: 1, minWidth: 280, gap: 14 },
  columnNarrow: { width: '100%', minWidth: 0 },
  card: { gap: 12, padding: 16, borderWidth: 1, borderColor: color.border, borderRadius: 8, backgroundColor: color.bg },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  summaryGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 20 },
  code: { color: color.textMuted, fontFamily: font.family, fontSize: 13, lineHeight: 19, fontWeight: '600' },
  taskName: { color: color.text, fontFamily: font.family, fontSize: 20, lineHeight: 28, fontWeight: '700' },
  sectionTitle: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '700' },
  info: { gap: 3 },
  infoLabel: { color: color.textMuted, fontFamily: font.family, fontSize: 12, lineHeight: 17 },
  infoValue: { color: color.text, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  meta: { color: color.textMuted, fontFamily: font.family, fontSize: 13, lineHeight: 19 },
  listRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12, paddingVertical: 10, borderTopWidth: 1, borderColor: color.border },
  rowCopy: { flex: 1, gap: 3 },
  itemTitle: { color: color.text, fontFamily: font.family, fontSize: 14, lineHeight: 20, fontWeight: '600' },
  result: { fontFamily: font.family, fontSize: 12, lineHeight: 18, fontWeight: '700' },
  pass: { color: '#166534' },
  notPass: { color: '#991B1B' },
  waived: { color: '#9A3412' },
  pointCard: { gap: 8, paddingVertical: 10, borderTopWidth: 1, borderColor: color.border },
    issueSummary: { gap: 6, paddingVertical: 10, borderTopWidth: 1, borderColor: color.border },
    issueBlocking: { color: '#991B1B', fontFamily: font.family, fontSize: 12, lineHeight: 18, fontWeight: '700' },
  tableTitle: { color: color.text, fontFamily: font.family, fontSize: 14, lineHeight: 20, fontWeight: '600' },
  table: { width: '100%', overflow: 'hidden' },
  tableHeader: { minHeight: 36, flexDirection: 'row', alignItems: 'center', backgroundColor: color.bgMuted },
  tableRow: { minHeight: 40, flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, borderColor: color.border },
  tableHeading: { paddingHorizontal: 6, color: color.textMuted, fontFamily: font.family, fontSize: 12, lineHeight: 18, fontWeight: '700' },
  tableCellBlock: { justifyContent: 'center', gap: 1, paddingHorizontal: 6 },
  tableCell: { paddingHorizontal: 6, color: color.text, fontFamily: font.family, fontSize: 12, lineHeight: 18 },
  progressTime: { width: '28%' },
  progressStep: { width: '17%' },
  progressQuantity: { width: '30%' },
  progressRecorder: { width: '25%' },
  logDate: { width: '23%' },
  logContent: { width: '38%' },
  logWorkers: { width: '16%' },
  logRecorder: { width: '23%' },
    logCorrectionButton: { minHeight: 30, justifyContent: 'center', alignSelf: 'flex-start', marginLeft: 6 },
    logCorrectionText: { color: color.primary, fontFamily: font.family, fontSize: 11, lineHeight: 16, fontWeight: '600' },
  notApplied: { color: '#991B1B', fontFamily: font.family, fontSize: 9, lineHeight: 12, fontWeight: '600' },
  emptyTable: { paddingVertical: 10, color: color.textMuted, fontFamily: font.family, fontSize: 12, lineHeight: 18 },
    exceptionBlock: { gap: 10, paddingTop: 12, borderTopWidth: 1, borderColor: color.border },
    exceptionList: { gap: 6 },
    exceptionBlockers: { gap: 6, padding: 10, borderRadius: 8, backgroundColor: '#FFFBEB' },
  pendingPill: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 12, color: '#92400E', backgroundColor: '#FEF3C7', fontFamily: font.family, fontSize: 12, lineHeight: 16 },
  fieldGroup: { gap: 6 },
  label: { color: color.text, fontFamily: font.family, fontSize: 14, lineHeight: 20, fontWeight: '600' },
  textArea: { minHeight: 92, borderWidth: 1, borderColor: color.border, borderRadius: 8, padding: 12, color: color.text, fontFamily: font.family, fontSize: 14, lineHeight: 20, outlineWidth: 0 },
    revokeChoices: { gap: 8 },
    revokeChoice: { minHeight: 36, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12, borderWidth: 1, borderColor: color.border, borderRadius: 6, backgroundColor: color.bg },
    revokeChoiceSelected: { borderWidth: 2, borderColor: color.primary, backgroundColor: color.primaryLight },
    revokeChoiceText: { color: color.text, fontFamily: font.family, fontSize: 13, lineHeight: 18, fontWeight: '600' },
    revokeChoiceTextSelected: { color: color.primary },
    crewSelect: { minHeight: 36 },
    dialogDescription: { color: color.textMuted, fontFamily: font.family, fontSize: 12, lineHeight: 17 },
    overlay: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 16, backgroundColor: color.overlay },
    dialog: { width: '100%', maxWidth: 440, gap: 12, padding: 16, borderRadius: 8, backgroundColor: color.bg },
    dailyLogDialog: { maxWidth: 400 },
    readOnlyLogDate: { minHeight: 40, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 10, borderWidth: 1, borderColor: color.border, borderRadius: 6, backgroundColor: '#E5E7EB' },
    sourceLog: { gap: 5, padding: 10, borderRadius: 6, backgroundColor: '#EFF6FF' },
    sourceLogText: { color: color.text, fontFamily: font.family, fontSize: 13, lineHeight: 19 },
    dailyLogTextArea: { minHeight: 96 },
    dailyLogWorkers: { minHeight: 38, borderWidth: 1, borderColor: color.border, borderRadius: 6, paddingHorizontal: 10, color: color.text, fontFamily: font.family, fontSize: 14, outlineWidth: 0 },
    dialogTitle: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 22, fontWeight: '700' },
  dialogActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8 },
  notice: { padding: 12, color: '#92400E', backgroundColor: '#FEF3C7', borderRadius: 8, fontFamily: font.family, fontSize: 13, lineHeight: 19 },
  message: { color: '#166534', fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  error: { padding: 12, color: '#991B1B', fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  loading: { flex: 1 },
  state: { padding: 16, color: color.text },
});
