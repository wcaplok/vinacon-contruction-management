// MH-M07 Xem lỗi của lần kiểm Không đạt
import { useState } from 'react';
import { useNetInfo } from '@react-native-community/netinfo';
import { useQueryClient } from '@tanstack/react-query';
import { Alert, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import {
  APPLY_STATUSES,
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
import { useCmd, useQ } from '../../../src/api/hooks';
import { flushOutbox } from '../../../src/offline/sync';
import { queueTaskReportFixed } from '../../../src/offline/task-report-fixed';
import { fmtDateTime } from '../../../src/format';
import { useSession } from '../../../src/session';
import { Button } from '../../../src/ui/Button';
import { ConfirmDialog } from '../../../src/ui/ConfirmDialog';
import { NetworkStrip } from '../../../src/ui/NetworkStrip';
import { AuthImage } from '../../../src/ui/AuthImage';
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
  const { inspectionId: rawInspectionId, fromQueue: rawFromQueue } = useLocalSearchParams<{ inspectionId: string; fromQueue?: string | string[] }>();
  const inspectionId = Number(rawInspectionId);
  const validInspectionId = Number.isSafeInteger(inspectionId) && inspectionId > 0;
  const fromQueue = (Array.isArray(rawFromQueue) ? rawFromQueue[0] : rawFromQueue) === '1';
  const { me, token } = useSession();
    const netInfo = useNetInfo();
    const connected = netInfo.isConnected !== false && netInfo.isInternetReachable !== false;
    const queryClient = useQueryClient();
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [failedPhotos, setFailedPhotos] = useState<Record<string, boolean>>({});
  const [reportFixedVisible, setReportFixedVisible] = useState(false);
  const [reportingFixed, setReportingFixed] = useState(false);
  const [selectedPhoto, setSelectedPhoto] = useState<{
    url: string;
    fileKey: string;
    takenAt: string;
    criterion: string;
    defect: string;
  } | null>(null);
  const [lightboxFailed, setLightboxFailed] = useState(false);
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

  async function reportIssueFixed(note: string) {
    if (!detail || !me || !reportFixedAction?.enabled || reportingFixed) return;
    setReportingFixed(true);
    try {
      setErrorMessage(null);
      const added = await queueTaskReportFixed(me.accountId, detail.task.id, detail.task.code, note);
      setReportFixedVisible(false);
      if (!added) {
        Alert.alert('Đã có trong hàng chờ', 'Báo Đã khắc phục của Công việc này đang chờ đồng bộ.');
        return;
      }
      if (connected) {
        await flushOutbox(me.accountId, token);
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ['INSPECTION'] }),
          queryClient.invalidateQueries({ queryKey: ['TASK'] }),
          queryClient.invalidateQueries({ queryKey: ['MY_CREW_TASKS'] }),
          queryClient.invalidateQueries({ queryKey: ['INSPECTION_QUEUE'] }),
        ]);
      }
      Alert.alert('Đã lưu báo cáo', connected
        ? 'Báo cáo đã được đưa vào hàng chờ và sẽ tự đồng bộ.'
        : 'Đang mất kết nối. Báo cáo sẽ tự gửi khi có mạng.');
    } catch (cause) {
      setErrorMessage(cause instanceof Error ? cause.message : 'Không thể báo đã khắc phục.');
    } finally {
      setReportingFixed(false);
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
  const canViewAsQueueQc = fromQueue && projectRoles.includes('QC');
  if (me?.channel !== 'MOBILE' || (!projectRoles.includes('CREW_LEADER') && !canViewAsQueueQc)) {
    return <Text style={styles.state}>Màn hình này dành cho Tổ trưởng trên Mobile.</Text>;
  }

  const { inspection, point, task } = detail;
  const isBeforePoint = point.timing === POINT_TIMINGS[0];
  const failedCriteria = detail.criteria.filter((criterion) => criterion.result === CONCLUSIONS[1]);
  const passingCriteria = detail.criteria.filter((criterion) => criterion.result === CONCLUSIONS[0]);
  const failedCriterionIds = new Set(failedCriteria.map((criterion) => criterion.criterionId));
  const generalPhotos = detail.photos.filter((photo) => photo.criterionId === null || !failedCriterionIds.has(photo.criterionId));
  const requestAction = detail.requestAction;
    const reportFixedAction = taskDetail?.allowedActions.find((action) => action.action === 'REPORT_FIXED');

  return (
    <View style={styles.page}>
      <View style={styles.header}>
        <Pressable accessibilityRole="button" accessibilityLabel="Quay lại" onPress={() => router.back()} style={styles.back}>
          <Text style={styles.backText}>‹</Text>
        </Pressable>
        <View style={styles.headerText}>
            <Text numberOfLines={1} style={styles.headerTitle}>{canViewAsQueueQc ? `Lần kiểm · ${task.code}` : `Xem lỗi · ${task.code}`}</Text>
          <Text numberOfLines={1} style={styles.headerSubtitle}>{task.projectName}</Text>
        </View>
      </View>
        <NetworkStrip />

      <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
        {errorMessage ? <Text accessibilityRole="alert" style={styles.error}>{errorMessage}</Text> : null}

        <View style={styles.resultCard}>
          <View style={styles.resultHeading}>
            <View style={styles.resultCopy}>
                <Text style={styles.pointName}>{point.name}</Text>
                <Text style={styles.meta}>{point.name} · {POINT_TIMING_LABEL[point.timing]}</Text>
            </View>
            <StatusChip label={CONCLUSION_LABEL[inspection.conclusion]} colorName="red" />
          </View>
          <View style={styles.divider} />
            <InfoRow label="Người kiểm" value={inspection.inspectorName} />
            <InfoRow label="Thời điểm" value={fmtDateTime(inspection.recordedAt)} />
          {inspection.remark ? <InfoRow label="Nhận xét" value={inspection.remark} /> : null}
        </View>

            <Section title={`Tiêu chí chưa đạt (${failedCriteria.length})`} tone="red">
          {failedCriteria.length === 0 ? <Text style={styles.body}>Không có tiêu chí chưa đạt được ghi nhận.</Text> : failedCriteria.map((criterion) => (
            <View key={criterion.criterionId} style={styles.criterionCard}>
              <View style={styles.criterionHeading}>
                <Text style={styles.criterionTitle}>{criterion.content}</Text>
              </View>
              <Text style={styles.defectLabel}>Mô tả lỗi</Text>
              <Text style={styles.body}>{criterion.defectDescription || 'Chưa có mô tả lỗi.'}</Text>
                <View style={styles.photoRow}>
                  {detail.photos.filter((photo) => photo.criterionId === criterion.criterionId).map((photo) => (
                    <Pressable
                      key={photo.fileKey}
                      accessibilityRole="button"
                      accessibilityLabel={`Phóng to ảnh kiểm tra tiêu chí ${criterion.content}`}
                      onPress={() => {
                        setLightboxFailed(false);
                        setSelectedPhoto({
                          ...photo,
                          criterion: criterion.content,
                          defect: criterion.defectDescription || 'Chưa có mô tả lỗi.',
                        });
                      }}
                      style={styles.photoWrap}
                    >
                  {failedPhotos[photo.fileKey] ? <Text style={styles.photoFallback}>Không tải được ảnh kiểm tra.</Text> : (
                    <AuthImage
                      accessibilityLabel={`Ảnh kiểm tra tiêu chí ${criterion.content}`}
                      path={photo.url}
                      token={token}
                      onError={() => setFailedPhotos((current) => ({ ...current, [photo.fileKey]: true }))}
                      resizeMode="cover"
                      style={styles.photo}
                    />
                  )}
                      <Text style={styles.photoCaption}>Chạm ảnh để phóng to</Text>
                    </Pressable>
                  ))}
                  {detail.photos.every((photo) => photo.criterionId !== criterion.criterionId) ? <Text style={styles.meta}>Không có ảnh đính kèm.</Text> : null}
                </View>
            </View>
          ))}
        </Section>

            {generalPhotos.length > 0 ? <Section title={`Ảnh kiểm chung (${generalPhotos.length})`}>
          <View style={styles.photoRow}>
            {generalPhotos.map((photo) => (
              <Pressable
                key={photo.fileKey}
                accessibilityRole="button"
                accessibilityLabel="Phóng to ảnh kiểm"
                onPress={() => {
                  setLightboxFailed(false);
                  setSelectedPhoto({ ...photo, criterion: 'Ảnh kiểm chung', defect: inspection.remark || '' });
                }}
                style={styles.photoWrap}
              >
                {failedPhotos[photo.fileKey] ? <Text style={styles.photoFallback}>Không tải được ảnh kiểm tra.</Text> : (
                  <AuthImage
                    accessibilityLabel="Ảnh kiểm chung"
                    path={photo.url}
                    token={token}
                    onError={() => setFailedPhotos((current) => ({ ...current, [photo.fileKey]: true }))}
                    resizeMode="cover"
                    style={styles.photo}
                  />
                )}
                <Text style={styles.photoCaption}>Chạm ảnh để phóng to</Text>
              </Pressable>
            ))}
          </View>
        </Section> : null}

            {passingCriteria.length > 0 ? <Section title={`Tiêu chí Đạt (${passingCriteria.length})`}>
          {passingCriteria.map((criterion) => (
            <View key={criterion.criterionId} style={styles.passingCriterion}>
                <Text style={styles.passingText}>Đạt · {criterion.content}</Text>
            </View>
          ))}
        </Section> : null}

          {detail.linkedIssues.length > 0 ? <Section title={`Vướng mắc liên quan (${detail.linkedIssues.length})`}>
          {detail.linkedIssues.map((issue) => <Text key={issue.id} style={styles.body}>{issue.content}</Text>)}
        </Section> : null}

          {isBeforePoint ? <View style={styles.infoCard}>
            <Text style={styles.infoTitle}>Mốc trước thi công</Text>
            <Text style={styles.helper}>Sau khi xử lý, hãy gửi lại yêu cầu kiểm mốc. Mốc trước thi công không dùng bước Đã khắc phục.</Text>
            <Text style={styles.meta}>Trạng thái Công việc: {TASK_STATUS_LABEL[task.status]}</Text>
          {point.waitingRequest ? <Text style={styles.waitingText}>
            {INSPECTION_REQUEST_STATUS_LABEL[point.waitingRequest.status]} · {fmtDateTime(point.waitingRequest.queuedAt)}
            {point.waitingRequest.note ? `\nGhi chú: ${point.waitingRequest.note}` : ''}
          </Text> : null}
          </View> : null}
          {!connected && !isBeforePoint ? <Text style={styles.offlineHint}>Đang mất kết nối. Báo cáo sẽ được lưu trên thiết bị và tự gửi khi có mạng.</Text> : null}
      </ScrollView>

        {isBeforePoint && requestAction || canCreateIssue || reportFixedAction ? <View style={styles.bottomBar}>
          {canCreateIssue ? <Button
            kind="secondary"
            label="Ghi vướng mắc hoặc phản ánh"
            onPress={() => router.push(`/m/tasks/${task.id}/issue-new?inspectionId=${inspection.id}` as never)}
          /> : null}
            {!isBeforePoint && reportFixedAction ? <Button
              label={reportFixedAction.label}
              disabled={!reportFixedAction.enabled || reportingFixed}
              onPress={() => setReportFixedVisible(true)}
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

        <ConfirmDialog
          visible={reportFixedVisible}
          title={`Báo Đã khắc phục ${task.code}?`}
          message={`Công việc “${task.name}” sẽ trở về Thi công xong. QC sẽ nhận yêu cầu kiểm lại các mốc sau thi công chưa đạt.`}
          noteLabel="Ghi chú khắc phục (không bắt buộc)"
          notePlaceholder="Nhập ghi chú, tối đa 255 ký tự"
          noteMaxLength={255}
          confirmLabel={reportFixedAction?.label ?? 'Xác nhận'}
          onCancel={() => setReportFixedVisible(false)}
          onConfirm={(note) => void reportIssueFixed(note)}
        />

        <Modal transparent visible={selectedPhoto !== null} animationType="fade" onRequestClose={() => setSelectedPhoto(null)}>
          <View style={styles.lightbox}>
            <View style={styles.lightboxHeader}>
              <Text numberOfLines={1} style={styles.lightboxTitle}>Ảnh kiểm · {task.code}</Text>
              <Pressable accessibilityRole="button" accessibilityLabel="Đóng ảnh" onPress={() => setSelectedPhoto(null)} style={styles.lightboxClose}>
                <Text style={styles.lightboxCloseText}>×</Text>
              </Pressable>
            </View>
            {selectedPhoto ? <View style={styles.lightboxBody}>
              {lightboxFailed ? <Text style={styles.lightboxFallback}>Không tải được ảnh kiểm tra.</Text> : <AuthImage
                accessibilityLabel={`Ảnh kiểm tra ${selectedPhoto.criterion}`}
                path={selectedPhoto.url}
                token={token}
                onError={() => setLightboxFailed(true)}
                resizeMode="contain"
                style={styles.lightboxImage}
              />}
              <Text style={styles.lightboxCriterion}>{selectedPhoto.criterion}</Text>
              <Text style={styles.lightboxDefect}>{selectedPhoto.defect}</Text>
              <Text style={styles.lightboxMeta}>{fmtDateTime(selectedPhoto.takenAt)} · {inspection.inspectorName}</Text>
              <Text style={styles.lightboxMeta}>Ảnh kiểm tra được lưu cùng kết quả, không chỉnh sửa.</Text>
            </View> : null}
            <View style={styles.lightboxFooter}>
              <Button kind="secondary" label="Đóng" onPress={() => setSelectedPhoto(null)} />
            </View>
          </View>
        </Modal>
    </View>
  );
}

function Section({ title, tone = 'default', children }: { title: string; tone?: 'default' | 'red'; children: React.ReactNode }) {
  return <View style={[styles.section, tone === 'red' && styles.failedSection]}>
    <View style={styles.sectionHeading}>
      <Text style={styles.sectionTitle}>{title}</Text>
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
  back: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  backText: { color: color.primary, fontFamily: font.family, fontSize: 28, lineHeight: 32 },
  headerText: { flex: 1, minWidth: 0 },
  headerTitle: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '600' },
  headerSubtitle: { color: color.textMuted, fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  scroll: { flex: 1 },
  content: { gap: 12, padding: 16, paddingBottom: 24 },
  resultCard: { gap: 10, padding: 16, borderRadius: 12, backgroundColor: color.bg },
  resultHeading: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  resultCopy: { flex: 1, gap: 2 },
  pointName: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '700' },
  meta: { color: color.textMuted, fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  divider: { height: 1, backgroundColor: color.border, marginVertical: 2 },
  infoRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 16 },
  infoLabel: { color: color.textMuted, fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  infoValue: { flex: 1, color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24, textAlign: 'right' },
  section: { gap: 10, padding: 16, borderRadius: 12, backgroundColor: color.bg },
  failedSection: { borderLeftWidth: 3, borderLeftColor: '#DC2626' },
  sectionHeading: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  sectionTitle: { flex: 1, color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 22, fontWeight: '700' },
  criterionCard: { gap: 8, padding: 12, borderWidth: 1, borderColor: '#FECACA', borderRadius: 8, backgroundColor: '#FFFAFA' },
  criterionHeading: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  criterionTitle: { flex: 1, color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '600' },
  defectLabel: { color: '#991B1B', fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '700' },
  body: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  photoRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 4 },
  photoWrap: { width: 120, gap: 4 },
  photo: { width: 120, height: 90, borderRadius: 8, backgroundColor: color.bgMuted },
  photoFallback: { width: 120, height: 90, borderRadius: 8, color: color.textMuted, backgroundColor: color.bgMuted, textAlign: 'center', textAlignVertical: 'center', fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  photoCaption: { color: color.textMuted, fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  passingCriterion: { paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: color.border },
  passingText: { color: '#166534', fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  infoCard: { gap: 7, padding: 14, borderRadius: 10, backgroundColor: '#EFF6FF' },
  infoTitle: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 22, fontWeight: '700' },
  helper: { color: color.textMuted, fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  waitingText: { color: color.primary, fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '600' },
  offlineHint: { padding: 12, borderRadius: 8, color: '#854D0E', backgroundColor: '#FEF3C7', fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  bottomBar: { gap: 8, paddingHorizontal: 16, paddingTop: 10, paddingBottom: 12, borderTopWidth: 1, borderColor: color.border, backgroundColor: color.bg },
  lightbox: { flex: 1, backgroundColor: color.bgMuted },
  lightboxHeader: { minHeight: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingHorizontal: 16, backgroundColor: color.bg },
  lightboxTitle: { flex: 1, color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '600' },
  lightboxClose: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  lightboxCloseText: { color: color.text, fontFamily: font.family, fontSize: 28, lineHeight: 32 },
  lightboxBody: { flex: 1, justifyContent: 'center', gap: 8, padding: 16 },
  lightboxImage: { width: '100%', aspectRatio: 4 / 3, maxHeight: '60%', borderRadius: 8, backgroundColor: '#111827' },
  lightboxFallback: { width: '100%', aspectRatio: 4 / 3, color: color.textMuted, backgroundColor: color.bg, textAlign: 'center', textAlignVertical: 'center', fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  lightboxCriterion: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 22, fontWeight: '700' },
  lightboxDefect: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '700' },
  lightboxMeta: { color: color.textMuted, fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  lightboxFooter: { padding: 16, borderTopWidth: 1, borderColor: color.border, backgroundColor: color.bg },
  error: { padding: 16, color: '#991B1B', fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  state: { padding: 16, color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24 },
});
