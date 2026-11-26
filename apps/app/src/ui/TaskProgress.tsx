import { StyleSheet, Text, View } from 'react-native';
import { TASK_PLAN_LABEL, TASK_PLAN_LABEL_SHORT } from '@vinacon/shared';
import { fmtQty } from '../format';
import { taskPercentages, clampPercent } from '../task-health';
import { color, font } from './theme';

export function TaskProgress({ actualPercent, plannedPercent, progressLabel, cumulativeQuantity, plannedQuantity, unit, planLabel = TASK_PLAN_LABEL, compact = false, trackWidth = 120 }: {
  actualPercent: number | null;
  plannedPercent: number | null;
  progressLabel?: string;
  cumulativeQuantity?: number;
  plannedQuantity?: number | null;
  unit?: string | null;
  planLabel?: typeof TASK_PLAN_LABEL | typeof TASK_PLAN_LABEL_SHORT;
  compact?: boolean;
  trackWidth?: number | '100%';
}) {
  const quantity = unit && plannedQuantity !== null && plannedQuantity !== undefined && cumulativeQuantity !== undefined
    ? fmtQty(cumulativeQuantity, plannedQuantity, unit)
    : null;
  const fillColor = progressLabel === 'ON_TRACK' ? '#16A34A' : '#F97316';

  return <View style={[styles.row, compact && styles.compactRow]}>
    <View style={[styles.track, { width: compact ? '100%' : trackWidth }]}>
      {actualPercent !== null ? <View style={[styles.fill, { width: `${clampPercent(actualPercent)}%`, backgroundColor: fillColor }]} /> : null}
    </View>
    <Text style={[styles.text, compact && styles.compactText]}>
      {taskPercentages({ actualPercent, plannedPercent }, planLabel)}{quantity ? ` · ${quantity}` : ''}
    </Text>
  </View>;
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  compactRow: { alignItems: 'flex-start', flexDirection: 'column', gap: 6 },
  track: { width: 104, height: 6, overflow: 'hidden', borderRadius: 4, backgroundColor: '#E2E8F0' },
  fill: { height: 6, borderRadius: 4 },
  text: { color: color.textMuted, fontFamily: font.family, fontSize: 13, lineHeight: 18 },
  compactText: { fontSize: 16, lineHeight: 24 },
});
