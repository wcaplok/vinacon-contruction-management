import { StyleSheet, Text, View } from 'react-native';
import { WARNING_LABEL } from '@vinacon/shared';
import type { TaskCardDto } from '@vinacon/shared';
import { StatusChip } from './StatusChip';
import { color, font } from './theme';

export function WarningChips({ warnings, trackingLayout = false, webLayout = false }: { warnings: TaskCardDto['warnings']; trackingLayout?: boolean; webLayout?: boolean }) {
  const labels: { label: string; colorName: 'red' | 'orange' }[] = [];
  const blockingIssue = warnings.blockingIssue;
  if (warnings.overdue) labels.push({ label: WARNING_LABEL.OVERDUE, colorName: 'red' });
  if (warnings.dueSoon) labels.push({ label: WARNING_LABEL.DUE_SOON, colorName: 'orange' });
  if (blockingIssue) {
    labels.push({
      label: trackingLayout ? `${WARNING_LABEL.BLOCKING_ISSUE} · ${blockingIssue.daysOpen} ngày` : WARNING_LABEL.BLOCKING_ISSUE,
      colorName: 'orange',
    });
  }
  for (const warning of warnings.attention) labels.push({ label: WARNING_LABEL[warning], colorName: 'orange' });
  const chips = labels.map((item, index) => (
    <StatusChip
      key={`${item.label}-${index}`}
      label={item.label}
      colorName={item.colorName}
      numberOfLines={webLayout ? 1 : undefined}
      style={trackingLayout || webLayout ? [styles.trackingChip, { borderColor: color.status[item.colorName][1] }] : undefined}
    />
  ));

  if (webLayout && blockingIssue?.content.trim()) {
    return (
      <View style={styles.webStack}>
        <View style={styles.row}>{chips}</View>
        <Text numberOfLines={1} style={styles.webDetail}>
          Mở {blockingIssue.daysOpen} ngày: {blockingIssue.content}
        </Text>
      </View>
    );
  }

  return <View style={styles.row}>{chips}</View>;
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  trackingChip: { borderWidth: 1, borderColor: '#9A3412', borderRadius: 4 },
  webStack: { maxWidth: '100%', alignItems: 'flex-start', gap: 4, marginVertical: 5 },
  webDetail: { width: '100%', color: color.textMuted, fontFamily: font.family, fontSize: 12, lineHeight: 16 },
});
