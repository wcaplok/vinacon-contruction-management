import { useEffect, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { useNetInfo } from '@react-native-community/netinfo';
import { z } from 'zod';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { POINT_TIMING_LABEL, SCREENS, TASK_STATUS_LABEL, taskDetailSchema } from '@vinacon/shared';
import { useCmd, useQ } from '../../../../src/api/hooks';
import { useSession } from '../../../../src/session';
import { fmtDate, fmtDateTime, fmtQty } from '../../../../src/format';
import { Button } from '../../../../src/ui/Button';
import { Field } from '../../../../src/ui/Field';
import { TaskStatusChip } from '../../../../src/ui/TaskStatusChip';
import { color, font } from '../../../../src/ui/theme';

export const SCREEN = SCREENS.find((screen) => screen.code === 'MH-M08')!;

const reportPrefillSchema = z.object({
  summary: z.string(),
  previousSubmissions: z.array(z.object({
    id: z.number(),
    submissionNo: z.number(),
    summary: z.string(),
    hasBacklog: z.boolean(),
    backlogNote: z.string().nullable(),
    submittedByName: z.string(),
    submittedAt: z.string(),
    isProxy: z.boolean(),
    proxyReason: z.string().nullable(),
    revisionReason: z.string().nullable(),
    reviewedByName: z.string().nullable(),
    reviewedAt: z.string().nullable(),
  })),
  lastRevisionReason: z.string().nullable(),
});

export default function CrewReportScreen() {
  const { taskId: rawTaskId } = useLocalSearchParams<{ taskId: string }>();
  const taskId = Number(rawTaskId);
  const validTaskId = Number.isSafeInteger(taskId) && taskId > 0;
  const { me } = useSession();
  const netInfo = useNetInfo();
  const connected = netInfo.isConnected !== false && netInfo.isInternetReachable !== false;
  const [summary, setSummary] = useState('');
  const [hasBacklog, setHasBacklog] = useState(false);
  const [backlogNote, setBacklogNote] = useState('');
  const [proxyReason, setProxyReason] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const taskQuery = useQ('TASK', { taskId }, { enabled: validTaskId });
  const prefillQuery = useQ('CREW_REPORT_PREFILL', { taskId }, { enabled: validTaskId });
  const report = useCmd('CREW_REPORT_SUBMIT', {
    invalidate: ['TASK', 'TASK_TRACKING', 'TASK_TIMELINE', 'MY_CREW_TASKS', 'CREW_REPORT_PREFILL'],
  });
  const parsedTask = taskDetailSchema.safeParse(taskQuery.data);
  const task = parsedTask.success ? parsedTask.data : null;
  const parsedPrefill = reportPrefillSchema.safeParse(prefillQuery.data);
  const prefill = parsedPrefill.success ? parsedPrefill.data : null;
  const proxyAction = task?.allowedActions.find((action) => action.action === 'SUBMIT_REPORT_PROXY');
  const leaderAction = task?.allowedActions.find((action) => action.action === 'SUBMIT_REPORT');
  const isProxy = Boolean(proxyAction);
  const submitAction = proxyAction ?? leaderAction;
  const projectName = me?.projects.find((project) => project.id === task?.projectId)?.name ?? 'Dự án';
  const latestPass = task?.points.flatMap((point) => point.inspections
    .filter((inspection) => inspection.conclusion === 'PASS')
    .map((inspection) => ({ point, inspection })))
    .sort((left, right) => Date.parse(right.inspection.recordedAt) - Date.parse(left.inspection.recordedAt))[0];

  useEffect(() => {
    if (prefill && !summary) setSummary(prefill.summary);
  }, [prefill?.summary, summary]);

  async function submitReport() {
    const nextErrors: Record<string, string> = {};
    if (!summary.trim()) nextErrors.summary = 'Nhập tóm tắt kết quả.';
    if (hasBacklog && !backlogNote.trim()) nextErrors.backlogNote = 'Ghi nội dung tồn đọng.';
    if (isProxy && !proxyReason.trim()) nextErrors.proxyReason = 'Ghi lý do gửi thay.';
    setErrors(nextErrors);
    setSubmitError(null);
    if (Object.keys(nextErrors).length > 0) return;
    if (!connected) {
      setSubmitError('Cần kết nối mạng để gửi báo cáo cấp tổ.');
      return;
    }
    if (!task) return;
    try {
      await report.mutateAsync({
        taskId: task.id,
        summary: summary.trim(),
        hasBacklog,
        ...(hasBacklog ? { backlogNote: backlogNote.trim() } : {}),
        ...(isProxy ? { proxyReason: proxyReason.trim() } : {}),
      });
      router.replace(`/m/tasks/${task.id}` as never);
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : 'Không gửi được báo cáo cấp tổ.');
    }
  }

  function startVoiceInput() {
    const speechWindow = globalThis as typeof globalThis & {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const SpeechRecognition = speechWindow.SpeechRecognition ?? speechWindow.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      Alert.alert('Nhập bằng giọng nói', 'Chọn biểu tượng micro trên bàn phím tiếng Việt để nhập nội dung.');
      return;
    }
    try {
      const recognition = new SpeechRecognition();
      recognition.lang = 'vi-VN';
      recognition.interimResults = false;
      recognition.onresult = (event) => {
        const spoken = event.results[event.resultIndex]?.[0]?.transcript?.trim();
        if (spoken) setBacklogNote((current) => current ? `${current} ${spoken}` : spoken);
      };
      recognition.onerror = () => setSubmitError('Không nhận được giọng nói. Hãy thử lại hoặc nhập nội dung.');
      recognition.start();
    } catch {
      setSubmitError('Không mở được nhập bằng giọng nói. Hãy nhập nội dung bằng bàn phím.');
    }
  }

  if (!SCREEN || !validTaskId) return <Text style={styles.state}>Không tìm thấy Công việc.</Text>;
  if (taskQuery.isLoading || prefillQuery.isLoading) return <ActivityIndicator style={styles.loading} color={color.primary} />;
  if (taskQuery.error || !task) return <Text accessibilityRole="alert" style={styles.error}>{taskQuery.error instanceof Error ? taskQuery.error.message : 'Không tải được chi tiết Công việc.'}</Text>;
  if (prefillQuery.error || !prefill) return <Text accessibilityRole="alert" style={styles.error}>{prefillQuery.error instanceof Error ? prefillQuery.error.message : 'Không tải được tóm tắt báo cáo cấp tổ.'}</Text>;
  if (!submitAction) return <Text accessibilityRole="alert" style={styles.error}>Bạn không có quyền gửi báo cáo cấp tổ cho Công việc này.</Text>;

  return (
    <View style={styles.page}>
      <View style={styles.header}>
        <Pressable accessibilityRole="button" accessibilityLabel="Quay lại Chi tiết Công việc" onPress={() => router.back()} style={styles.back}>
          <Text style={styles.backText}>‹</Text>
        </Pressable>
        <View style={styles.headerCopy}>
          <Text numberOfLines={1} style={styles.headerTitle}>Báo cáo cấp tổ · {task.code}</Text>
          <Text numberOfLines={1} style={styles.headerSubtitle}>{projectName}</Text>
        </View>
      </View>

      <ScrollView style={styles.scroll} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {prefill.lastRevisionReason ? <View style={styles.revisionNotice}>
          <Text style={styles.revisionText}>{formatRevisionNotice(prefill.previousSubmissions, prefill.lastRevisionReason)}</Text>
        </View> : null}

        <View style={styles.card}>
          <View style={styles.rowBetween}><TaskStatusChip status={task.status} /></View>
          <Text style={styles.taskName}>{task.code} {task.name}</Text>
          {latestPass ? <View style={styles.infoGroup}>
            <Text style={styles.metaLabel}>Lần kiểm Đạt</Text>
            <Text style={styles.body}>{latestPass.point.name} · {latestPass.inspection.previousInspectionId !== null ? 'Kiểm lại' : POINT_TIMING_LABEL[latestPass.point.timing]} · {latestPass.inspection.inspectorName} · {fmtDate(latestPass.inspection.recordedAt)}</Text>
          </View> : null}
          {task.plannedQuantity !== null ? <View style={styles.infoGroup}>
            <Text style={styles.metaLabel}>Khối lượng</Text>
            <Text style={styles.body}>{fmtQty(task.cumulativeQuantity, task.plannedQuantity, task.unit ?? '')}</Text>
          </View> : null}
        </View>

        <View style={styles.card}>
          <Field
              label="Tóm tắt kết quả"
            required
            value={summary}
            onChangeText={(value) => { setSummary(value); setErrors((current) => ({ ...current, summary: '' })); }}
            error={errors.summary}
            multiline
            maxLength={4000}
            textAlignVertical="top"
            placeholder="Nhập tóm tắt kết quả"
            style={styles.summaryInput}
          />
          <Text style={styles.helper}>Hệ thống điền sẵn, sửa được trước khi gửi.</Text>
        </View>

        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Tồn đọng *</Text>
          <View style={styles.choiceRow}>
            <Choice label="Không tồn đọng" selected={!hasBacklog} onPress={() => { setHasBacklog(false); setErrors((current) => ({ ...current, backlogNote: '' })); }} />
            <Choice label="Còn tồn đọng" selected={hasBacklog} onPress={() => setHasBacklog(true)} />
          </View>
          {hasBacklog ? <>
            <Field
              label="Nội dung tồn đọng"
              required
              value={backlogNote}
              onChangeText={(value) => { setBacklogNote(value); setErrors((current) => ({ ...current, backlogNote: '' })); }}
              error={errors.backlogNote}
              multiline
              maxLength={4000}
              textAlignVertical="top"
              placeholder="Gõ hoặc nói nội dung"
              style={styles.backlogInput}
            />
            <Button kind="secondary" label="Nói" onPress={startVoiceInput} />
          </> : null}
        </View>

        {isProxy ? <View style={styles.card}>
          <Field
            label="Lý do gửi thay"
            required
            value={proxyReason}
            onChangeText={(value) => { setProxyReason(value); setErrors((current) => ({ ...current, proxyReason: '' })); }}
            error={errors.proxyReason}
            maxLength={255}
            placeholder="Nhập lý do gửi thay"
          />
        </View> : null}

        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Các lần gửi trước</Text>
          {prefill.previousSubmissions.length === 0 ? <Text style={styles.meta}>Chưa có</Text> : prefill.previousSubmissions.map((submission) => <View key={submission.id} style={styles.previousReport}>
            <Text style={styles.meta}>{`Lần ${submission.submissionNo} · ${submission.submittedByName} · ${fmtDate(submission.submittedAt)} · Tồn đọng: ${submission.hasBacklog ? 'Có' : 'Không'}`}</Text>
            <Text style={styles.body}>{submission.summary}</Text>
            {submission.hasBacklog && submission.backlogNote ? <Text style={styles.meta}>Nội dung tồn đọng: {submission.backlogNote}</Text> : null}
            {submission.isProxy && submission.proxyReason ? <Text style={styles.meta}>Gửi thay: {submission.proxyReason}</Text> : null}
            {submission.revisionReason ? <Text style={styles.revisionHistory}>Yêu cầu xem lại: {submission.revisionReason}</Text> : null}
          </View>)}
        </View>
        {submitError ? <Text accessibilityRole="alert" style={styles.errorInline}>{submitError}</Text> : null}
      </ScrollView>

      <View style={styles.bottomBar}>
        <Button
          style={styles.submitButton}
          label={report.isPending ? 'Đang gửi…' : submitAction.label}
          disabled={report.isPending || (isProxy ? !proxyReason.trim() : false) || !summary.trim() || (hasBacklog && !backlogNote.trim())}
          onPress={() => void submitReport()}
        />
      </View>
    </View>
  );
}

