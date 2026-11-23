// MH-M04 Xin ngoại lệ điều kiện bắt đầu
import { useMemo, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import {
  CHECKLIST_GROUPS,
  CHECKLIST_GROUP_LABEL,
  CHECKLIST_RESULT_LABEL,
  CHECKLIST_RESULTS,
  SCREENS,
  TASK_STATUSES,
  TASK_STATUS_LABEL,
  blockerSchema,
  taskDetailSchema,
} from '@vinacon/shared';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { z } from 'zod';
import { useCmd, useQ } from '../../../../src/api/hooks';
import { useSession } from '../../../../src/session';
import { noEligibleExceptionMessage } from '../../../../src/exception-eligibility';
import { Button } from '../../../../src/ui/Button';
import { color, font } from '../../../../src/ui/theme';

const SCREEN = SCREENS.find((screen) => screen.code === 'MH-M04')!;
const blockersSchema = z.array(blockerSchema);
// These statuses are the SRS-approved states for a predecessor exception; values come from the shared enum.
const eligiblePredecessorStatuses = new Set<string>([TASK_STATUSES[4], TASK_STATUSES[6], TASK_STATUSES[7]]);

export default function RequestStartExceptionScreen() {
  const { taskId: rawTaskId } = useLocalSearchParams<{ taskId: string }>();
  const taskId = Number(rawTaskId);
  const validTaskId = Number.isSafeInteger(taskId) && taskId > 0;
  const { me } = useSession();
  const [checklistItemIds, setChecklistItemIds] = useState<number[]>([]);
  const [predecessorTaskIds, setPredecessorTaskIds] = useState<number[]>([]);
  const [reason, setReason] = useState('');
  const [risk, setRisk] = useState('');
  const [mitigation, setMitigation] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const taskQuery = useQ('TASK', { taskId }, { enabled: validTaskId && me?.channel === 'MOBILE' });
  const parsedTask = taskDetailSchema.safeParse(taskQuery.data);
  const task = parsedTask.success ? parsedTask.data : null;
  const requestAction = task?.allowedActions.find((action) => action.action === 'EXCEPTION_REQUEST');
  const blockersQuery = useQ('TASK_START_BLOCKERS', { taskId }, { enabled: task !== null && requestAction?.enabled === true });
  const parsedBlockers = blockersSchema.safeParse(blockersQuery.data);
  const blockers = parsedBlockers.success ? parsedBlockers.data : [];
  const checklistBlockerIds = useMemo(() => new Set(blockers.filter((item) => item.kind === 'CHECKLIST').map((item) => item.refId)), [blockers]);
  const predecessorBlockerIds = useMemo(() => new Set(blockers.filter((item) => item.kind === 'PREDECESSOR').map((item) => item.refId)), [blockers]);
  const beforePointBlockers = useMemo(() => blockers.filter((item) => item.kind === 'BEFORE_POINT'), [blockers]);
  const safetyGroup = CHECKLIST_GROUPS[CHECKLIST_GROUPS.length - 1];
  const requestableChecklist = task?.checklist.filter((item) =>
    checklistBlockerIds.has(item.itemId)
      && item.isMandatory
      && !item.waived
      && item.group !== safetyGroup
      && item.result !== CHECKLIST_RESULTS[0],
  ) ?? [];
  const safetyChecklist = task?.checklist.filter((item) =>
    checklistBlockerIds.has(item.itemId) && item.isMandatory && !item.waived && item.group === safetyGroup,
  ) ?? [];
  const eligiblePredecessors = task?.predecessors.filter((item) => predecessorBlockerIds.has(item.id) && eligiblePredecessorStatuses.has(item.status)) ?? [];
  const ineligiblePredecessors = task?.predecessors.filter((item) => predecessorBlockerIds.has(item.id) && !eligiblePredecessorStatuses.has(item.status)) ?? [];
  const eligibleCount = requestableChecklist.length + eligiblePredecessors.length;
  const submit = useCmd('EXCEPTION_REQUEST', { invalidate: ['TASK', 'TASK_START_BLOCKERS', 'MY_CREW_TASKS'] });

  function toggleId(id: number, values: number[], setter: (next: number[]) => void) {
    setter(values.includes(id) ? values.filter((value) => value !== id) : [...values, id]);
    setErrorMessage(null);
    setMessage(null);
  }

  async function submitRequest() {
    if (!task || selectedCount === 0 || !reason.trim() || !risk.trim() || !mitigation.trim()) return;
    try {
      await submit.mutateAsync({
        taskId: task.id,
        checklistItemIds,
        predecessorTaskIds,
        reason: reason.trim(),
        risk: risk.trim(),
        mitigation: mitigation.trim(),
      });
      setErrorMessage(null);
      Alert.alert('Đã gửi xin ngoại lệ', 'Đã gửi xin ngoại lệ, chờ Quản lý dự án duyệt', [
        { text: 'Đóng', onPress: () => router.replace(`/m/tasks/${task.id}/checklist` as never) },
      ]);
    } catch (cause) {
      setErrorMessage(cause instanceof Error ? cause.message : 'Không thể gửi yêu cầu ngoại lệ.');
    }
  }

  const selectedCount = checklistItemIds.length + predecessorTaskIds.length;

  if (!validTaskId) return <Text style={styles.state}>Không tìm thấy Công việc.</Text>;
  if (taskQuery.isLoading) return <ActivityIndicator style={styles.loading} color={color.primary} />;
  if (taskQuery.error || !task) return <Text accessibilityRole="alert" style={styles.error}>{taskQuery.error instanceof Error ? taskQuery.error.message : 'Không tải được Công việc.'}</Text>;
  if (me?.channel !== 'MOBILE' || !requestAction?.enabled) return <Text style={styles.state}>{requestAction?.disabledReason ?? 'Chưa thể xin ngoại lệ cho Công việc này.'}</Text>;
  const projectName = me?.projects.find((item) => item.id === task.projectId)?.name ?? 'Dự án';
  const screenTitle = SCREEN.name.replace(' điều kiện bắt đầu', '');

  return (
    <View style={styles.page}>
      <View style={styles.header}>
        <Pressable accessibilityRole="button" accessibilityLabel="Quay lại Công việc" onPress={() => router.push(`/m/tasks/${task.id}` as never)} style={styles.back}>
          <Text style={styles.backText}>‹</Text>
        </Pressable>
        <View style={styles.headerText}>
            <Text numberOfLines={1} style={styles.headerTitle}>{screenTitle} · {task.code}</Text>
            <Text numberOfLines={1} style={styles.headerSubtitle}>{projectName}</Text>
        </View>
      </View>

      <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
        {message ? <Text accessibilityLiveRegion="polite" style={styles.message}>{message}</Text> : null}
        {errorMessage ? <Text accessibilityRole="alert" style={styles.error}>{errorMessage}</Text> : null}
        {blockersQuery.error ? <Text accessibilityRole="alert" style={styles.error}>{blockersQuery.error instanceof Error ? blockersQuery.error.message : 'Không tải được điều kiện bắt đầu.'}</Text> : null}

        {blockersQuery.isLoading ? <ActivityIndicator color={color.primary} /> : null}
        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Chọn điều kiện xin miễn</Text>
          <Text style={styles.body}>{task.name}</Text>
          {parsedBlockers.success && eligibleCount === 0 ? <Text style={styles.muted}>{noEligibleExceptionMessage(task, blockers)}</Text> : null}
          {requestableChecklist.map((item) => {
            const selected = checklistItemIds.includes(item.itemId);
            return <Pressable key={item.itemId} accessibilityRole="checkbox" accessibilityState={{ checked: selected }} onPress={() => toggleId(item.itemId, checklistItemIds, setChecklistItemIds)} style={[styles.choice, selected && styles.choiceSelected]}>
              <View style={styles.choiceCopy}>
                <Text style={styles.itemTitle}>{CHECKLIST_GROUP_LABEL[item.group]}</Text>
                <Text style={styles.body}>{item.content} · {item.result === null ? 'Chưa ghi' : CHECKLIST_RESULT_LABEL[item.result]}</Text>
              </View>
              <Text style={[styles.selectAction, selected && styles.selectActionSelected]}>{selected ? 'Đã chọn' : 'Xin miễn'}</Text>
            </Pressable>;
          })}
          {eligiblePredecessors.map((item) => {
            const selected = predecessorTaskIds.includes(item.id);
            return <Pressable key={item.id} accessibilityRole="checkbox" accessibilityState={{ checked: selected }} onPress={() => toggleId(item.id, predecessorTaskIds, setPredecessorTaskIds)} style={[styles.choice, selected && styles.choiceSelected]}>
              <View style={styles.choiceCopy}>
                <Text style={styles.itemTitle}>Việc tiền nhiệm · {item.code}</Text>
                <Text style={styles.body}>{item.name}</Text>
                <Text style={styles.muted}>{TASK_STATUS_LABEL[item.status]}</Text>
              </View>
              <Text style={[styles.selectAction, selected && styles.selectActionSelected]}>{selected ? 'Đã chọn' : 'Xin miễn'}</Text>
            </Pressable>;
          })}
          {parsedBlockers.success && safetyChecklist.length + beforePointBlockers.length + ineligiblePredecessors.length > 0 ? <View style={styles.lockedSection}>
            <Text style={styles.sectionTitle}>Không xin miễn được</Text>
            {safetyChecklist.map((item) => <View key={`safety-${item.itemId}`} style={styles.lockedChoice}>
              <View style={styles.choiceCopy}>
                <Text style={styles.itemTitle}>{CHECKLIST_GROUP_LABEL[item.group]}</Text>
                <Text style={styles.body}>{item.content}</Text>
                <Text style={styles.lockedText}>Mục an toàn</Text>
              </View>
              <Text style={styles.lockedBadge}>Không thể miễn</Text>
            </View>)}
            {beforePointBlockers.map((item) => <View key={`point-${item.refId}`} style={styles.lockedChoice}>
              <View style={styles.choiceCopy}>
                <Text style={styles.itemTitle}>Mốc kiểm trước thi công</Text>
                <Text style={styles.body}>{item.description}</Text>
                <Text style={styles.lockedText}>Điểm dừng, QC phải kiểm</Text>
              </View>
              <Text style={styles.lockedBadge}>Không thể miễn</Text>
            </View>)}
            {ineligiblePredecessors.map((item) => <View key={`predecessor-${item.id}`} style={styles.lockedChoice}>
              <View style={styles.choiceCopy}>
                <Text style={styles.itemTitle}>Việc tiền nhiệm · {item.code}</Text>
                <Text style={styles.body}>{item.name}</Text>
                <Text style={styles.muted}>{TASK_STATUS_LABEL[item.status]}</Text>
                <Text style={styles.lockedText}>Việc tiền nhiệm chưa Thi công xong</Text>
              </View>
              <Text style={styles.lockedBadge}>Không thể miễn</Text>
            </View>)}
          </View> : null}
        </View>

        {eligibleCount > 0 ? <View style={styles.card}>
          <Text style={styles.sectionTitle}>Thông tin yêu cầu</Text>
            <Field label="Lý do *" value={reason} onChangeText={setReason} placeholder="Nêu lý do xin ngoại lệ" />
            <Field label="Rủi ro *" value={risk} onChangeText={setRisk} placeholder="Mô tả rủi ro có thể phát sinh" />
            <Field label="Biện pháp *" value={mitigation} onChangeText={setMitigation} placeholder="Nêu biện pháp giảm thiểu" />
        </View> : null}
      </ScrollView>

      {eligibleCount > 0 ? <View style={styles.bottomBar}>
          <Text style={styles.recipient}>Gửi tới Quản lý dự án · {projectName}</Text>
        <Button label={requestAction.label} disabled={selectedCount === 0 || !reason.trim() || !risk.trim() || !mitigation.trim() || submit.isPending || blockersQuery.isLoading || Boolean(blockersQuery.error)} onPress={() => void submitRequest()} />
      </View> : null}
    </View>
  );
}

function Field({ label, value, onChangeText, placeholder }: { label: string; value: string; onChangeText(value: string): void; placeholder: string }) {
  return <View style={styles.field}>
    <Text style={styles.label}>{label}</Text>
    <TextInput value={value} onChangeText={onChangeText} placeholder={placeholder} multiline maxLength={4000} style={styles.input} />
  </View>;
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: color.bgMuted },
  header: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, borderBottomWidth: 1, borderColor: color.border, backgroundColor: color.bg },
  back: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  backText: { color: color.text, fontSize: 30, lineHeight: 36 },
  headerText: { flex: 1, minWidth: 0 },
  headerTitle: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '700' },
  headerSubtitle: { color: color.textMuted, fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  scroll: { flex: 1 },
    content: { gap: 12, padding: 16, paddingBottom: 20 },
  card: { gap: 12, padding: 16, borderRadius: 12, backgroundColor: color.bg },
  lockedSection: { gap: 8, paddingTop: 12, borderTopWidth: 1, borderColor: color.border },
  sectionTitle: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '700' },
  choice: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, padding: 12, borderWidth: 1, borderColor: color.border, borderRadius: 10, backgroundColor: color.bg },
  choiceSelected: { borderWidth: 2, borderColor: color.primary, backgroundColor: color.primaryLight },
  lockedChoice: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, padding: 12, borderWidth: 1, borderColor: color.border, borderRadius: 10, backgroundColor: '#F3F4F6', opacity: 0.65 },
  choiceCopy: { flex: 1, gap: 4 },
    selectAction: { alignSelf: 'center', paddingHorizontal: 10, paddingVertical: 6, borderWidth: 1, borderColor: color.primary, borderRadius: 8, color: color.primary, fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '700' },
    selectActionSelected: { color: color.bg, backgroundColor: color.primary },
    lockedBadge: { alignSelf: 'center', color: color.textMuted, fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '600' },
  itemTitle: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '600' },
  body: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  muted: { color: color.textMuted, fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  lockedText: { color: '#92400E', fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  field: { gap: 6 },
  label: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '600' },
  input: { minHeight: 92, borderWidth: 1, borderColor: color.border, borderRadius: 8, padding: 12, color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 22, outlineWidth: 0 },
  bottomBar: { gap: 8, paddingHorizontal: 16, paddingVertical: 12, borderTopWidth: 1, borderColor: color.border, backgroundColor: color.bg },
    recipient: { color: color.textMuted, fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  message: { color: '#166534', fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  error: { padding: 12, color: '#991B1B', fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  loading: { flex: 1 },
  state: { padding: 16, color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24 },
});
