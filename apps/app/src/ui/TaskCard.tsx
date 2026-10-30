import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { TaskCardDto } from '@vinacon/shared';
import { fmtDue, fmtQty } from '../format';
import { Button } from './Button';
import { TaskStatusChip } from './TaskStatusChip';
import { WarningChips } from './WarningChips';
import { color } from './theme';

export function TaskCard({ task, onAction, onActionMenu, onPress, startRequiresConnection = false }: {
  task: TaskCardDto;
  onAction(action: string): void;
  onActionMenu?(): void;
  onPress?(): void;
  startRequiresConnection?: boolean;
}) {
  const primary = task.actions?.find((action) => action.primary
    && (action.enabled || (action.action === 'START' && action.blockers.length > 0)));
  const hasMenuActions = Boolean(onActionMenu && task.actions?.some((action) => !action.primary));
  const startOffline = primary?.action === 'START' && startRequiresConnection;
  return (
    <View style={styles.card}>
      <Pressable
        accessibilityRole={onPress ? 'button' : undefined}
        accessibilityLabel={onPress ? `Mở chi tiết Công việc ${task.code}` : undefined}
        disabled={!onPress}
        onPress={onPress}
        style={styles.details}
      >
        <View style={styles.head}><Text style={styles.code}>{task.code}</Text><TaskStatusChip status={task.status} /></View>
        <Text style={styles.title}>{task.name}</Text>
        <Text style={styles.meta}>{task.areaCode} · {task.areaName}</Text>
        <Text style={styles.meta}>{fmtDue(task)}</Text>
        {task.plannedQuantity !== null && task.unit ? <Text style={styles.meta}>{fmtQty(task.cumulativeQuantity, task.plannedQuantity, task.unit)}</Text> : null}
        <WarningChips warnings={task.warnings} />
      </Pressable>
        {task.firstDefect ? (
          <Pressable accessibilityRole="link" onPress={() => onAction('VIEW_DEFECT')}>
            <Text style={styles.defect}>Yêu cầu làm lại: {task.firstDefect.criterion} · Xem lỗi ›</Text>
          </Pressable>
        ) : null}
      {primary || hasMenuActions ? <View style={styles.actions}>
          {primary ? <Button
            label={startOffline ? `${primary.label} · Cần kết nối` : primary.label}
            kind={startOffline ? 'disabled' : 'primary'}
            disabled={startOffline}
            style={styles.primaryButton}
            onPress={() => onAction(primary.action)}
          /> : null}
          {hasMenuActions ? <Button label="Thao tác" kind="secondary" style={styles.menuButton} onPress={onActionMenu} /> : null}
      </View> : null}
      {task.cardNote ? <Text style={styles.meta}>{task.cardNote}</Text> : null}
    </View>
  );
}

  const styles = StyleSheet.create({
    card: { gap: 10, padding: 16, borderWidth: 1, borderColor: color.border, borderRadius: 10, backgroundColor: color.bg },
    details: { gap: 8 },
    head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
    actions: { flexDirection: 'row', gap: 8 },
    primaryButton: { flex: 1 },
    menuButton: { minWidth: 104 },
    code: { color: color.textMuted, fontWeight: '600' },
    title: { color: color.text, fontSize: 16, fontWeight: '700' },
    meta: { color: color.textMuted },
    defect: { color: '#991B1B', fontWeight: '600' },
  });
