import { StyleSheet, View } from 'react-native';
import type { TaskCardDto } from '@vinacon/shared';
import { taskHealthWarningLabels } from '../task-health';
import { StatusChip } from './StatusChip';
import { color } from './theme';

export function WarningChips({ warnings, progressLabel, lateStart = false, trackingLayout = false, webLayout = false }: {
  warnings: TaskCardDto['warnings'];
  progressLabel?: TaskCardDto['progressLabel'];
  lateStart?: boolean;
  trackingLayout?: boolean;
  webLayout?: boolean;
}) {
  const blockingIssue = warnings.blockingIssue;
  const labels = taskHealthWarningLabels({
    progressLabel,
    lateStart,
    warnings: { overdue: warnings.overdue, dueSoon: warnings.dueSoon, blockingIssue: Boolean(blockingIssue), attention: warnings.attention },
  });
  const chips = labels.map((item, index) => (
    <StatusChip
      key={`${item.label}-${index}`}
      label={item.label}
      colorName={item.colorName}
      numberOfLines={webLayout ? 1 : undefined}
      style={trackingLayout || webLayout ? [styles.trackingChip, { borderColor: color.status[item.colorName][1] }] : undefined}
    />
  ));

  return <View style={styles.row}>{chips}</View>;
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  trackingChip: { borderWidth: 1, borderColor: '#9A3412', borderRadius: 4 },
});
