// MH-M07 Xem lỗi của lần kiểm Không đạt
import { useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import {
  APPLY_STATUSES,
  APPLY_STATUS_LABEL,
  CONCLUSIONS,
  CONCLUSION_LABEL,
  INSPECTION_REQUEST_STATUS_LABEL,
  INSPECTION_REQUEST_STATUSES,
  POINT_TIMINGS,
  POINT_TIMING_LABEL,
  SCREENS,
  TASK_STATUSES,
  TASK_STATUS_LABEL,
  taskDetailSchema,
} from '@vinacon/shared';
import { z } from 'zod';
import { getApiUrl } from '../../../src/api/client';
import { useCmd, useQ } from '../../../src/api/hooks';
import { fmtDateTime } from '../../../src/format';
import { useSession } from '../../../src/session';
import { Button } from '../../../src/ui/Button';
import { StatusChip } from '../../../src/ui/StatusChip';
import { color, font } from '../../../src/ui/theme';

export const SCREEN = SCREENS.find((screen) => screen.code === 'MH-M07')!;

const inspectionDetailSchema = z.object({
  inspection: z.object({
    id: z.number(),
    taskId: z.number(),
    taskCode: z.string(),
    taskName: z.string(),
    taskStatus: z.enum(TASK_STATUSES),
    conclusion: z.enum(CONCLUSIONS),
    applyStatus: z.enum(APPLY_STATUSES),
    inspectorName: z.string(),
    recordedAt: z.string(),
    receivedAt: z.string().nullable(),
    remark: z.string().nullable(),
  }),
  task: z.object({
    id: z.number(),
    code: z.string(),
    name: z.string(),
    status: z.enum(TASK_STATUSES),
    projectId: z.number(),
    projectName: z.string(),
    areaId: z.number(),
    areaCode: z.string(),
    areaName: z.string(),
  }),
  requestAction: z.object({
    action: z.string(),
    label: z.string(),
    command: z.string(),
    screen: z.string().nullable(),
    primary: z.boolean(),
    enabled: z.boolean(),
    disabledReason: z.string().nullable(),
    blockers: z.array(z.unknown()),
  }).nullable(),
  point: z.object({
    id: z.number(),
    name: z.string(),
    timing: z.enum(POINT_TIMINGS),
    latestConclusion: z.enum(CONCLUSIONS).nullable(),
    waitingRequest: z.object({
      id: z.number(),
      status: z.enum(INSPECTION_REQUEST_STATUSES),
      queuedAt: z.string(),
      note: z.string().nullable(),
    }).nullable(),
  }),
  criteria: z.array(z.object({
    criterionId: z.number(),
    content: z.string(),
    result: z.enum(CONCLUSIONS),
    defectDescription: z.string().nullable(),
  })),
  photos: z.array(z.object({
    url: z.string(),
    fileKey: z.string(),
    criterionId: z.number().nullable(),
    takenAt: z.string(),
  })),
  previousInspectionId: z.number().nullable(),
  linkedIssues: z.array(z.object({ id: z.number(), content: z.string(), status: z.string() })),
});

export default function InspectionDefectScreen() {
  const { inspectionId: rawInspectionId } = useLocalSearchParams<{ inspectionId: string }>();
  const inspectionId = Number(rawInspectionId);
  const validInspectionId = Number.isSafeInteger(inspectionId) && inspectionId > 0;
  const { me, token } = useSession();
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [failedPhotos, setFailedPhotos] = useState<Record<string, boolean>>({});
  const query = useQ('INSPECTION', { inspectionId }, { enabled: validInspectionId && me?.channel === 'MOBILE' });
  const parsed = inspectionDetailSchema.safeParse(query.data);
  const detail = parsed.success ? parsed.data : null;
    const taskQuery = useQ('TASK', { taskId: detail?.task.id ?? 0 }, { enabled: detail !== null && me?.channel === 'MOBILE' });
    const parsedTask = taskDetailSchema.safeParse(taskQuery.data);
    const taskDetail = parsedTask.success ? parsedTask.data : null;
    const createIssueAction = taskDetail?.allowedActions.find((action) => action.action === 'CREATE_ISSUE');
    const canCreateIssue = inspectionDetailSchema.safeParse(query.data).success
      && detail?.inspection.conclusion === 'FAIL'
      && Boolean(createIssueAction?.enabled);
  const requestAgain = useCmd('INSPECTION_REQUEST_BEFORE', {
    invalidate: ['INSPECTION', 'TASK', 'MY_CREW_TASKS', 'INSPECTION_QUEUE'],
  });

  async function sendRequestAgain() {
    if (!detail || !detail.requestAction?.enabled || detail.point.timing !== POINT_TIMINGS[0]) return;
    try {
      setErrorMessage(null);
      await requestAgain.mutateAsync({ taskId: detail.task.id, inspectionPointId: detail.point.id });
    } catch (cause) {
      setErrorMessage(cause instanceof Error ? cause.message : 'Không thể gửi yêu cầu kiểm mốc.');
    }
  }

  if (!validInspectionId) return <Text style={styles.state}>Không tìm thấy lần kiểm.</Text>;
  if (query.isLoading) return <Text style={styles.state}>Đang tải kết quả kiểm tra…</Text>;
  if (query.error || !detail) {
    return <Text accessibilityRole="alert" style={styles.error}>
      {query.error instanceof Error ? query.error.message : 'Không đọc được dữ liệu lần kiểm.'}
    </Text>;
  }
  const projectRoles = me?.projects.find((project) => project.id === detail.task.projectId)?.roles ?? [];
  if (me?.channel !== 'MOBILE' || !projectRoles.includes('CREW_LEADER')) {
    return <Text style={styles.state}>Màn hình này dành cho Tổ trưởng trên Mobile.</Text>;
  }

  const { inspection, point, task } = detail;
  const isBeforePoint = point.timing === POINT_TIMINGS[0];
  const failedCriteria = detail.criteria.filter((criterion) => criterion.result === CONCLUSIONS[1]);
  const passingCriteria = detail.criteria.filter((criterion) => criterion.result === CONCLUSIONS[0]);
  const applyLabel = APPLY_STATUS_LABEL[inspection.applyStatus];
  const requestAction = detail.requestAction;

  return (
    <View style={styles.page}>
      <View style={styles.header}>
        <Pressable accessibilityRole="button" accessibilityLabel="Quay lại" onPress={() => router.back()} style={styles.back}>
          <Text style={styles.backText}>‹</Text>
        </Pressable>
        <View style={styles.headerText}>
          <Text numberOfLines={1} style={styles.headerTitle}>{SCREEN.name} · {task.code}</Text>
          <Text numberOfLines={1} style={styles.headerSubtitle}>{task.projectName}</Text>
        </View>
      </View>

      <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
        {errorMessage ? <Text accessibilityRole="alert" style={styles.error}>{errorMessage}</Text> : null}

        <View style={styles.resultCard}>
          <View style={styles.resultHeading}>
            <View style={styles.resultCopy}>
              <Text style={styles.eyebrow}>KẾT QUẢ KIỂM TRA</Text>
              <Text style={styles.pointName}>{point.name}</Text>
            </View>
            <StatusChip label={CONCLUSION_LABEL[inspection.conclusion]} colorName="red" />
          </View>
          <Text style={styles.meta}>{POINT_TIMING_LABEL[point.timing]} · {task.code} · {task.areaCode} · {task.areaName}</Text>
          <View style={styles.divider} />
          <InfoRow label="Người kiểm tra" value={inspection.inspectorName} />
          <InfoRow label="Thời điểm ghi nhận" value={fmtDateTime(inspection.recordedAt)} />
          {applyLabel ? <InfoRow label="Áp dụng kết quả" value={applyLabel} /> : null}
          {inspection.remark ? <InfoRow label="Nhận xét" value={inspection.remark} /> : null}
        </View>

        <Section title="Nội dung chưa đạt" count={failedCriteria.length}>
          {failedCriteria.length === 0 ? <Text style={styles.body}>Không có tiêu chí chưa đạt được ghi nhận.</Text> : failedCriteria.map((criterion) => (
            <View key={criterion.criterionId} style={styles.criterionCard}>
              <View style={styles.criterionHeading}>
                <Text style={styles.criterionTitle}>{criterion.content}</Text>
                <StatusChip label={CONCLUSION_LABEL[criterion.result]} colorName="red" />
              </View>
              <Text style={styles.defectLabel}>Mô tả lỗi</Text>
              <Text style={styles.body}>{criterion.defectDescription || 'Chưa có mô tả lỗi.'}</Text>
              {detail.photos.filter((photo) => photo.criterionId === criterion.criterionId).map((photo) => (
                <View key={photo.fileKey} style={styles.photoWrap}>
                  {failedPhotos[photo.fileKey] ? <Text style={styles.photoFallback}>Không tải được ảnh kiểm tra.</Text> : (
                    <Image
                      accessibilityLabel={`Ảnh kiểm tra tiêu chí ${criterion.content}`}
                      source={{ uri: getApiUrl(photo.url), headers: { Authorization: token ? `Bearer ${token}` : '', 'X-Channel': 'MOBILE' } }}
                      onError={() => setFailedPhotos((current) => ({ ...current, [photo.fileKey]: true }))}
                      resizeMode="cover"
                      style={styles.photo}
                    />
                  )}
                  <Text style={styles.photoCaption}>Ảnh ghi nhận · {fmtDateTime(photo.takenAt)}</Text>
                </View>
              ))}
            </View>
          ))}
        </Section>

        {passingCriteria.length > 0 ? <Section title="Tiêu chí đạt" count={passingCriteria.length}>
          {passingCriteria.map((criterion) => (
            <View key={criterion.criterionId} style={styles.passingCriterion}>
              <Text style={styles.body}>{criterion.content}</Text>
              <StatusChip label={CONCLUSION_LABEL[criterion.result]} colorName="green" />
            </View>
          ))}
        </Section> : null}

        {detail.linkedIssues.length > 0 ? <Section title="Vướng mắc liên quan" count={detail.linkedIssues.length}>
          {detail.linkedIssues.map((issue) => <Text key={issue.id} style={styles.body}>{issue.content}</Text>)}
        </Section> : null}

        <View style={styles.infoCard}>
          <Text style={styles.infoTitle}>Trạng thái Công việc</Text>
          <Text style={styles.body}>{TASK_STATUS_LABEL[task.status]}</Text>
          <Text style={styles.helper}>
            {isBeforePoint
              ? 'Lỗi ở mốc trước thi công không tạo bước “Đã khắc phục”. Công việc giữ nguyên trạng thái; Tổ trưởng có thể yêu cầu kiểm lại sau khi xử lý.'
              : 'Kết quả lần kiểm được lưu cùng Công việc; trạng thái hiện tại không thay đổi tại màn hình này.'}
          </Text>
          {point.waitingRequest ? <Text style={styles.waitingText}>
            {INSPECTION_REQUEST_STATUS_LABEL[point.waitingRequest.status]} · {fmtDateTime(point.waitingRequest.queuedAt)}
            {point.waitingRequest.note ? `\nGhi chú: ${point.waitingRequest.note}` : ''}
          </Text> : null}
        </View>
      </ScrollView>

        {isBeforePoint && requestAction || canCreateIssue ? <View style={styles.bottomBar}>
          {canCreateIssue ? <Button
            kind="secondary"
            label="Ghi vướng mắc"
            onPress={() => router.push(`/m/tasks/${task.id}/issue-new?inspectionId=${inspection.id}` as never)}
          /> : null}
          {isBeforePoint && requestAction ? <>
        {requestAction.disabledReason ? <Text style={styles.helper}>{requestAction.disabledReason}</Text> : null}
        <Button
          label={requestAction.label}
          disabled={!requestAction.enabled || requestAgain.isPending}
          onPress={() => void sendRequestAgain()}
        />
          </> : null}
      </View> : null}
    </View>
  );
}

function Section({ title, count, children }: { title: string; count: number; children: React.ReactNode }) {
  return <View style={styles.section}>
    <View style={styles.sectionHeading}>
      <Text style={styles.sectionTitle}>{title}</Text>
      <Text style={styles.count}>{count}</Text>
    </View>
    {children}
  </View>;
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return <View style={styles.infoRow}>
    <Text style={styles.infoLabel}>{label}</Text>
    <Text style={styles.infoValue}>{value}</Text>
  </View>;
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: color.bgMuted },
  header: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, borderBottomWidth: 1, borderColor: color.border, backgroundColor: color.bg },
  back: { width: 36, height: 40, alignItems: 'center', justifyContent: 'center' },
  backText: { color: color.primary, fontFamily: font.family, fontSize: 28, lineHeight: 32 },
  headerText: { flex: 1, minWidth: 0 },
  headerTitle: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '600' },
  headerSubtitle: { color: color.textMuted, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  scroll: { flex: 1 },
  content: { gap: 14, padding: 16, paddingBottom: 24 },
  resultCard: { gap: 10, padding: 14, borderRadius: 10, borderWidth: 1, borderColor: '#FECACA', backgroundColor: '#FFF7F7' },
  resultHeading: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  resultCopy: { flex: 1, gap: 3 },
  eyebrow: { color: color.textMuted, fontFamily: font.family, fontSize: 11, lineHeight: 16, fontWeight: '700', letterSpacing: 0.5 },
  pointName: { color: color.text, fontFamily: font.family, fontSize: 17, lineHeight: 24, fontWeight: '700' },
  meta: { color: color.textMuted, fontFamily: font.family, fontSize: 13, lineHeight: 19 },
  divider: { height: 1, backgroundColor: color.border, marginVertical: 2 },
  infoRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 16 },
  infoLabel: { color: color.textMuted, fontFamily: font.family, fontSize: 13, lineHeight: 19 },
  infoValue: { flex: 1, color: color.text, fontFamily: font.family, fontSize: 13, lineHeight: 19, textAlign: 'right' },
  section: { gap: 10, padding: 14, borderRadius: 10, backgroundColor: color.bg },
  sectionHeading: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  sectionTitle: { flex: 1, color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 22, fontWeight: '700' },
  count: { minWidth: 24, height: 24, paddingHorizontal: 6, borderRadius: 12, overflow: 'hidden', color: '#991B1B', backgroundColor: '#FEE2E2', textAlign: 'center', textAlignVertical: 'center', fontFamily: font.family, fontSize: 12, lineHeight: 24, fontWeight: '700' },
  criterionCard: { gap: 8, padding: 12, borderWidth: 1, borderColor: '#FECACA', borderRadius: 8, backgroundColor: '#FFFAFA' },
  criterionHeading: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  criterionTitle: { flex: 1, color: color.text, fontFamily: font.family, fontSize: 14, lineHeight: 21, fontWeight: '600' },
  defectLabel: { color: '#991B1B', fontFamily: font.family, fontSize: 12, lineHeight: 18, fontWeight: '700' },
  body: { color: color.text, fontFamily: font.family, fontSize: 14, lineHeight: 21 },
  photoWrap: { gap: 5, marginTop: 4 },
  photo: { width: '100%', height: 190, borderRadius: 8, backgroundColor: color.bgMuted },
  photoFallback: { height: 100, borderRadius: 8, color: color.textMuted, backgroundColor: color.bgMuted, textAlign: 'center', textAlignVertical: 'center', fontFamily: font.family, fontSize: 13 },
  photoCaption: { color: color.textMuted, fontFamily: font.family, fontSize: 12, lineHeight: 18 },
  passingCriterion: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: color.border },
  infoCard: { gap: 7, padding: 14, borderRadius: 10, backgroundColor: '#EFF6FF' },
  infoTitle: { color: color.text, fontFamily: font.family, fontSize: 15, lineHeight: 22, fontWeight: '700' },
  helper: { color: color.textMuted, fontFamily: font.family, fontSize: 13, lineHeight: 19 },
  waitingText: { color: color.primary, fontFamily: font.family, fontSize: 13, lineHeight: 20, fontWeight: '600' },
  bottomBar: { gap: 8, paddingHorizontal: 16, paddingTop: 10, paddingBottom: 12, borderTopWidth: 1, borderColor: color.border, backgroundColor: color.bg },
  error: { padding: 16, color: '#991B1B', fontFamily: font.family, fontSize: 14, lineHeight: 21 },
  state: { padding: 16, color: color.text, fontFamily: font.family, fontSize: 14, lineHeight: 21 },
});
