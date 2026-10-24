import { StyleSheet, Text, View } from 'react-native';
import { WARNING_LABEL } from '@vinacon/shared';
import type { TaskCardDto } from '@vinacon/shared';
import { StatusChip } from './StatusChip';

export function WarningChips({ warnings }: { warnings: TaskCardDto['warnings'] }) {
  const labels: { label: string; colorName: 'red' | 'orange' }[] = [];
  if (warnings.overdue) labels.push({ label: WARNING_LABEL.OVERDUE, colorName: 'red' });
  if (warnings.dueSoon) labels.push({ label: WARNING_LABEL.DUE_SOON, colorName: 'orange' });
  if (warnings.blockingIssue) labels.push({ label: WARNING_LABEL.BLOCKING_ISSUE, colorName: 'orange' });
  for (const warning of warnings.attention) labels.push({ label: WARNING_LABEL[warning], colorName: 'orange' });
  return <View style={styles.row}>{labels.map((item, index) => <StatusChip key={`${item.label}-${index}`} label={item.label} colorName={item.colorName} />)}</View>;
}

const styles = StyleSheet.create({ row: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 } });
