import { StyleSheet, Text, View } from 'react-native';
import type { TaskCardDto } from '@vinacon/shared';
import { fmtDue, fmtQty } from '../format';
import { Button } from './Button';
import { TaskStatusChip } from './TaskStatusChip';
import { WarningChips } from './WarningChips';
import { color } from './theme';

export function TaskCard({ task, onAction }: { task: TaskCardDto; onAction(action: string): void }) {
  const primary = task.actions?.find((action) => action.primary && action.enabled) ?? task.actions?.find((action) => action.enabled);
  return (
    <View style={styles.card}>
      <View style={styles.head}><Text style={styles.code}>{task.code}</Text><TaskStatusChip status={task.status} /></View>
      <Text style={styles.title}>{task.name}</Text>
      <Text style={styles.meta}>{fmtDue(task)}</Text>
      {task.plannedQuantity !== null && task.unit ? <Text style={styles.meta}>{fmtQty(task.cumulativeQuantity, task.plannedQuantity, task.unit)}</Text> : null}
      <WarningChips warnings={task.warnings} />
      {primary ? <Button label={primary.label} kind="primary" onPress={() => onAction(primary.action)} /> : null}
      {task.cardNote ? <Text style={styles.meta}>{task.cardNote}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({ card: { gap: 10, padding: 16, borderWidth: 1, borderColor: color.border, borderRadius: 10, backgroundColor: color.bg }, head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }, code: { color: color.textMuted, fontWeight: '600' }, title: { color: color.text, fontSize: 16, fontWeight: '700' }, meta: { color: color.textMuted } });
