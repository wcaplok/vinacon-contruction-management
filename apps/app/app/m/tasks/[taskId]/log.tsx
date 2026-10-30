import { useEffect, useMemo, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import NetInfo, { useNetInfo } from '@react-native-community/netinfo';
import { useQueryClient } from '@tanstack/react-query';
import { ActivityIndicator, Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { taskDetailSchema } from '@vinacon/shared';
import { useCmd, useQ } from '../../../../src/api/hooks';
import { useSession } from '../../../../src/session';
import { readOutbox, subscribeOutbox } from '../../../../src/offline/queue';
import { fmtDate, fmtDateTime } from '../../../../src/format';
import { Button } from '../../../../src/ui/Button';
import { TaskStatusChip } from '../../../../src/ui/TaskStatusChip';
import { color, font } from '../../../../src/ui/theme';

export default function DailyLogScreen() {
  const { taskId: rawTaskId, correctsLogId: rawCorrectsLogId } = useLocalSearchParams<{ taskId: string; correctsLogId?: string }>();
  const taskId = Number(rawTaskId);
  const correctsLogId = rawCorrectsLogId ? Number(rawCorrectsLogId) : null;
  const validTaskId = Number.isSafeInteger(taskId) && taskId > 0;
  const netInfo = useNetInfo();
  const connected = netInfo.isConnected !== false && netInfo.isInternetReachable !== false;
  const { me } = useSession();
  const queryClient = useQueryClient();
  const taskQuery = useQ('TASK', { taskId }, { enabled: validTaskId && connected });
  const task = useMemo(() => {
    const detail = taskDetailSchema.safeParse(taskQuery.data);
    if (detail.success) return detail.data;
    const cachedDetail = taskDetailSchema.safeParse(queryClient.getQueryData(['TASK', { taskId }]));
    if (cachedDetail.success) return cachedDetail.data;
    return null;
  }, [queryClient, taskId, taskQuery.data]);
  const [content, setContent] = useState('');
  const [workerCount, setWorkerCount] = useState('');
  const [pendingCount, setPendingCount] = useState(0);
  const [message, setMessage] = useState<string | null>(null);
  const createLog = useCmd('DAILY_LOG_CREATE', { invalidate: ['TASK', 'MY_CREW_TASKS', 'DAILY_LOGS'] });
  const originalLog = task?.dailyLogs.find((log) => log.id === correctsLogId) ?? null;

  useEffect(() => {
    if (!me) return;
    let active = true;
    const refresh = async () => {
      const queue = await readOutbox(me.accountId);
      if (active) setPendingCount(queue.filter((item) => item.status === 'PENDING' || item.status === 'SENDING').length);
    };
    void refresh();
    const unsubscribe = subscribeOutbox((accountId) => { if (accountId === me.accountId) void refresh(); });
    const network = NetInfo.addEventListener((state) => {
      if (state.isConnected !== false && state.isInternetReachable !== false) void refresh();
    });
    return () => { active = false; unsubscribe(); network(); };
  }, [me]);

  async function saveLog() {
    if (!task || !connected || createLog.isPending) return;
    const trimmedContent = content.trim();
    const normalizedWorkers = workerCount.trim();
    const workers = normalizedWorkers ? Number(normalizedWorkers) : undefined;
    if (!trimmedContent) {
      setMessage('Nhập nội dung nhật ký trước khi ghi.');
      return;
    }
    if (workers !== undefined && (!Number.isSafeInteger(workers) || workers <= 0)) {
      setMessage('Số người phải là số nguyên lớn hơn 0.');
      return;
    }

    setMessage(null);
    try {
      await createLog.mutateAsync({
        taskId: task.id,
        content: trimmedContent,
        ...(workers === undefined ? {} : { workerCount: workers }),
        ...(correctsLogId === null ? {} : { correctsLogId }),
      });
      await queryClient.invalidateQueries({ queryKey: ['TASK', { taskId }] });
      router.back();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Không thể ghi nhật ký.');
    }
  }

  if (!validTaskId) return <Text style={styles.state}>Không tìm thấy Công việc.</Text>;
  if (taskQuery.isLoading && !task) return <ActivityIndicator style={styles.loading} color={color.primary} />;
  if (!task) return <Text accessibilityRole="alert" style={styles.state}>Không tải được Công việc. Kết nối mạng rồi thử lại.</Text>;
  if (correctsLogId !== null && !originalLog) return <Text accessibilityRole="alert" style={styles.state}>Không tìm thấy dòng nhật ký cần đính chính.</Text>;

  const submitLabel = correctsLogId === null ? 'Ghi nhật ký' : 'Ghi đính chính';

  return (
    <KeyboardAvoidingView style={styles.page} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={styles.header}>
        <Pressable accessibilityRole="button" accessibilityLabel="Quay lại chi tiết Công việc" onPress={() => router.back()} style={styles.back}>
          <Text style={styles.backText}>‹</Text>
        </Pressable>
        <Text style={styles.headerTitle}>{correctsLogId === null ? 'Ghi nhật ký' : 'Ghi đính chính'}</Text>
      </View>

      <View style={[styles.network, connected ? styles.networkConnected : styles.networkOffline]}>
        <Text style={[styles.networkText, !connected && styles.networkOfflineText]}>
          {connected ? 'Đã kết nối' : 'Mất kết nối'} · {pendingCount} mục chờ gửi
        </Text>
      </View>

      <ScrollView style={styles.scroll} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.summary}>
          <View style={styles.summaryTop}>
            <Text style={styles.code}>{task.code}</Text>
            <TaskStatusChip status={task.status} />
          </View>
          <Text style={styles.taskName}>{task.name}</Text>
          <Text style={styles.meta}>{task.areaCode} · {task.areaName}</Text>
        </View>

        {originalLog ? <View style={styles.originalCard}>
          <Text style={styles.sectionTitle}>Dòng nhật ký cần đính chính</Text>
          <Text style={styles.logMeta}>{fmtDate(originalLog.logDate)} · {originalLog.recordedByName} · {fmtDateTime(originalLog.recordedAt)}</Text>
          <Text style={styles.logContent}>{originalLog.content}</Text>
          {originalLog.workerCount !== null ? <Text style={styles.meta}>Số người: {originalLog.workerCount}</Text> : null}
          <Text style={styles.help}>Dòng gốc được giữ nguyên trong lịch sử.</Text>
        </View> : null}

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>{correctsLogId === null ? 'Nội dung nhật ký' : 'Nội dung đính chính'} <Text style={styles.required}>*</Text></Text>
          <Text style={styles.label}>Ngày ghi</Text>
          <View style={styles.readOnlyDate}>
            <Text style={styles.readOnlyText}>{todayVietnamLabel()} (tự ghi)</Text>
            <Text style={styles.lock}>Khóa</Text>
          </View>
          <TextInput
            accessibilityLabel="Nội dung nhật ký"
            nativeID="daily-log-content"
            value={content}
            onChangeText={(value) => { setContent(value); if (message) setMessage(null); }}
            multiline
            maxLength={4000}
            placeholder="Mô tả công việc đã thực hiện trong ngày"
            textAlignVertical="top"
            style={[styles.input, styles.textArea]}
          />
          <Text style={styles.label}>Số người làm <Text style={styles.optional}>(không bắt buộc)</Text></Text>
          <TextInput
            accessibilityLabel="Số người làm"
            nativeID="daily-log-worker-count"
            value={workerCount}
            onChangeText={(value) => { setWorkerCount(value); if (message) setMessage(null); }}
            keyboardType="number-pad"
            maxLength={4}
            placeholder="Nhập số người"
            style={styles.input}
          />
          <Text style={styles.help}>Nhật ký đã ghi không thể sửa hoặc xóa. Nếu ghi sai, hãy tạo một dòng đính chính.</Text>
          {message ? <Text accessibilityRole="alert" style={styles.error}>{message}</Text> : null}
        </View>

        {correctsLogId === null && task.dailyLogs.length > 0 ? <View style={styles.section}>
          <Text style={styles.sectionTitle}>Đã ghi</Text>
          {task.dailyLogs.slice(0, 5).map((log) => (
            <View key={log.id} style={styles.logRow}>
              <Text style={styles.logMeta}>{fmtDate(log.logDate)} · {log.recordedByName}</Text>
              <Text style={styles.logContent}>{log.content}</Text>
              {log.workerCount !== null ? <Text style={styles.meta}>Số người: {log.workerCount}</Text> : null}
              {log.correctsLogId !== null ? <Text style={styles.help}>Đính chính nhật ký #{log.correctsLogId}</Text> : null}
              {log.applied && task.allowedActions.some((action) => action.action === 'WRITE_LOG' && action.enabled)
                ? <Pressable accessibilityRole="button" disabled={!connected} onPress={() => router.push(`/m/tasks/${task.id}/log?correctsLogId=${log.id}` as never)} style={styles.correctionLink}>
                  <Text style={[styles.correctionText, !connected && styles.linkDisabled]}>Ghi đính chính ›</Text>
                </Pressable>
                : null}
            </View>
          ))}
        </View> : null}
      </ScrollView>

      <View style={styles.bottomBar}>
        {!connected ? <Text style={styles.connectionHint}>Cần kết nối để ghi nhật ký.</Text> : null}
        <Button
          label={!connected ? 'Cần kết nối' : createLog.isPending ? 'Đang lưu…' : submitLabel}
          disabled={!connected || createLog.isPending || !content.trim()}
          onPress={() => void saveLog()}
          style={styles.saveButton}
        />
      </View>
    </KeyboardAvoidingView>
  );
}

function todayVietnamLabel(): string {
  return new Intl.DateTimeFormat('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date());
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: color.bgMuted },
  header: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, borderBottomWidth: 1, borderColor: color.border, backgroundColor: color.bg },
  back: { width: 44, height: 48, alignItems: 'center', justifyContent: 'center' },
  backText: { color: color.primary, fontSize: 34, lineHeight: 40 },
  headerTitle: { color: color.text, fontFamily: font.family, fontSize: 18, lineHeight: 26, fontWeight: '700' },
  network: { minHeight: 34, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 },
  networkConnected: { backgroundColor: '#DCFCE7' },
  networkOffline: { backgroundColor: '#FEF3C7' },
  networkText: { color: '#166534', fontFamily: font.family, fontSize: 13, fontWeight: '600' },
  networkOfflineText: { color: '#854D0E' },
  scroll: { flex: 1 },
  content: { gap: 12, padding: 16, paddingBottom: 28 },
  summary: { gap: 7, padding: 16, borderWidth: 1, borderColor: color.border, borderRadius: 12, backgroundColor: color.bg },
  summaryTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  code: { color: color.textMuted, fontFamily: font.family, fontSize: 14, fontWeight: '600' },
  taskName: { color: color.text, fontFamily: font.family, fontSize: 18, lineHeight: 25, fontWeight: '700' },
  meta: { color: color.textMuted, fontFamily: font.family, fontSize: 13, lineHeight: 19 },
  section: { gap: 10, padding: 16, borderWidth: 1, borderColor: color.border, borderRadius: 12, backgroundColor: color.bg },
  originalCard: { gap: 8, padding: 16, borderWidth: 1, borderColor: '#BFDBFE', borderRadius: 12, backgroundColor: '#EFF6FF' },
  sectionTitle: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 22, fontWeight: '700' },
  required: { color: '#B91C1C' },
  label: { marginTop: 2, color: color.text, fontFamily: font.family, fontSize: 14, lineHeight: 20, fontWeight: '600' },
  optional: { color: color.textMuted, fontWeight: '400' },
  readOnlyDate: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12, borderWidth: 1, borderColor: color.border, borderRadius: 8, backgroundColor: '#E5E7EB' },
  readOnlyText: { color: color.text, fontFamily: font.family, fontSize: 15 },
  lock: { color: color.textMuted, fontSize: 16 },
  input: { minHeight: 48, borderWidth: 1, borderColor: color.border, borderRadius: 8, paddingHorizontal: 12, color: color.text, backgroundColor: color.bg, fontFamily: font.family, fontSize: 15 },
  textArea: { minHeight: 104, paddingTop: 12 },
  help: { color: color.textMuted, fontFamily: font.family, fontSize: 12, lineHeight: 18 },
  logRow: { gap: 5, paddingVertical: 10, borderTopWidth: 1, borderColor: color.border },
  logMeta: { color: color.textMuted, fontFamily: font.family, fontSize: 12, lineHeight: 18 },
  logContent: { color: color.text, fontFamily: font.family, fontSize: 14, lineHeight: 21 },
  correctionLink: { minHeight: 40, justifyContent: 'center', alignSelf: 'flex-start' },
  correctionText: { color: color.primary, fontFamily: font.family, fontSize: 14, lineHeight: 20, fontWeight: '600' },
  linkDisabled: { color: color.textMuted },
  bottomBar: { gap: 6, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 12, borderTopWidth: 1, borderColor: color.border, backgroundColor: color.bg },
  connectionHint: { color: '#854D0E', fontFamily: font.family, fontSize: 12, textAlign: 'center' },
  saveButton: { minHeight: 48 },
  error: { color: '#991B1B', fontFamily: font.family, fontSize: 13, lineHeight: 19 },
  state: { padding: 16, color: color.text, fontFamily: font.family },
  loading: { flex: 1 },
});
