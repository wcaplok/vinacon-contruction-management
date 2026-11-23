import { useEffect, useMemo, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import * as Crypto from 'expo-crypto';
import NetInfo, { useNetInfo } from '@react-native-community/netinfo';
import { ActivityIndicator, Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { COMMANDS, PROGRESS_STEPS, PROGRESS_STEP_LABEL, SCREENS, taskCardSchema, taskDetailSchema, type TaskCardDto, type TaskDetailDto } from '@vinacon/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useQ } from '../../../../src/api/hooks';
import { useSession } from '../../../../src/session';
import { readOutbox, enqueueOutboxItem, subscribeOutbox } from '../../../../src/offline/queue';
import { flushOutbox } from '../../../../src/offline/sync';
import { fmtDate, fmtNumber, fmtQty } from '../../../../src/format';
import { Button } from '../../../../src/ui/Button';
import {
  calculateProgressQuantityPreview,
  parseProgressQuantityInput,
  sumPendingProgressQuantity,
  type ProgressQuantityPreview,
} from '../../../../src/ui/progress-quantity-preview';
import { color, font } from '../../../../src/ui/theme';

const SCREEN = SCREENS.find((screen) => screen.code === 'MH-M05');

export default function ProgressUpdateScreen() {
  const { taskId: rawTaskId } = useLocalSearchParams<{ taskId: string }>();
  const taskId = Number(rawTaskId);
  const validTaskId = Number.isSafeInteger(taskId) && taskId > 0;
  const netInfo = useNetInfo();
  const connected = netInfo.isConnected !== false && netInfo.isInternetReachable !== false;
  const { me, token } = useSession();
  const queryClient = useQueryClient();
  const taskQuery = useQ('TASK', { taskId }, { enabled: validTaskId && connected });
  const task = useMemo(() => {
    const detail = taskDetailSchema.safeParse(taskQuery.data);
    if (detail.success) return detail.data;
    const cachedDetail = taskDetailSchema.safeParse(queryClient.getQueryData(['TASK', { taskId }]));
    if (cachedDetail.success) return cachedDetail.data;
    const cards = queryClient.getQueriesData({ queryKey: ['MY_CREW_TASKS'] });
    for (const [, data] of cards) {
      const list = taskCardSchema.array().safeParse(data);
      if (list.success) {
        const found = list.data.find((item) => item.id === taskId);
        if (found) return found;
      }
    }
    return null;
  }, [queryClient, taskId, taskQuery.data]);
  const [step, setStep] = useState<(typeof PROGRESS_STEPS)[number]>(task?.progressStep ?? 'P25');
  const [quantity, setQuantity] = useState('');
  const [logContent, setLogContent] = useState('');
  const [workerCount, setWorkerCount] = useState('');
  const [pendingCount, setPendingCount] = useState(0);
  const [pendingProgressQuantity, setPendingProgressQuantity] = useState(0);
  const [saving, setSaving] = useState(false);
  const parsedQuantity = useMemo(() => parseProgressQuantityInput(quantity), [quantity]);
  const displayedCumulative = useMemo(() => {
    if (!task || task.plannedQuantity === null) return null;
    return calculateProgressQuantityPreview(task.cumulativeQuantity, pendingProgressQuantity, 0, task.plannedQuantity).cumulativeAfter;
  }, [pendingProgressQuantity, task]);
  const livePreview = useMemo(() => {
    if (!task || task.plannedQuantity === null || !parsedQuantity.validFormat
      || parsedQuantity.quantityToday === undefined || parsedQuantity.quantityToday <= 0) return null;
    return calculateProgressQuantityPreview(
      task.cumulativeQuantity,
      pendingProgressQuantity,
      parsedQuantity.quantityToday,
      task.plannedQuantity,
    );
  }, [parsedQuantity, pendingProgressQuantity, task]);

  useEffect(() => {
    setStep(task?.progressStep ?? 'P25');
  }, [task?.progressStep, taskId]);

  useEffect(() => {
    if (!me) return;
    let active = true;
    const refresh = async () => {
      const queue = await readOutbox(me.accountId);
      if (active) {
        setPendingCount(queue.filter((item) => item.status === 'PENDING' || item.status === 'SENDING').length);
        setPendingProgressQuantity(sumPendingProgressQuantity(queue, taskId));
      }
    };
    void refresh();
    const unsubscribe = subscribeOutbox((accountId) => { if (accountId === me.accountId) void refresh(); });
    const network = NetInfo.addEventListener((state) => {
      if (state.isConnected !== false && state.isInternetReachable !== false) void refresh();
    });
    return () => { active = false; unsubscribe(); network(); };
  }, [me, taskId]);

  async function persistProgress(quantityToday: number | undefined, workers: number | undefined, projectedCumulative: number | null) {
    if (!task || !me || saving) return;
    const deviceTime = new Date().toISOString();
    const clientUuid = Crypto.randomUUID();
    let input: Record<string, unknown>;
    try {
      input = COMMANDS.PROGRESS_UPDATE.input.parse({
        taskId,
        step,
        ...(quantityToday === undefined ? {} : { quantityToday }),
        ...(logContent.trim() ? { logContent: logContent.trim() } : {}),
        ...(workers === undefined ? {} : { workerCount: workers }),
        clientUuid,
        deviceTime,
      }) as Record<string, unknown>;
    } catch {
      Alert.alert('Chưa lưu được', 'Kiểm tra lại bước tiến độ, khối lượng và nhật ký.');
      return;
    }

    setSaving(true);
    try {
      await enqueueOutboxItem({
        id: clientUuid,
        accountId: me.accountId,
        command: 'PROGRESS_UPDATE',
        input,
        createdAt: deviceTime,
        status: 'PENDING',
        attempts: 0,
        label: `Cập nhật tiến độ · ${task.code}`,
      });
      if (connected) {
        void flushOutbox(me.accountId, token).finally(() => {
          void queryClient.invalidateQueries({ queryKey: ['TASK', { taskId }] });
          void queryClient.invalidateQueries({ queryKey: ['MY_CREW_TASKS'] });
        });
      }
      const cumulativeMessage = projectedCumulative !== null && task.plannedQuantity !== null && task.unit
        ? `Cộng dồn ${fmtNumber(projectedCumulative)} / ${fmtNumber(task.plannedQuantity)} ${task.unit}${connected ? '.' : ' (đang chờ gửi).'}`
        : '';
      Alert.alert('Đã lưu cập nhật tiến độ', [
        cumulativeMessage,
        connected ? 'Dữ liệu đã được đưa vào hàng chờ và sẽ tự đồng bộ.' : 'Đang mất kết nối. Dữ liệu sẽ tự gửi khi có mạng.',
      ].filter(Boolean).join('\n'));
      router.back();
    } catch (error) {
      Alert.alert('Chưa lưu được', error instanceof Error ? error.message : 'Không thể lưu vào hàng chờ trên thiết bị.');
    } finally {
      setSaving(false);
    }
  }

  async function saveProgress() {
    if (!task || !me || saving) return;
    const quantityText = quantity.trim();
    const parsed = parseProgressQuantityInput(quantityText);
    const quantityToday = parsed.validFormat ? parsed.quantityToday : undefined;
    const normalizedWorkers = workerCount.trim();
    const workers = normalizedWorkers ? Number(normalizedWorkers) : undefined;
    if (!parsed.validFormat) {
      Alert.alert('Khối lượng chưa hợp lệ', 'Dùng dấu phẩy cho phần thập phân, tối đa hai chữ số.');
      return;
    }
    if (quantityToday !== undefined && (!Number.isFinite(quantityToday) || quantityToday <= 0)) {
      Alert.alert('Khối lượng chưa hợp lệ', 'Nhập khối lượng lớn hơn 0.');
      return;
    }
    if (workers !== undefined && (!Number.isSafeInteger(workers) || workers <= 0)) {
      Alert.alert('Số người chưa hợp lệ', 'Nhập số người là số nguyên lớn hơn 0.');
      return;
    }
    if (workers !== undefined && !logContent.trim()) {
      Alert.alert('Thiếu nhật ký', 'Nhập nội dung hôm nay trước khi ghi số người.');
      return;
    }

    const queued = await readOutbox(me.accountId);
    const pendingQuantity = sumPendingProgressQuantity(queued, taskId);
    const projectedPreview = task.plannedQuantity !== null && quantityToday !== undefined
      ? calculateProgressQuantityPreview(task.cumulativeQuantity, pendingQuantity, quantityToday, task.plannedQuantity)
      : null;
    const projectedCumulative = projectedPreview?.cumulativeAfter ?? null;
    const quantityExceedsPlan = task.plannedQuantity !== null && quantityToday !== undefined && quantityToday > task.plannedQuantity;
    const totalExceedsPlan = projectedPreview !== null && projectedPreview.excess > 0;
    const previewMessage = projectedPreview && task.plannedQuantity !== null && task.unit
      ? describeQuantityPreview(projectedPreview, task.plannedQuantity, task.unit)
      : '';

    const saveAfterConfirmations = () => {
      if (!quantityExceedsPlan) {
        void persistProgress(quantityToday, workers, projectedCumulative);
        return;
      }
      Alert.alert(
        'Khối lượng hôm nay vượt dự kiến',
        `${previewMessage}\nKhối lượng của một lần nhập (${fmtNumber(quantityToday ?? 0)} ${task.unit}) lớn hơn toàn bộ khối lượng dự kiến. Xác nhận lần hai để lưu.`,
        [
          { text: 'Quay lại', style: 'cancel' },
          { text: 'Xác nhận lần hai', onPress: () => void persistProgress(quantityToday, workers, projectedCumulative) },
        ],
      );
    };

    if (totalExceedsPlan && task.plannedQuantity !== null && task.unit && projectedCumulative !== null) {
      Alert.alert(
        'Khối lượng cộng dồn vượt dự kiến',
        `${previewMessage}\nVẫn lưu?`,
        [
          { text: 'Quay lại', style: 'cancel' },
          { text: 'Tiếp tục', onPress: saveAfterConfirmations },
        ],
      );
      return;
    }
    if (quantityExceedsPlan) {
      saveAfterConfirmations();
      return;
    }
    await persistProgress(quantityToday, workers, projectedCumulative);
  }

  if (!SCREEN || !validTaskId) return <Text style={styles.state}>Không tìm thấy Công việc.</Text>;
  if (taskQuery.isLoading && !task) return <ActivityIndicator style={styles.loading} color={color.primary} />;
  if (!task) return <Text accessibilityRole="alert" style={styles.state}>Không tải được Công việc. Kết nối mạng rồi thử lại.</Text>;
  const taskProjectId = 'projectId' in task ? task.projectId : null;

  return (
    <KeyboardAvoidingView style={styles.page} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={styles.header}>
        <Pressable accessibilityRole="button" accessibilityLabel="Quay lại chi tiết Công việc" onPress={() => router.back()} style={styles.back}>
          <Text style={styles.backText}>‹</Text>
        </Pressable>
          <View style={styles.headerCopy}>
            <Text numberOfLines={1} style={styles.headerTitle}>{SCREEN.name} · {task.code}</Text>
            <Text numberOfLines={1} style={styles.headerSubtitle}>{me?.projects.find((item) => item.id === taskProjectId)?.name ?? 'Dự án'}</Text>
          </View>
      </View>
        {!connected || pendingCount > 0 ? <View style={[styles.network, connected ? styles.networkConnected : styles.networkOffline]}>
          <Text style={[styles.networkText, !connected && styles.networkOfflineText]}>{connected ? 'Đã kết nối' : 'Mất kết nối'} · {pendingCount} mục chờ gửi</Text>
        </View> : null}
      <ScrollView style={styles.scroll} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.summary}>
          <View style={styles.summaryTop}>
            <Text style={styles.code}>{task.code}</Text>
            <Text style={styles.status}>{PROGRESS_STEP_LABEL[task.progressStep ?? step]}</Text>
          </View>
          <Text style={styles.taskName}>{task.name}</Text>
          <Text style={styles.meta}>{task.areaCode} · {task.areaName}</Text>
          {task.plannedQuantity !== null && task.unit
            ? <Text style={styles.quantity}>{fmtQty(displayedCumulative ?? task.cumulativeQuantity, task.plannedQuantity, task.unit)}</Text>
            : null}
          {'effectiveDueDate' in task ? <Text style={styles.meta}>Hạn {fmtDate(task.effectiveDueDate)}</Text> : null}
        </View>

          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Cập nhật tiến độ</Text>
            <Text style={styles.label}>Mức hoàn thành</Text>
          <Text style={styles.help}>Chọn mức gần nhất với tình hình thi công thực tế.</Text>
          <View style={styles.steps}>
            {PROGRESS_STEPS.map((value) => {
              const selected = step === value;
              return (
                <Pressable
                  key={value}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: selected }}
                  onPress={() => setStep(value)}
                  style={[styles.step, selected && styles.stepSelected]}
                >
                  <Text style={[styles.stepText, selected && styles.stepTextSelected]}>{PROGRESS_STEP_LABEL[value]}</Text>
                </Pressable>
              );
            })}
          </View>
          {task.plannedQuantity !== null && task.unit ? <>
            <Text style={styles.label}>Khối lượng hôm nay</Text>
            <Text style={styles.help}>Đã thực hiện cộng dồn {fmtQty(displayedCumulative ?? task.cumulativeQuantity, task.plannedQuantity, task.unit)}.</Text>
            <View style={styles.quantityInputRow}>
              <TextInput
                accessibilityLabel={`Khối lượng hôm nay, ${task.unit}`}
                value={quantity}
                onChangeText={setQuantity}
                keyboardType="decimal-pad"
                placeholder="Ví dụ: 2,5"
                maxLength={24}
                style={[styles.input, styles.quantityInput]}
              />
              <Text style={styles.unit}>{task.unit}</Text>
            </View>
            <Text style={styles.help}>Chỉ nhập phần làm thêm lần này.</Text>
            {livePreview
              ? <Text accessibilityRole={livePreview.excess > 0 ? 'alert' : undefined} style={livePreview.excess > 0 ? styles.quantityWarning : styles.help}>
                {describeQuantityPreview(livePreview, task.plannedQuantity, task.unit)}
              </Text>
              : null}
          </> : null}
            <Text style={styles.label}>Hôm nay làm gì</Text>
          <TextInput
              accessibilityLabel="Nội dung công việc hôm nay"
            value={logContent}
            onChangeText={setLogContent}
            multiline
            maxLength={2000}
            placeholder="Mô tả công việc đã thực hiện"
            textAlignVertical="top"
            style={[styles.input, styles.logInput]}
          />
          <TextInput
            accessibilityLabel="Số người"
            value={workerCount}
            onChangeText={setWorkerCount}
            keyboardType="number-pad"
            placeholder="Số người"
            editable={Boolean(logContent.trim())}
            style={[styles.input, !logContent.trim() && styles.inputDisabled]}
          />
          {!logContent.trim() ? <Text style={styles.help}>Nhập nhật ký trước để ghi số người.</Text> : null}
        </View>
      </ScrollView>
      <View style={styles.bottomBar}>
        <Button label={saving ? 'Đang lưu…' : 'Lưu'} disabled={saving} onPress={() => void saveProgress()} style={styles.saveButton} />
      </View>
    </KeyboardAvoidingView>
  );
}

