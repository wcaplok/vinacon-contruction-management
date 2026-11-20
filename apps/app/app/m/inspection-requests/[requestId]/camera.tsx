// MH-M15 Chụp ảnh kiểm
import { useEffect, useRef, useState } from 'react';
import * as Crypto from 'expo-crypto';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { Directory, File, Paths } from 'expo-file-system';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import { router, useLocalSearchParams } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { ActivityIndicator, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { SCREENS } from '@vinacon/shared';
import { useSession } from '../../../../src/session';
import { readInspectionDraft, saveInspectionDraft, type InspectionDraft } from '../../../../src/offline/inspection-draft';
import { SelectField } from '../../../../src/ui/SelectField';
import { Button } from '../../../../src/ui/Button';
import { color, font } from '../../../../src/ui/theme';

export const SCREEN = SCREENS.find((screen) => screen.code === 'MH-M15')!;

const cachedRequestSchema = z.object({
  criteria: z.array(z.object({ criterionId: z.number(), content: z.string() })),
});

export default function InspectionCameraScreen() {
  const { requestId: rawRequestId, criterionId: rawCriterionId } = useLocalSearchParams<{ requestId: string; criterionId?: string | string[] }>();
  const requestId = Number(rawRequestId);
  const validRequestId = Number.isSafeInteger(requestId) && requestId > 0;
  const criterionIdValue = Array.isArray(rawCriterionId) ? rawCriterionId[0] : rawCriterionId;
  const requestedCriterionId = Number(criterionIdValue);
  const { me } = useSession();
  const accountId = me?.accountId;
  const queryClient = useQueryClient();
  const cachedRequest = cachedRequestSchema.safeParse(queryClient.getQueryData(['INSPECTION_REQUEST', { requestId }]));
  const criteria = cachedRequest.success ? cachedRequest.data.criteria : [];
  const [permission, requestPermission] = useCameraPermissions();
  const [cameraReady, setCameraReady] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [target, setTarget] = useState('CONCLUSION');
  const [draft, setDraft] = useState<InspectionDraft | null>(null);
  const cameraRef = useRef<CameraView>(null);

  useEffect(() => {
    if (criteria.some((item) => item.criterionId === requestedCriterionId)) setTarget(String(requestedCriterionId));
  }, [requestedCriterionId, criteria]);

  useEffect(() => {
    if (accountId === undefined) return;
    let active = true;
    void readInspectionDraft(accountId, requestId).then((stored) => {
      if (active) setDraft(stored ?? { requestId, criteria: {}, remark: '', photos: [], updatedAt: new Date().toISOString() });
    });
    return () => { active = false; };
  }, [accountId, requestId]);

  async function takePhoto(): Promise<void> {
    if (accountId === undefined || !cameraRef.current || !cameraReady || saving || !draft || !validRequestId) return;
    setSaving(true);
    setErrorMessage(null);
    try {
      const picture = await cameraRef.current.takePictureAsync({ quality: 0.85 });
      if (!picture) throw new Error('Camera chưa trả về ảnh.');
      const uri = await compressPhoto(picture.uri, picture.width, picture.height);
      const clientUuid = Crypto.randomUUID();
      const directory = new Directory(Paths.document, 'inspection-outbox');
      if (!directory.exists) directory.create({ idempotent: true, intermediates: true });
      const permanentFile = new File(directory, `${clientUuid}.jpg`);
      const temporaryFile = new File(uri);
      await temporaryFile.copy(permanentFile);
      if (temporaryFile.exists) temporaryFile.delete();
      const originalFile = new File(picture.uri);
      if (picture.uri !== uri && originalFile.exists) originalFile.delete();
      const photo = {
        clientUuid,
        localUri: permanentFile.uri,
        ...(target === 'CONCLUSION' ? {} : { criterionId: Number(target) }),
        takenAt: new Date().toISOString(),
      };
      const next = { ...draft, photos: [...draft.photos, photo], updatedAt: new Date().toISOString() };
      setDraft(next);
      await saveInspectionDraft(accountId, next);
    } catch (cause) {
      setErrorMessage(cause instanceof Error ? cause.message : 'Không lưu được ảnh kiểm.');
    } finally {
      setSaving(false);
    }
  }

  if (!SCREEN || !validRequestId) return <Text style={styles.state}>Không tìm thấy yêu cầu kiểm.</Text>;
  if (me?.channel !== 'MOBILE' || !me.projects.some((project) => project.roles.includes('QC')
    && project.id === Number(queryClient.getQueryData<{ task?: { projectId?: number } }>(['INSPECTION_REQUEST', { requestId }])?.task?.projectId))) {
    return <Text style={styles.state}>Màn hình này dành cho QC trên Mobile.</Text>;
  }

  if (permission === null) return <ActivityIndicator style={styles.state} color={color.primary} />;
  if (!permission.granted) return (
    <View style={styles.permissionPage}>
      <Text style={styles.headerTitle}>Chụp ảnh kiểm</Text>
      <Text style={styles.helper}>Cần cho phép camera để ghi ảnh hiện trường trực tiếp.</Text>
      <Button label="Cho phép camera" onPress={() => void requestPermission()} />
      <Button kind="secondary" label="Quay lại" onPress={() => router.back()} />
    </View>
  );

  const targetOptions = [
    { value: 'CONCLUSION', label: 'Kết luận chung' },
    ...criteria.map((item) => ({ value: String(item.criterionId), label: item.content })),
  ];
  const selectedPhotoCount = draft?.photos.length ?? 0;

  return (
    <View style={styles.page}>
      <View style={styles.header}>
        <Pressable accessibilityRole="button" accessibilityLabel="Quay lại" onPress={() => router.back()} style={styles.back}>
          <Text style={styles.backIcon}>‹</Text>
        </Pressable>
        <Text style={styles.headerTitle}>Chụp ảnh kiểm</Text>
        <View style={styles.headerSpacer} />
      </View>
      <View style={styles.preview}>
        <CameraView ref={cameraRef} style={StyleSheet.absoluteFill} facing="back" onCameraReady={() => setCameraReady(true)} onMountError={() => setErrorMessage('Không mở được camera trên thiết bị này.')} />
        {!cameraReady ? <View style={styles.previewLoading}><ActivityIndicator color="#FFFFFF" /><Text style={styles.previewText}>Đang mở camera…</Text></View> : null}
      </View>
      <View style={styles.controls}>
        <SelectField label="Gắn vào" required value={target} options={targetOptions} onChange={setTarget} />
        {draft?.photos.length ? <View style={styles.thumbnailRow}>
          {draft.photos.slice(-4).map((photo) => <Image key={photo.clientUuid} source={{ uri: photo.localUri }} style={styles.thumbnail} />)}
          <Text style={styles.countLabel}>{draft.photos.length} ảnh đã chụp</Text>
        </View> : <Text style={styles.helper}>Ảnh tự ghi thời điểm chụp và người chụp.</Text>}
        <Text style={styles.caption}>Ảnh được giữ trên thiết bị khi mất kết nối và tải cùng kết quả kiểm.</Text>
      </View>
      {errorMessage ? <Text accessibilityRole="alert" style={styles.error}>{errorMessage}</Text> : null}
      <View style={styles.footer}>
        <Button kind="secondary" label={`Xong (${selectedPhotoCount} ảnh)`} onPress={() => router.back()} style={styles.doneButton} />
        <Pressable accessibilityRole="button" accessibilityLabel="Chụp ảnh" disabled={!cameraReady || saving || !draft}
          onPress={() => void takePhoto()} style={[styles.captureButton, (!cameraReady || saving || !draft) && styles.shutterDisabled]}>
          <View style={styles.shutterInner} />
          <Text style={styles.captureText}>Chụp</Text>
        </Pressable>
      </View>
      {saving ? <View style={styles.busy}><ActivityIndicator color={color.primary} /><Text style={styles.busyText}>Đang lưu ảnh…</Text></View> : null}
    </View>
  );
}

async function compressPhoto(uri: string, sourceWidth: number, sourceHeight: number): Promise<string> {
  const originalLongEdge = Math.max(sourceWidth, sourceHeight);
  const maxEdges = [1600, 1400, 1200, 1000];
  const qualities = [0.82, 0.68, 0.54, 0.42];
  for (const maxEdge of maxEdges) {
    const scale = Math.min(1, maxEdge / originalLongEdge);
    const actions = scale < 1 ? [{ resize: { width: Math.round(sourceWidth * scale), height: Math.round(sourceHeight * scale) } }] : [];
    for (const compress of qualities) {
      const result = await manipulateAsync(uri, actions, { compress, format: SaveFormat.JPEG });
      const output = new File(result.uri);
      if (output.size > 0 && output.size <= 1_000_000) return result.uri;
      if (output.exists) output.delete();
    }
  }
  throw new Error('Ảnh vượt quá giới hạn 1 MB, vui lòng chụp lại.');
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#111827' },
  header: { height: 56, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, backgroundColor: color.bg },
  back: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  backIcon: { color: color.primary, fontSize: 32, lineHeight: 36 },
  headerTitle: { flex: 1, color: color.text, fontFamily: font.family, fontSize: 18, lineHeight: 24, fontWeight: '700' },
  headerSpacer: { width: 40 },
  preview: { height: 380, backgroundColor: '#1F2937', overflow: 'hidden' },
  previewLoading: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', gap: 10, backgroundColor: 'rgba(17,24,39,0.35)' },
  previewText: { color: '#FFFFFF', fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  controls: { flex: 1, gap: 12, padding: 16, backgroundColor: color.bgMuted },
  helper: { color: color.textMuted, fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  caption: { color: color.textMuted, fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  thumbnailRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  thumbnail: { width: 48, height: 48, borderRadius: 6, backgroundColor: '#E5E7EB' },
  countLabel: { flex: 1, color: color.textMuted, fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  footer: { minHeight: 84, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 18, paddingHorizontal: 16, paddingVertical: 12, backgroundColor: color.bg },
  doneButton: { flex: 1 },
  captureButton: { width: 122, minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderRadius: 8, backgroundColor: color.primary },
  shutterInner: { width: 20, height: 20, borderRadius: 10, backgroundColor: color.bg },
  captureText: { color: color.bg, fontFamily: font.family, fontSize: 16, lineHeight: 22, fontWeight: '700' },
  shutterDisabled: { opacity: 0.45 },
  permissionPage: { flex: 1, justifyContent: 'center', gap: 16, padding: 24, backgroundColor: color.bgMuted },
  state: { flex: 1, padding: 24, color: color.textMuted, fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  error: { color: '#FEE2E2', backgroundColor: '#991B1B', fontFamily: font.family, fontSize: 16, lineHeight: 24, padding: 8 },
  busy: { position: 'absolute', top: '50%', alignSelf: 'center', flexDirection: 'row', gap: 8, alignItems: 'center', backgroundColor: color.bg, padding: 12, borderRadius: 8 },
  busyText: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24 },
});
