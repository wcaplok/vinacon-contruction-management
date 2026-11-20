// MH-M14 Thực hiện kiểm
import { useCallback, useEffect, useRef, useState } from 'react';
import * as Crypto from 'expo-crypto';
import { useFocusEffect, router, useLocalSearchParams } from 'expo-router';
import { useNetInfo } from '@react-native-community/netinfo';
import { useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import {
  COMMANDS,
  CONCLUSION_LABEL,
  INSPECTION_REQUEST_TYPE_LABEL,
  INSPECTION_REQUEST_TYPES,
  POINT_TIMING_LABEL,
  POINT_TIMINGS,
  SCREENS,
  TASK_STATUSES,
} from '@vinacon/shared';
import { Alert, Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { fmtDateTime } from '../../../../src/format';
import { useSession } from '../../../../src/session';
import { enqueueOutboxItem, readOutbox } from '../../../../src/offline/queue';
import { flushOutbox } from '../../../../src/offline/sync';
import { readInspectionDraft, saveInspectionDraft, type InspectionDraft, type InspectionPhotoDraft } from '../../../../src/offline/inspection-draft';
import { NetworkStrip } from '../../../../src/ui/NetworkStrip';
import { Button } from '../../../../src/ui/Button';
import { Field } from '../../../../src/ui/Field';
import { ConfirmDialog } from '../../../../src/ui/ConfirmDialog';
import { color, font } from '../../../../src/ui/theme';
import { AuthImage } from '../../../../src/ui/AuthImage';
import { InspectionPhotoViewer, type InspectionPhotoEntry } from '../../../../src/ui/InspectionPhotoViewer';
import { useQ } from '../../../../src/api/hooks';

export const SCREEN = SCREENS.find((screen) => screen.code === 'MH-M14')!;

const inspectionRequestSchema = z.object({
  request: z.object({
    id: z.number(), taskId: z.number(), requestType: z.enum(INSPECTION_REQUEST_TYPES),
    isSupplementary: z.boolean(), status: z.string(), queuedAt: z.string(), note: z.string().nullable(),
  }),
  task: z.object({
    id: z.number(), code: z.string(), name: z.string(), status: z.enum(TASK_STATUSES),
    projectId: z.number(), projectName: z.string(), areaId: z.number(), areaCode: z.string(), areaName: z.string(),
    crewCode: z.string().nullable(), crewName: z.string().nullable(), catalogVersionId: z.number(),
    catalogVersionNo: z.number(), workTypeCode: z.string(), workTypeName: z.string(),
  }),
  point: z.object({ id: z.number(), name: z.string(), timing: z.enum(POINT_TIMINGS) }),
  criteria: z.array(z.object({ criterionId: z.number(), content: z.string(), methodTolerance: z.string().nullable() })),
  previousInspection: z.object({
    id: z.number(), conclusion: z.enum(['PASS', 'FAIL']), inspectorName: z.string(), recordedAt: z.string(), remark: z.string().nullable(),
    criteria: z.array(z.object({ criterionId: z.number(), content: z.string(), result: z.enum(['PASS', 'FAIL']), defectDescription: z.string().nullable() })),
    photos: z.array(z.object({ fileKey: z.string(), url: z.string(), criterionId: z.number().nullable(), takenAt: z.string() })),
  }).nullable(),
  fixNote: z.string().nullable(),
});

type InspectionRequest = z.infer<typeof inspectionRequestSchema>;
const emptyDraft = (requestId: number): InspectionDraft => ({ requestId, criteria: {}, remark: '', photos: [], updatedAt: new Date().toISOString() });

export default function InspectionRequestScreen() {
  const { requestId: rawRequestId } = useLocalSearchParams<{ requestId: string }>();
  const requestId = Number(rawRequestId);
  const validRequestId = Number.isSafeInteger(requestId) && requestId > 0;
  const { me, token } = useSession();
  const accountId = me?.accountId;
  const queryClient = useQueryClient();
  const netInfo = useNetInfo();
  const connected = netInfo.isConnected !== false && netInfo.isInternetReachable !== false;
  const query = useQ('INSPECTION_REQUEST', { requestId }, { enabled: validRequestId && me?.channel === 'MOBILE', retry: false });
  const liveDetail = inspectionRequestSchema.safeParse(query.data);
  const [draft, setDraft] = useState<InspectionDraft>(emptyDraft(requestId));
  const draftRef = useRef(draft);
  const [draftLoaded, setDraftLoaded] = useState(false);
  const [confirmVisible, setConfirmVisible] = useState(false);
  const [saving, setSaving] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [viewer, setViewer] = useState<{ photos: InspectionPhotoEntry[]; index: number } | null>(null);
  const [failedPhotos, setFailedPhotos] = useState<Record<string, boolean>>({});

  useEffect(() => { draftRef.current = draft; }, [draft]);

  useFocusEffect(useCallback(() => {
    if (accountId === undefined) return;
    let active = true;
    setDraftLoaded(false);
    void readInspectionDraft(accountId, requestId).then((stored) => {
      if (!active) return;
      const next = stored ?? emptyDraft(requestId);
      draftRef.current = next;
      setDraft(next);
      setDraftLoaded(true);
    });
    return () => { active = false; };
  }, [accountId, requestId]));

  useEffect(() => {
    if (accountId === undefined || !draftLoaded || !liveDetail.success) return;
    const current = draftRef.current;
    const next = { ...current, cachedDetail: liveDetail.data };
    draftRef.current = next;
    setDraft(next);
    void saveInspectionDraft(accountId, next);
  }, [accountId, draftLoaded, query.data]);

  const cachedDetail = inspectionRequestSchema.safeParse(draft.cachedDetail);
  const detail: InspectionRequest | null = liveDetail.success ? liveDetail.data : cachedDetail.success ? cachedDetail.data : null;

  function updateDraft(update: (current: InspectionDraft) => InspectionDraft): void {
    if (accountId === undefined) return;
    const next = update(draftRef.current);
    draftRef.current = next;
    setDraft(next);
    void saveInspectionDraft(accountId, next).catch(() => setErrorMessage('Không lưu được nháp trên thiết bị.'));
    setStatusMessage(null);
  }

  async function saveDraft(): Promise<void> {
    if (accountId === undefined) return;
    const next = { ...draftRef.current, ...(detail ? { cachedDetail: detail } : {}), updatedAt: new Date().toISOString() };
    try {
      draftRef.current = next;
      setDraft(next);
      await saveInspectionDraft(accountId, next);
      setStatusMessage('Đã lưu nháp trên thiết bị.');
      setErrorMessage(null);
    } catch {
      setErrorMessage('Không lưu được nháp trên thiết bị.');
    }
  }

  async function openCamera(criterionId?: number): Promise<void> {
    if (!detail) return;
    await saveDraft();
    const suffix = criterionId === undefined ? '' : `?criterionId=${criterionId}`;
    router.push(`/m/inspection-requests/${requestId}/camera${suffix}` as never);
  }

  async function removePhoto(photo: InspectionPhotoDraft): Promise<void> {
    updateDraft((current) => ({ ...current, photos: current.photos.filter((item) => item.clientUuid !== photo.clientUuid) }));
    try {
      const { File } = await import('expo-file-system');
      const localFile = new File(photo.localUri);
      if (localFile.exists) localFile.delete();
    } catch {
      setErrorMessage('Không xóa được ảnh nháp khỏi thiết bị.');
    }
  }

  const answered = detail?.criteria.every((criterion) => Boolean(draft.criteria[criterion.criterionId]?.result)) ?? false;
  const hasFail = detail?.criteria.some((criterion) => draft.criteria[criterion.criterionId]?.result === 'FAIL') ?? false;
  const missingDescription = detail?.criteria.some((criterion) => {
    const row = draft.criteria[criterion.criterionId];
    return row?.result === 'FAIL' && !row.defectDescription.trim();
  }) ?? false;
  const conclusion = detail && answered ? (hasFail ? 'FAIL' : 'PASS') : null;
  const validToSubmit = Boolean(detail && answered && !missingDescription && (!hasFail || draft.photos.length > 0));
  const passCount = detail?.criteria.filter((criterion) => draft.criteria[criterion.criterionId]?.result === 'PASS').length ?? 0;
  const failCount = detail?.criteria.filter((criterion) => draft.criteria[criterion.criterionId]?.result === 'FAIL').length ?? 0;

  async function submit(): Promise<void> {
    if (!detail || !me || !conclusion || !validToSubmit || saving) return;
    setSaving(true);
    setErrorMessage(null);
    const deviceTime = new Date().toISOString();
    const clientUuid = Crypto.randomUUID();
    try {
      const input = COMMANDS.INSPECTION_RECORD.input.parse({
        requestId,
        conclusion,
        remark: draft.remark,
        criteria: detail.criteria.map((criterion) => {
          const result = draft.criteria[criterion.criterionId]!;
          return {
            criterionId: criterion.criterionId,
            result: result.result,
            ...(result.result === 'FAIL' ? { defectDescription: result.defectDescription.trim() } : {}),
          };
        }),
        photos: [],
        clientUuid,
        deviceTime,
      });
      await enqueueOutboxItem({
        id: clientUuid,
        accountId: me.accountId,
        command: 'INSPECTION_RECORD',
        input: input as Record<string, unknown>,
        photos: draft.photos,
        createdAt: deviceTime,
        status: 'PENDING',
        attempts: 0,
        label: `Ghi kết quả kiểm · ${detail.task.code}`,
      });
      if (connected) {
        await flushOutbox(me.accountId, token);
        await queryClient.invalidateQueries({ queryKey: ['INSPECTION_QUEUE'] });
      }
      const remaining = (await readOutbox(me.accountId)).find((item) => item.id === clientUuid);
      if (!connected) {
        Alert.alert('Đã lưu để đồng bộ', 'Kết quả và ảnh được giữ trên thiết bị, sẽ tự gửi khi có mạng.');
      } else if (!remaining) {
        Alert.alert('Đã ghi kết quả', `Kết luận ${CONCLUSION_LABEL[conclusion]} đã được gửi.`);
      } else if (remaining.status === 'NOT_APPLIED') {
        Alert.alert('Đã lưu nhưng chưa áp dụng', remaining.lastError ?? 'Kết quả đã được lưu để tra cứu.');
      } else if (remaining.status === 'FAILED') {
        setErrorMessage(remaining.lastError ?? 'Không ghi được kết quả. Nháp vẫn còn trên thiết bị.');
        setSaving(false);
        return;
      } else {
        Alert.alert('Đã xếp hàng gửi', 'Kết quả sẽ tiếp tục đồng bộ khi kết nối ổn định.');
      }
      setConfirmVisible(false);
      router.back();
    } catch (cause) {
      setErrorMessage(cause instanceof Error ? cause.message : 'Không ghi được kết quả kiểm.');
    } finally {
      setSaving(false);
    }
  }

  if (!SCREEN || !validRequestId) return <Text style={styles.state}>Không tìm thấy yêu cầu kiểm.</Text>;
  if (!draftLoaded && query.isLoading) return <Text style={styles.state}>Đang tải yêu cầu kiểm…</Text>;
  if (!detail) return <Text accessibilityRole="alert" style={styles.state}>{query.error instanceof Error ? query.error.message : 'Không tải được yêu cầu kiểm. Mở lại khi có mạng để lưu dữ liệu mốc.'}</Text>;
  const projectRoles = me?.projects.find((project) => project.id === detail.task.projectId)?.roles ?? [];
  if (me?.channel !== 'MOBILE' || !projectRoles.includes('QC')) return <Text style={styles.state}>Màn hình này dành cho QC trên Mobile.</Text>;

  const typeLabel = detail.request.isSupplementary
    ? INSPECTION_REQUEST_TYPE_LABEL.SUPPLEMENTARY
    : INSPECTION_REQUEST_TYPE_LABEL[detail.request.requestType];
  const previousPhotos: InspectionPhotoEntry[] = (detail.previousInspection?.photos ?? []).map((photo) => {
    const criterion = photo.criterionId === null
      ? null
      : detail.previousInspection?.criteria.find((row) => row.criterionId === photo.criterionId) ?? null;
    return {
      fileKey: photo.fileKey,
      url: photo.url,
      takenAt: photo.takenAt,
      criterion: criterion ? criterion.content : 'Ảnh kiểm chung',
      defect: criterion ? criterion.defectDescription : detail.previousInspection?.remark ?? null,
    };
  });
  const statusEffect = conclusion === 'FAIL' && detail.point.timing === 'AFTER'
    ? 'Công việc sẽ chuyển sang Yêu cầu làm lại.'
    : conclusion === 'PASS' && detail.point.timing === 'BEFORE'
      ? 'Mốc trước thi công Đạt; Tổ trưởng có thể bắt đầu khi đủ điều kiện khác.'
      : conclusion === 'PASS' && detail.point.timing === 'AFTER'
        ? 'Hệ thống sẽ đối chiếu các mốc còn chờ trước khi chuyển trạng thái Công việc.'
        : 'Mốc trước thi công không làm thay đổi trạng thái Công việc.';

  return (
    <View style={styles.page}>
      <View style={styles.header}>
        <Pressable accessibilityRole="button" accessibilityLabel="Quay lại" onPress={() => router.back()} style={styles.back}>
          <Text style={styles.backIcon}>‹</Text>
        </Pressable>
        <View style={styles.headerText}>
          <Text numberOfLines={1} style={styles.headerTitle}>Thực hiện kiểm · {detail.task.code}</Text>
          <Text numberOfLines={1} style={styles.headerSubtitle}>{detail.task.projectName}</Text>
        </View>
      </View>
      <NetworkStrip />
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.taskCard}>
          <View style={styles.rowBetween}>
            <Text style={styles.taskCode}>{detail.task.code}</Text>
            <View style={styles.requestChip}><Text style={styles.requestChipText}>{typeLabel}</Text></View>
          </View>
          <Text style={styles.taskName}>{detail.task.name}</Text>
          <Text style={styles.meta}>{detail.task.areaCode} · {detail.task.areaName}</Text>
          <Text style={styles.meta}>Tổ {detail.task.crewCode ?? '—'}{detail.task.crewName ? ` · ${detail.task.crewName}` : ''}</Text>
          <View style={styles.divider} />
          <Text style={styles.pointName}>{detail.point.name}</Text>
          <Text style={styles.meta}>{POINT_TIMING_LABEL[detail.point.timing]}</Text>
          <Text style={styles.catalog}>Tiêu chí theo danh mục {detail.task.workTypeCode} · phiên bản {detail.task.catalogVersionNo}</Text>
          {detail.request.isSupplementary && detail.request.note ? <Text style={styles.meta}>{detail.request.note}</Text> : null}
          <Text style={styles.notice}>Kết quả tự kiểm nội bộ của nhà thầu, không thay cho nghiệm thu.</Text>
          <Button kind="secondary" size="compact" label="Hiện trường chưa sẵn sàng · Ghi vướng mắc" onPress={() => {
            // Cần xác thực khi khảo sát thực tế: CSDL chưa liên kết vướng mắc với inspection_request trước lần kiểm; màn này chỉ lưu liên kết Công việc.
            router.push(`/m/tasks/${detail.task.id}/issue-new?defaultLevel=CREW&inspectionPointId=${detail.point.id}` as never);
          }} />
        </View>

        {detail.previousInspection ? <View style={styles.previousCard}>
          <Text style={styles.sectionTitle}>Đối chiếu lần kiểm trước</Text>
          <Text style={styles.previousMeta}>{detail.previousInspection.inspectorName} · {fmtDateTime(detail.previousInspection.recordedAt)}</Text>
          <Text style={styles.failLabel}>Kết luận: {CONCLUSION_LABEL[detail.previousInspection.conclusion]}</Text>
          {detail.previousInspection.criteria.filter((row) => row.result === 'FAIL').map((row) => (
            <View key={row.criterionId} style={styles.previousFailure}>
              <Text style={styles.previousCriterion}>{row.content}</Text>
              <Text style={styles.previousDescription}>{row.defectDescription ?? 'Chưa có mô tả lỗi'}</Text>
            </View>
          ))}
          {previousPhotos.length > 0 ? <ScrollView horizontal contentContainerStyle={styles.photoRow}>
            {previousPhotos.map((photo, index) => (
              <Pressable
                key={photo.fileKey}
                accessibilityRole="button"
                accessibilityLabel={`Mở ảnh kiểm ${index + 1} của lần kiểm trước`}
                onPress={() => setViewer({ photos: previousPhotos, index })}
                style={styles.photoItem}
              >
                {failedPhotos[photo.fileKey] ? <Text style={styles.photoFallback}>Không tải được ảnh kiểm.</Text> : <AuthImage
                  path={photo.url}
                  token={token}
                  style={styles.previousImage}
                  onError={() => setFailedPhotos((current) => ({ ...current, [photo.fileKey]: true }))}
                />}
                <Text style={styles.photoTime}>{fmtDateTime(photo.takenAt)}</Text>
                <Text style={styles.photoOpen}>Xem ảnh lớn</Text>
              </Pressable>
            ))}
          </ScrollView> : null}
          {detail.previousInspection.remark ? <Text style={styles.previousDescription}>Nhận xét: {detail.previousInspection.remark}</Text> : null}
          {detail.fixNote ? <View style={styles.fixNote}><Text style={styles.fixTitle}>Ghi chú khắc phục của Tổ trưởng</Text><Text style={styles.fixText}>{detail.fixNote}</Text></View> : null}
        </View> : null}

        <View style={styles.criteriaHeading}>
          <Text style={styles.sectionTitle}>Tiêu chí kiểm ({detail.criteria.length})</Text>
          <Text style={styles.smallHint}>Chấm đủ từng tiêu chí</Text>
        </View>
        {detail.criteria.map((criterion, index) => {
          const value = draft.criteria[criterion.criterionId] ?? { defectDescription: '' };
          const failMissing = value.result === 'FAIL' && !value.defectDescription.trim();
          const criterionPhotos = draft.photos.filter((photo) => photo.criterionId === criterion.criterionId);
          return (
            <View key={criterion.criterionId} style={styles.criterionCard}>
              <View style={styles.criterionTitleRow}>
                <View style={styles.number}><Text style={styles.numberText}>{index + 1}</Text></View>
                <View style={styles.criterionTextWrap}>
                  <Text style={styles.criterionTitle}>{criterion.content}</Text>
                  {criterion.methodTolerance ? <Text style={styles.method}>{criterion.methodTolerance}</Text> : null}
                </View>
              </View>
              <View style={styles.choices}>
                {(['PASS', 'FAIL'] as const).map((result) => {
                  const selected = value.result === result;
                  return <Pressable key={result} accessibilityRole="radio" accessibilityState={{ checked: selected }}
                    onPress={() => updateDraft((current) => ({ ...current, criteria: {
                      ...current.criteria,
                      [criterion.criterionId]: { result, defectDescription: result === 'FAIL' ? current.criteria[criterion.criterionId]?.defectDescription ?? '' : '' },
                    } }))}
                    style={[styles.choice, selected && (result === 'PASS' ? styles.passChoice : styles.failChoice)]}>
                    <Text style={[styles.choiceText, selected && styles.choiceTextSelected]}>{CONCLUSION_LABEL[result]}</Text>
                  </Pressable>;
                })}
              </View>
              {value.result === 'FAIL' ? <>
                <Field label="Mô tả lỗi" required value={value.defectDescription} maxLength={2000} multiline
                  placeholder="Mô tả lỗi tại tiêu chí này"
                  error={failMissing ? 'Nhập mô tả lỗi cho tiêu chí Không đạt.' : undefined}
                  onChangeText={(defectDescription) => updateDraft((current) => ({ ...current, criteria: {
                    ...current.criteria,
                    [criterion.criterionId]: { result: 'FAIL', defectDescription },
                  } }))}
                  style={styles.descriptionInput} textAlignVertical="top" />
                <Button kind="secondary" size="compact" label="+ Chụp ảnh tiêu chí" onPress={() => void openCamera(criterion.criterionId)} />
                {criterionPhotos.length ? <ScrollView horizontal contentContainerStyle={styles.photoRow}>
                  {criterionPhotos.map((photo) => <DraftPhoto key={photo.clientUuid} photo={photo} onRemove={() => void removePhoto(photo)} />)}
                </ScrollView> : null}
              </> : null}
            </View>
          );
        })}

        <View style={styles.resultCard}>
          <Text style={styles.sectionTitle}>Ảnh kiểm</Text>
          <Text style={styles.smallHint}>Ảnh được chụp trực tiếp bằng camera trong ứng dụng.</Text>
          <Button kind="secondary" size="compact" label="+ Chụp ảnh" onPress={() => void openCamera()} />
          {draft.photos.filter((photo) => photo.criterionId === undefined).length ? <ScrollView horizontal contentContainerStyle={styles.photoRow}>
            {draft.photos.filter((photo) => photo.criterionId === undefined).map((photo) => <DraftPhoto key={photo.clientUuid} photo={photo} onRemove={() => void removePhoto(photo)} />)}
          </ScrollView> : null}
          <View style={styles.conclusionRow}>
            <Text style={styles.conclusionTitle}>Kết luận</Text>
            <View style={[styles.conclusionChip, conclusion === 'PASS' ? styles.passChip : conclusion === 'FAIL' ? styles.failChip : styles.incompleteChip]}>
              <Text style={[styles.conclusionText, conclusion === 'FAIL' && styles.failText]}>
                {conclusion ? CONCLUSION_LABEL[conclusion] : 'Chưa chấm đủ tiêu chí'}
              </Text>
            </View>
          </View>
          {hasFail && draft.photos.length === 0 ? <Text accessibilityRole="alert" style={styles.validation}>Kết luận Không đạt cần ít nhất một ảnh kiểm.</Text> : null}
          <Field label="Nhận xét" value={draft.remark} onChangeText={(remark) => updateDraft((current) => ({ ...current, remark }))}
            placeholder="Nhận xét thêm (không bắt buộc)" maxLength={4000} multiline style={styles.remarkInput} textAlignVertical="top" />
        </View>
        {statusMessage ? <Text style={styles.savedMessage}>{statusMessage}</Text> : null}
        {errorMessage ? <Text accessibilityRole="alert" style={styles.errorMessage}>{errorMessage}</Text> : null}
      </ScrollView>

      <View style={styles.footer}>
        <Button kind="secondary" label="Lưu nháp" onPress={() => void saveDraft()} style={styles.footerButton} />
        <Button kind={validToSubmit ? 'primary' : 'disabled'} label="Ghi kết quả" disabled={!validToSubmit || saving}
          onPress={() => setConfirmVisible(true)} style={styles.footerButton} />
      </View>
      <ConfirmDialog visible={confirmVisible} title="Xác nhận ghi kết quả"
        message={`${conclusion ? CONCLUSION_LABEL[conclusion] : 'Chưa có kết luận'} · ${passCount} tiêu chí Đạt, ${failCount} tiêu chí Không đạt · ${draft.photos.length} ảnh.\n\n${statusEffect}\nLần kiểm sau khi ghi không thể sửa hoặc xóa.`}
        confirmLabel={saving ? 'Đang gửi…' : 'Ghi kết quả'} onCancel={() => setConfirmVisible(false)} onConfirm={() => void submit()} />
      <InspectionPhotoViewer
        visible={viewer !== null}
        title={`Ảnh kiểm lần trước · ${detail.task.code}`}
        photos={viewer?.photos ?? []}
        initialIndex={viewer?.index ?? 0}
        inspectorName={detail.previousInspection?.inspectorName ?? 'Chưa có'}
        token={token}
        onClose={() => setViewer(null)}
      />
    </View>
  );
}

function DraftPhoto({ photo, onRemove }: { photo: InspectionPhotoDraft; onRemove(): void }) {
  return <View style={styles.photoItem}>
    <Image source={{ uri: photo.localUri }} style={styles.draftImage} />
    <Text style={styles.photoTime}>{fmtDateTime(photo.takenAt)}</Text>
    <Pressable accessibilityRole="button" accessibilityLabel="Xóa ảnh nháp" onPress={onRemove} style={styles.removePhoto}>
      <Text style={styles.removePhotoText}>Xóa</Text>
    </Pressable>
  </View>;
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: color.bgMuted },
  header: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, backgroundColor: color.bg, borderBottomWidth: 1, borderColor: color.border },
  back: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  backIcon: { color: color.primary, fontSize: 32, lineHeight: 36 },
  headerText: { flex: 1, gap: 1 },
  headerTitle: { color: color.text, fontFamily: font.family, fontSize: 18, lineHeight: 24, fontWeight: '600' },
  headerSubtitle: { color: color.textMuted, fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  content: { padding: 12, paddingBottom: 20, gap: 12 },
  taskCard: { backgroundColor: color.bg, borderRadius: 12, padding: 16, gap: 6, borderWidth: 1, borderColor: color.border },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  taskCode: { color: color.primary, fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '700' },
  requestChip: { borderRadius: 16, backgroundColor: color.primaryLight, paddingHorizontal: 10, paddingVertical: 4 },
  requestChipText: { color: '#1E40AF', fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '600' },
  taskName: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '600' },
  meta: { color: color.textMuted, fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  divider: { height: 1, backgroundColor: color.border, marginVertical: 4 },
  pointName: { color: color.text, fontFamily: font.family, fontSize: 18, lineHeight: 26, fontWeight: '700' },
  catalog: { color: '#374151', fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  notice: { color: '#1E40AF', backgroundColor: '#EFF6FF', borderRadius: 8, padding: 10, marginTop: 4, fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  previousCard: { backgroundColor: '#FFF7ED', borderColor: '#FED7AA', borderWidth: 1, borderRadius: 12, padding: 14, gap: 8 },
  sectionTitle: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '700' },
  previousMeta: { color: color.textMuted, fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  failLabel: { color: '#991B1B', fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '700' },
  previousFailure: { padding: 10, borderRadius: 8, backgroundColor: color.bg, gap: 3 },
  previousCriterion: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '600' },
  previousDescription: { color: color.textMuted, fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  fixNote: { backgroundColor: '#FEF3C7', borderRadius: 8, padding: 10, gap: 3 },
  fixTitle: { color: '#92400E', fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '700' },
  fixText: { color: '#78350F', fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  criteriaHeading: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', paddingHorizontal: 2 },
  smallHint: { color: color.textMuted, fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  criterionCard: { backgroundColor: color.bg, borderRadius: 12, borderWidth: 1, borderColor: color.border, padding: 14, gap: 12 },
  criterionTitleRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  number: { width: 28, height: 28, borderRadius: 14, backgroundColor: '#E5E7EB', alignItems: 'center', justifyContent: 'center' },
  numberText: { color: '#374151', fontFamily: font.family, fontSize: 16, fontWeight: '700' },
  criterionTextWrap: { flex: 1, gap: 4 },
  criterionTitle: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 23, fontWeight: '600' },
  method: { color: color.textMuted, fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  choices: { flexDirection: 'row', gap: 10 },
  choice: { flex: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: color.border, borderRadius: 8, backgroundColor: color.bg },
  passChoice: { borderColor: '#15803D', backgroundColor: '#DCFCE7' },
  failChoice: { borderColor: '#B91C1C', backgroundColor: '#FEE2E2' },
  choiceText: { color: color.textMuted, fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '600' },
  choiceTextSelected: { color: color.text },
  descriptionInput: { minHeight: 88 },
  photoRow: { flexDirection: 'row', gap: 10, paddingVertical: 4 },
  photoItem: { width: 112, gap: 4 },
  draftImage: { width: 112, height: 84, borderRadius: 8, backgroundColor: '#E5E7EB' },
  previousImage: { width: 112, height: 84, borderRadius: 8, backgroundColor: '#E5E7EB' },
  photoFallback: { width: 112, height: 84, borderRadius: 8, backgroundColor: '#E5E7EB', color: color.textMuted, fontFamily: font.family, fontSize: 16, lineHeight: 24, textAlign: 'center', textAlignVertical: 'center' },
  photoTime: { color: color.textMuted, fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  photoOpen: { color: color.primary, fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '600' },
  removePhoto: { alignSelf: 'flex-start', minHeight: 48, justifyContent: 'center', paddingHorizontal: 4 },
  removePhotoText: { color: '#B91C1C', fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '600' },
  resultCard: { backgroundColor: color.bg, borderRadius: 12, borderWidth: 1, borderColor: color.border, padding: 14, gap: 12 },
  conclusionRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, borderTopWidth: 1, borderColor: color.border, paddingTop: 12 },
  conclusionTitle: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 22, fontWeight: '700' },
  conclusionChip: { maxWidth: '65%', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 18 },
  passChip: { backgroundColor: '#DCFCE7' },
  failChip: { backgroundColor: '#FEE2E2' },
  incompleteChip: { backgroundColor: '#F3F4F6' },
  conclusionText: { color: '#166534', fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '700' },
  failText: { color: '#991B1B' },
  validation: { color: '#991B1B', fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  remarkInput: { minHeight: 80 },
  footer: { flexDirection: 'row', gap: 10, paddingHorizontal: 12, paddingTop: 10, paddingBottom: 12, backgroundColor: color.bg, borderTopWidth: 1, borderColor: color.border },
  footerButton: { flex: 1 },
  savedMessage: { color: '#166534', fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  errorMessage: { color: '#991B1B', fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  state: { padding: 24, color: color.textMuted, fontFamily: font.family, fontSize: 16, lineHeight: 24 },
});
