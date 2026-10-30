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
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { z } from 'zod';
import { useCmd, useQ } from '../../../../src/api/hooks';
import { useSession } from '../../../../src/session';
import { Button } from '../../../../src/ui/Button';
import { color, font } from '../../../../src/ui/theme';

const SCREEN = SCREENS.find((screen) => screen.code === 'MH-M04')!;
const blockersSchema = z.array(blockerSchema);
// These statuses are the SRS-approved states for a predecessor exception; values come from the shared enum.
const eligiblePredecessorStatuses = new Set<string>([TASK_STATUSES[4], TASK_STATUSES[6], TASK_STATUSES[7]]);
const eligiblePredecessorLabels = [TASK_STATUS_LABEL[TASK_STATUSES[4]], TASK_STATUS_LABEL[TASK_STATUSES[6]], TASK_STATUS_LABEL[TASK_STATUSES[7]]].join(', ');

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
  const safetyGroup = CHECKLIST_GROUPS[CHECKLIST_GROUPS.length - 1];
  const requestableChecklist = task?.checklist.filter((item) =>
    checklistBlockerIds.has(item.itemId)
      && item.isMandatory
      && !item.waived
      && item.group !== safetyGroup
      && item.result === CHECKLIST_RESULTS[1],
  ) ?? [];
  const safetyChecklist = task?.checklist.filter((item) =>
    checklistBlockerIds.has(item.itemId) && item.group === safetyGroup,
  ) ?? [];
  const eligiblePredecessors = task?.predecessors.filter((item) => eligiblePredecessorStatuses.has(item.status)) ?? [];
  const ineligiblePredecessors = task?.predecessors.filter((item) => !eligiblePredecessorStatuses.has(item.status)) ?? [];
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
      setMessage('Đã gửi yêu cầu ngoại lệ cho Quản lý dự án.');
      router.replace(`/m/tasks/${task.id}` as never);
    } catch (cause) {
      setErrorMessage(cause instanceof Error ? cause.message : 'Không thể gửi yêu cầu ngoại lệ.');
    }
  }

  const selectedCount = checklistItemIds.length + predecessorTaskIds.length;

  if (!validTaskId) return <Text style={styles.state}>Không tìm thấy Công việc.</Text>;
  if (taskQuery.isLoading) return <ActivityIndicator style={styles.loading} color={color.primary} />;
  if (taskQuery.error || !task) return <Text accessibilityRole="alert" style={styles.error}>{taskQuery.error instanceof Error ? taskQuery.error.message : 'Không tải được Công việc.'}</Text>;
  if (me?.channel !== 'MOBILE' || !requestAction?.enabled) return <Text style={styles.state}>{requestAction?.disabledReason ?? 'Chưa thể xin ngoại lệ cho Công việc này.'}</Text>;

  return (
    <View style={styles.page}>
      <View style={styles.header}>
        <Pressable accessibilityRole="button" accessibilityLabel="Quay lại Công việc" onPress={() => router.push(`/m/tasks/${task.id}` as never)} style={styles.back}>
          <Text style={styles.backText}>‹</Text>
        </Pressable>
        <View style={styles.headerText}>
          <Text numberOfLines={1} style={styles.headerTitle}>{SCREEN.name} · {task.code}</Text>
          <Text numberOfLines={1} style={styles.headerSubtitle}>{task.name}</Text>
        </View>
      </View>

      <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
        {message ? <Text accessibilityLiveRegion="polite" style={styles.message}>{message}</Text> : null}
        {errorMessage ? <Text accessibilityRole="alert" style={styles.error}>{errorMessage}</Text> : null}
        {blockersQuery.error ? <Text accessibilityRole="alert" style={styles.error}>{blockersQuery.error instanceof Error ? blockersQuery.error.message : 'Không tải được điều kiện bắt đầu.'}</Text> : null}

        <View style={styles.introCard}>
          <Text style={styles.introTitle}>Công việc {task.code} · {task.name}</Text>
          <Text style={styles.body}>Yêu cầu chỉ áp dụng cho điều kiện phù hợp. Mốc kiểm trước thi công và mục an toàn vẫn phải đạt theo quy định.</Text>
        </View>

        {blockersQuery.isLoading ? <ActivityIndicator color={color.primary} /> : null}
        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Checklist bắt buộc chưa đạt</Text>
          {requestableChecklist.length === 0 && safetyChecklist.length === 0 ? <Text style={styles.muted}>Không có mục checklist phù hợp để xin ngoại lệ.</Text> : null}
          {requestableChecklist.map((item) => {
            const selected = checklistItemIds.includes(item.itemId);
            return <Pressable key={item.itemId} accessibilityRole="checkbox" accessibilityState={{ checked: selected }} onPress={() => toggleId(item.itemId, checklistItemIds, setChecklistItemIds)} style={[styles.choice, selected && styles.choiceSelected]}>
              <View style={[styles.checkbox, selected && styles.checkboxSelected]}>{selected ? <Text style={styles.checkmark}>✓</Text> : null}</View>
              <View style={styles.choiceCopy}>
                <Text style={styles.itemTitle}>{CHECKLIST_GROUP_LABEL[item.group]} · {CHECKLIST_RESULT_LABEL[item.result!]}</Text>
                <Text style={styles.body}>{item.content}</Text>
              </View>
            </Pressable>;
          })}
          {safetyChecklist.map((item) => <View key={item.itemId} style={styles.lockedChoice}>
            <Text style={styles.lock}>🔒</Text>
            <View style={styles.choiceCopy}>
              <Text style={styles.itemTitle}>{CHECKLIST_GROUP_LABEL[item.group]} · Không thể miễn</Text>
              <Text style={styles.body}>{item.content}</Text>
              <Text style={styles.lockedText}>Mục an toàn bắt buộc phải đạt.</Text>
            </View>
          </View>)}
        </View>

        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Việc tiền nhiệm</Text>
          {task.predecessors.length === 0 ? <Text style={styles.muted}>Công việc không có việc tiền nhiệm.</Text> : null}
          {eligiblePredecessors.map((item) => {
            const selected = predecessorTaskIds.includes(item.id);
            return <Pressable key={item.id} accessibilityRole="checkbox" accessibilityState={{ checked: selected }} onPress={() => toggleId(item.id, predecessorTaskIds, setPredecessorTaskIds)} style={[styles.choice, selected && styles.choiceSelected]}>
              <View style={[styles.checkbox, selected && styles.checkboxSelected]}>{selected ? <Text style={styles.checkmark}>✓</Text> : null}</View>
              <View style={styles.choiceCopy}>
                <Text style={styles.itemTitle}>{item.code} · {item.name}</Text>
                <Text style={styles.muted}>{TASK_STATUS_LABEL[item.status]}</Text>
              </View>
            </Pressable>;
          })}
          {ineligiblePredecessors.map((item) => <View key={item.id} style={styles.lockedChoice}>
            <Text style={styles.lock}>🔒</Text>
            <View style={styles.choiceCopy}>
              <Text style={styles.itemTitle}>{item.code} · {item.name}</Text>
              <Text style={styles.muted}>{TASK_STATUS_LABEL[item.status]}</Text>
              <Text style={styles.lockedText}>Chỉ xin ngoại lệ khi việc tiền nhiệm ở trạng thái: {eligiblePredecessorLabels}.</Text>
            </View>
          </View>)}
        </View>

        <View style={styles.lockedCard}>
          <Text style={styles.sectionTitle}>Mốc kiểm trước thi công · Không thể miễn</Text>
          <Text style={styles.body}>Các mốc kiểm trước thi công vẫn phải được QC kiểm và đạt trước khi bắt đầu.</Text>
        </View>

        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Thông tin yêu cầu</Text>
          <Field label="Lý do xin ngoại lệ *" value={reason} onChangeText={setReason} placeholder="Nêu điều kiện cần xin ngoại lệ và lý do" />
          <Field label="Rủi ro nếu tiếp tục *" value={risk} onChangeText={setRisk} placeholder="Mô tả rủi ro có thể phát sinh" />
          <Field label="Biện pháp giảm thiểu *" value={mitigation} onChangeText={setMitigation} placeholder="Nêu biện pháp kiểm soát và người thực hiện" />
        </View>
      </ScrollView>

      <View style={styles.bottomBar}>
        <Text style={styles.selectedCount}>Đã chọn {selectedCount} điều kiện</Text>
        <Button label={requestAction.label} disabled={selectedCount === 0 || !reason.trim() || !risk.trim() || !mitigation.trim() || submit.isPending || blockersQuery.isLoading || Boolean(blockersQuery.error)} onPress={() => void submitRequest()} />
      </View>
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
  headerSubtitle: { color: color.textMuted, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  scroll: { flex: 1 },
  content: { gap: 12, padding: 16, paddingBottom: 20 },
  introCard: { gap: 8, padding: 16, borderRadius: 12, backgroundColor: color.bg },
  introTitle: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '700' },
  card: { gap: 12, padding: 16, borderRadius: 12, backgroundColor: color.bg },
  lockedCard: { gap: 8, padding: 16, borderWidth: 1, borderColor: '#FCD34D', borderRadius: 12, backgroundColor: '#FFFBEB' },
  sectionTitle: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '700' },
  choice: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, padding: 12, borderWidth: 1, borderColor: color.border, borderRadius: 10, backgroundColor: color.bg },
  choiceSelected: { borderWidth: 2, borderColor: color.primary, backgroundColor: color.primaryLight },
  lockedChoice: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, padding: 12, borderWidth: 1, borderColor: color.border, borderRadius: 10, backgroundColor: '#F3F4F6' },
  checkbox: { width: 22, height: 22, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: color.border, borderRadius: 4, backgroundColor: color.bg },
  checkboxSelected: { borderColor: color.primary, backgroundColor: color.primary },
  checkmark: { color: color.bg, fontSize: 15, lineHeight: 20, fontWeight: '700' },
  lock: { fontSize: 17, lineHeight: 22 },
  choiceCopy: { flex: 1, gap: 4 },
  itemTitle: { color: color.text, fontFamily: font.family, fontSize: 14, lineHeight: 20, fontWeight: '600' },
  body: { color: color.text, fontFamily: font.family, fontSize: 14, lineHeight: 21 },
  muted: { color: color.textMuted, fontFamily: font.family, fontSize: 13, lineHeight: 19 },
  lockedText: { color: '#92400E', fontFamily: font.family, fontSize: 13, lineHeight: 19 },
  field: { gap: 6 },
  label: { color: color.text, fontFamily: font.family, fontSize: 14, lineHeight: 20, fontWeight: '600' },
  input: { minHeight: 92, borderWidth: 1, borderColor: color.border, borderRadius: 8, padding: 12, color: color.text, fontFamily: font.family, fontSize: 15, lineHeight: 22, outlineWidth: 0 },
  bottomBar: { gap: 8, paddingHorizontal: 16, paddingVertical: 12, borderTopWidth: 1, borderColor: color.border, backgroundColor: color.bg },
  selectedCount: { color: color.textMuted, fontFamily: font.family, fontSize: 13, lineHeight: 18 },
  message: { color: '#166534', fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  error: { padding: 12, color: '#991B1B', fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  loading: { flex: 1 },
  state: { padding: 16, color: color.text, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
});
