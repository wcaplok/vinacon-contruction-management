import { useEffect, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import * as Crypto from 'expo-crypto';
import { useNetInfo } from '@react-native-community/netinfo';
import { useQueryClient } from '@tanstack/react-query';
import {
  COMMANDS,
  ISSUE_CATEGORIES,
  ISSUE_CATEGORY_LABEL,
  ISSUE_LEVELS,
  ISSUE_LEVEL_LABEL,
  SCREENS,
  taskDetailSchema,
  type IssueCategory,
  type IssueLevel,
} from '@vinacon/shared';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useCmd, useQ } from '../../../../src/api/hooks';
import { useSession } from '../../../../src/session';
import { enqueueOutboxItem } from '../../../../src/offline/queue';
import { flushOutbox } from '../../../../src/offline/sync';
import { Button } from '../../../../src/ui/Button';
import { Field } from '../../../../src/ui/Field';
import { SelectField } from '../../../../src/ui/SelectField';
import { color, font } from '../../../../src/ui/theme';

export const SCREEN = SCREENS.find((screen) => screen.code === 'MH-M11')!;

export default function NewIssueScreen() {
  const params = useLocalSearchParams<{
    taskId: string;
    checklistItemId?: string | string[];
    inspectionId?: string | string[];
    inspectionPointId?: string | string[];
    defaultLevel?: string | string[];
  }>();
  const taskId = Number(params.taskId);
  const validTaskId = Number.isSafeInteger(taskId) && taskId > 0;
  const checklistItemId = parseOptionalId(params.checklistItemId);
  const inspectionId = parseOptionalId(params.inspectionId);
  const inspectionPointId = parseOptionalId(params.inspectionPointId);
  const requestedLevel = firstParam(params.defaultLevel);
  const netInfo = useNetInfo();
  const connected = netInfo.isConnected !== false && netInfo.isInternetReachable !== false;
  const queryClient = useQueryClient();
  const { me, token } = useSession();
  const taskQuery = useQ('TASK', { taskId }, { enabled: validTaskId && connected && me?.channel === 'MOBILE' });
  const liveTask = taskDetailSchema.safeParse(taskQuery.data);
  const cachedTask = taskDetailSchema.safeParse(queryClient.getQueryData(['TASK', { taskId }]));
  const task = liveTask.success ? liveTask.data : cachedTask.success ? cachedTask.data : null;
  const project = task ? me?.projects.find((item) => item.id === task.projectId) : null;
  const createIssueAction = task?.allowedActions.find((action) => action.action === 'CREATE_ISSUE');
  const hasCrew = task?.assignment !== null && task?.assignment !== undefined;
  const allowedLevels = hasCrew ? ISSUE_LEVELS : ISSUE_LEVELS.filter((level) => level !== 'CREW');
  const initialLevel: IssueLevel = requestedLevel && ISSUE_LEVELS.includes(requestedLevel as IssueLevel)
    && (requestedLevel !== 'CREW' || hasCrew)
    ? requestedLevel as IssueLevel
    : me?.projects.find((item) => item.id === task?.projectId)?.roles.includes('QC') && requestedLevel === 'CREW'
      ? 'CREW'
      : 'COORDINATION';
  const [category, setCategory] = useState<IssueCategory | ''>('');
  const [level, setLevel] = useState<IssueLevel>(initialLevel);
  const [content, setContent] = useState('');
  const [isBlocking, setIsBlocking] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const createIssue = useCmd('ISSUE_CREATE', { invalidate: ['TASK', 'TASK_START_BLOCKERS', 'ISSUES', 'TASK_TRACKING', 'MY_CREW_TASKS'] });
  const categoryOptions = ISSUE_CATEGORIES.map((value) => ({ value, label: ISSUE_CATEGORY_LABEL[value] }));
  const levelOptions = allowedLevels.map((value) => ({ value, label: ISSUE_LEVEL_LABEL[value] }));
  const checklistItem = task?.checklist.find((item) => item.itemId === checklistItemId) ?? null;
  const linkedInspectionPoint = task?.points.find((point) => point.inspections.some((inspection) => inspection.id === inspectionId)) ?? null;
  const linkedInspection = linkedInspectionPoint?.inspections.find((inspection) => inspection.id === inspectionId) ?? null;
  const linkedRequestPoint = task?.points.find((point) => point.id === inspectionPointId) ?? null;
  const invalidReference = (checklistItemId !== null && !checklistItem)
    || (inspectionId !== null && (!linkedInspection || linkedInspection.conclusion !== 'FAIL'))
    || (inspectionPointId !== null && !linkedRequestPoint);
  const canCreate = Boolean(createIssueAction?.enabled) && me?.channel === 'MOBILE';

  useEffect(() => {
    if (!task || !requestedLevel || !ISSUE_LEVELS.includes(requestedLevel as IssueLevel)) return;
    setLevel(requestedLevel === 'CREW' && !hasCrew ? 'COORDINATION' : requestedLevel as IssueLevel);
  }, [task?.id, requestedLevel, hasCrew]);

  async function submit() {
    if (!task || !me || !category || !content.trim() || !canCreate || invalidReference || saving) return;
    setErrorMessage(null);
    setSaving(true);
    const deviceTime = new Date().toISOString();
    const clientUuid = Crypto.randomUUID();
    try {
      const input = COMMANDS.ISSUE_CREATE.input.parse({
        taskId: task.id,
        category,
        level,
        content: content.trim(),
        isBlocking,
        ...(checklistItemId === null ? {} : { checklistItemId }),
        ...(inspectionId === null ? {} : { inspectionId }),
        ...(me.projects.find((item) => item.id === task.projectId)?.roles.some((role) => role === 'CREW_LEADER' || role === 'QC')
          ? { clientUuid, deviceTime }
          : {}),
      });

      const role = me.projects.find((item) => item.id === task.projectId)?.roles;
      const supportsOffline = role?.includes('CREW_LEADER') || role?.includes('QC');
      if (supportsOffline) {
        await enqueueOutboxItem({
          id: clientUuid,
          accountId: me.accountId,
          command: 'ISSUE_CREATE',
          input: input as Record<string, unknown>,
          createdAt: deviceTime,
          status: 'PENDING',
          attempts: 0,
          label: `Ghi vướng mắc · ${task.code}`,
        });
        if (connected) void flushOutbox(me.accountId, token);
      } else {
        await createIssue.mutateAsync(input);
      }

      void queryClient.invalidateQueries({ queryKey: ['TASK', { taskId: task.id }] });
      void queryClient.invalidateQueries({ queryKey: ['MY_CREW_TASKS'] });
      router.back();
    } catch (cause) {
      setErrorMessage(cause instanceof Error ? cause.message : 'Không thể ghi vướng mắc.');
    } finally {
      setSaving(false);
    }
  }

  if (!SCREEN || !validTaskId) return <Text style={styles.state}>Không tìm thấy Công việc.</Text>;
  if (taskQuery.isLoading && !task) return <ActivityIndicator style={styles.loading} color={color.primary} />;
  if (!task) return <Text accessibilityRole="alert" style={styles.state}>Không tải được Công việc. Kết nối mạng rồi thử lại.</Text>;
  if (!canCreate) return <Text style={styles.state}>{createIssueAction?.disabledReason ?? 'Bạn chưa thể ghi vướng mắc cho Công việc này.'}</Text>;

  return (
    <KeyboardAvoidingView style={styles.page} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={styles.header}>
        <Pressable accessibilityRole="button" accessibilityLabel="Quay lại" onPress={() => router.back()} style={styles.back}>
          <Text style={styles.backText}>‹</Text>
        </Pressable>
        <View style={styles.headerText}>
          <Text numberOfLines={1} style={styles.headerTitle}>{SCREEN.name} · {task.code}</Text>
          <Text numberOfLines={1} style={styles.headerSubtitle}>{project?.name ?? 'Dự án'}</Text>
        </View>
      </View>
      <ScrollView style={styles.scroll} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.formCard}>
          <View style={styles.taskField}>
            <Text style={styles.label}>Công việc</Text>
            <View style={styles.lockedInput}><Text numberOfLines={1} style={styles.lockedText}>{task.code} {task.name}</Text></View>
          </View>
          {checklistItem ? <View style={styles.related}>
            <Text style={styles.relatedLabel}>Mục checklist liên quan</Text>
            <Text style={styles.relatedText}>{checklistItem.content}</Text>
          </View> : null}
          {linkedInspection ? <View style={styles.related}>
            <Text style={styles.relatedLabel}>Lần kiểm Không đạt liên quan</Text>
            <Text style={styles.relatedText}>{linkedInspectionPoint?.name ?? 'Mốc kiểm'} · {task.code}</Text>
          </View> : null}
          {linkedRequestPoint ? <View style={styles.related}>
            <Text style={styles.relatedLabel}>Mốc kiểm liên quan</Text>
            <Text style={styles.relatedText}>{linkedRequestPoint.name}</Text>
          </View> : null}
          <SelectField label="Loại" required value={category} options={categoryOptions} onChange={(value) => setCategory(value as IssueCategory)} placeholder="Chọn loại vướng mắc" />
          <SelectField label="Cấp xử lý" required value={level} options={levelOptions} onChange={(value) => setLevel(value as IssueLevel)} />
          <View style={styles.blockingGroup}>
            <Text style={styles.label}>Chặn Công việc *</Text>
            <View style={styles.choices}>
              {[true, false].map((value) => {
                const selected = isBlocking === value;
                return <Pressable
                  key={String(value)}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: selected }}
                  onPress={() => setIsBlocking(value)}
                  style={[styles.choice, selected && styles.choiceSelected]}
                ><Text style={[styles.choiceText, selected && styles.choiceTextSelected]}>{value ? 'Có' : 'Không'}</Text></Pressable>;
              })}
            </View>
          </View>
          <Field label="Nội dung" required value={content} onChangeText={setContent} multiline maxLength={4000} placeholder="Mô tả trở ngại đang gặp" style={styles.contentInput} textAlignVertical="top" />
        </View>
        <Text style={styles.helper}>Người xử lý được xác định theo cấp và quyền phụ trách Công việc.</Text>
        {inspectionId !== null || inspectionPointId !== null ? <Text style={styles.helper}>Không ghi kết quả kiểm tại đây. Yêu cầu kiểm vẫn giữ trong hàng chờ; kiểm sau khi vướng mắc được xử lý.</Text> : null}
        {invalidReference ? <Text accessibilityRole="alert" style={styles.error}>Ngữ cảnh checklist hoặc lần kiểm không còn thuộc Công việc này.</Text> : null}
        {errorMessage ? <Text accessibilityRole="alert" style={styles.error}>{errorMessage}</Text> : null}
      </ScrollView>
      <View style={styles.bottomBar}>
        <Button label="Ghi vướng mắc" disabled={!category || !content.trim() || invalidReference || saving} onPress={() => void submit()} />
      </View>
    </KeyboardAvoidingView>
  );
}

function firstParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function parseOptionalId(value: string | string[] | undefined): number | null {
  const text = firstParam(value);
  if (!text) return null;
  const id = Number(text);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: color.bgMuted },
  header: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, borderBottomWidth: 1, borderColor: color.border, backgroundColor: color.bg },
  back: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  backText: { color: color.text, fontFamily: font.family, fontSize: 24, lineHeight: 28 },
  headerText: { flex: 1, minWidth: 0 },
  headerTitle: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '600' },
  headerSubtitle: { color: color.textMuted, fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  scroll: { flex: 1 },
  content: { gap: 12, padding: 16, paddingBottom: 24 },
  formCard: { gap: 16, padding: 16, borderRadius: 12, backgroundColor: color.bg },
  taskField: { gap: 6 },
  label: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '500' },
  lockedInput: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 12, borderWidth: 1, borderColor: color.border, borderRadius: 8, backgroundColor: '#E5E7EB' },
  lockedText: { color: '#8A8A8A', fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  related: { gap: 4, padding: 12, borderRadius: 8, backgroundColor: color.bgMuted },
  relatedLabel: { color: color.textMuted, fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '500' },
  relatedText: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  blockingGroup: { gap: 6 },
  choices: { flexDirection: 'row', gap: 8 },
  choice: { flex: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: color.border, borderRadius: 8, backgroundColor: color.bg },
  choiceSelected: { borderWidth: 2, borderColor: color.primary, backgroundColor: '#DBEAFE' },
  choiceText: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '600' },
  choiceTextSelected: { color: color.primary },
  contentInput: { minHeight: 96, paddingTop: 12, fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  helper: { color: color.textMuted, fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  bottomBar: { paddingHorizontal: 16, paddingVertical: 12, borderTopWidth: 1, borderColor: color.border, backgroundColor: color.bg },
  loading: { flex: 1 },
  error: { color: '#991B1B', fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  state: { padding: 16, color: color.text, fontFamily: font.family, fontSize: 16 },
});