function describeQuantityPreview(preview: ProgressQuantityPreview, plannedQuantity: number, unit: string): string {
  const total = fmtQty(preview.cumulativeAfter, plannedQuantity, unit);
  if (preview.excess > 0) {
    return `Cộng dồn sau khi lưu: ${total}, vượt ${fmtNumber(preview.excess)} ${unit} (${fmtNumber(preview.excessPercent)}%).`;
  }
  return `Cộng dồn sau khi lưu: ${total}, còn ${fmtNumber(preview.remaining)} ${unit}.`;
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: color.bgMuted },
  header: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, borderBottomWidth: 1, borderColor: color.border, backgroundColor: color.bg },
    headerCopy: { flex: 1, minWidth: 0, gap: 1 },
  back: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  backText: { color: color.primary, fontSize: 34, lineHeight: 40 },
    headerTitle: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 23, fontWeight: '700' },
    headerSubtitle: { color: color.textMuted, fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  network: { minHeight: 34, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 },
  networkConnected: { backgroundColor: '#DCFCE7' },
  networkOffline: { backgroundColor: '#FEF3C7' },
  networkText: { color: '#166534', fontFamily: font.family, fontSize: 16, fontWeight: '600' },
    networkOfflineText: { color: '#92400E' },
  scroll: { flex: 1 },
  content: { gap: 12, padding: 16, paddingBottom: 28 },
  summary: { gap: 7, padding: 16, borderWidth: 1, borderColor: color.border, borderRadius: 12, backgroundColor: color.bg },
  summaryTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  code: { color: color.textMuted, fontFamily: font.family, fontSize: 16, fontWeight: '600' },
  status: { color: color.primary, fontFamily: font.family, fontSize: 16, fontWeight: '700' },
  taskName: { color: color.text, fontFamily: font.family, fontSize: 18, lineHeight: 25, fontWeight: '700' },
  meta: { color: color.textMuted, fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  quantity: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 22, fontWeight: '600' },
  section: { gap: 10, padding: 16, borderWidth: 1, borderColor: color.border, borderRadius: 12, backgroundColor: color.bg },
  sectionTitle: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 22, fontWeight: '700' },
    label: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '600' },
  help: { color: color.textMuted, fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  steps: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  step: { flexGrow: 1, flexBasis: '46%', minWidth: 0, minHeight: 48, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: color.border, borderRadius: 8, backgroundColor: color.bg },
  stepSelected: { borderColor: color.primary, backgroundColor: color.primaryLight },
  stepText: { color: color.textMuted, fontFamily: font.family, fontSize: 16, fontWeight: '600' },
  stepTextSelected: { color: color.primary },
  input: { minHeight: 48, borderWidth: 1, borderColor: color.border, borderRadius: 8, paddingHorizontal: 12, color: color.text, backgroundColor: color.bg, fontFamily: font.family, fontSize: 16 },
  logInput: { minHeight: 96, paddingTop: 12 },
  quantityInputRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  quantityInput: { flex: 1 },
  unit: { minWidth: 44, color: color.textMuted, fontFamily: font.family, fontSize: 16 },
  quantityWarning: { color: '#B91C1C', fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '600' },
  inputDisabled: { backgroundColor: '#E5E7EB', color: '#9CA3AF' },
  bottomBar: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 12, borderTopWidth: 1, borderColor: color.border, backgroundColor: color.bg },
  saveButton: { minHeight: 48 },
  state: { padding: 16, color: color.text, fontFamily: font.family },
  loading: { flex: 1 },
});