function Choice({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  return <Pressable accessibilityRole="radio" accessibilityState={{ selected }} onPress={onPress} style={[styles.choice, selected && styles.choiceSelected]}>
    <Text style={[styles.choiceText, selected && styles.choiceTextSelected]}>{label}</Text>
  </Pressable>;
}

function formatRevisionNotice(
  submissions: z.infer<typeof reportPrefillSchema>['previousSubmissions'],
  reason: string,
): string {
  const latest = submissions.at(-1);
  const reviewer = latest?.reviewedByName ?? 'Điều phối viên';
  const date = latest?.reviewedAt ? ` (${fmtDate(latest.reviewedAt)})` : '';
  return `${reviewer} yêu cầu xem lại${date}: ${reason}. Sửa rồi gửi lại.`;
}

interface SpeechRecognitionResultLike {
  transcript?: string;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<ArrayLike<SpeechRecognitionResultLike>>;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: (() => void) | null;
  start: () => void;
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: color.bgMuted },
  header: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, borderBottomWidth: 1, borderColor: color.border, backgroundColor: color.bg },
  back: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  backText: { color: color.text, fontFamily: font.family, fontSize: 28, lineHeight: 36 },
  headerCopy: { flex: 1, minWidth: 0, gap: 1 },
  headerTitle: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '600' },
  headerSubtitle: { color: color.textMuted, fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  scroll: { flex: 1 },
  content: { gap: 12, padding: 16, paddingBottom: 24 },
  card: { gap: 8, padding: 16, borderRadius: 12, backgroundColor: color.bg },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  taskName: { color: color.textMuted, fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  infoGroup: { gap: 2 },
  metaLabel: { color: color.textMuted, fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '500' },
  body: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  helper: { color: color.textMuted, fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  sectionTitle: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '600' },
  summaryInput: { minHeight: 96, padding: 12 },
  backlogInput: { minHeight: 64, padding: 12 },
  choiceRow: { flexDirection: 'row', gap: 8 },
  choice: { flex: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8, borderWidth: 1, borderColor: color.border, borderRadius: 8, backgroundColor: color.bg },
  choiceSelected: { borderWidth: 2, borderColor: color.primary, backgroundColor: color.primaryLight },
  choiceText: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '600', textAlign: 'center' },
  choiceTextSelected: { color: color.primary },
  previousReport: { gap: 5, paddingTop: 8, borderTopWidth: 1, borderColor: color.border },
  meta: { color: color.textMuted, fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  revisionNotice: { padding: 16, borderRadius: 12, backgroundColor: '#FFEDD5' },
  revisionText: { color: '#9A3412', fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  revisionHistory: { color: '#9A3412', fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  errorInline: { color: '#991B1B', fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  bottomBar: { paddingHorizontal: 16, paddingVertical: 12, borderTopWidth: 1, borderColor: color.border, backgroundColor: color.bg },
  submitButton: { minHeight: 48 },
  loading: { flex: 1 },
  error: { padding: 16, color: '#991B1B', fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  state: { padding: 16, color: color.text, fontFamily: font.family },
});
