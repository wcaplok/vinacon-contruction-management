import { LIST_VIEW_LABEL, TASK_LIST_VIEW_LABEL, type ListView, type ListViewCounts } from '@vinacon/shared';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { color, font } from './theme';

export function RetainedListTabs({
  value,
  counts,
  onChange,
  taskLabels = false,
  labels: customLabels,
  variant = 'scroll',
}: {
  value: ListView;
  counts?: ListViewCounts;
  onChange(view: ListView): void;
  taskLabels?: boolean;
  labels?: Record<ListView, string>;
  variant?: 'scroll' | 'wrap';
}) {
  const labels = customLabels ?? (taskLabels ? TASK_LIST_VIEW_LABEL : LIST_VIEW_LABEL);
  const items: Array<{ view: ListView; count: number | undefined }> = [
    { view: 'OPEN', count: counts?.open },
    { view: 'PROCESSED', count: counts?.processed },
    { view: 'ALL', count: counts?.total },
  ];

  const tabs = items.map(({ view, count }) => (
    <Pressable
      key={view}
      accessibilityRole="tab"
      accessibilityState={{ selected: value === view }}
      onPress={() => onChange(view)}
      style={[styles.tab, variant === 'wrap' && styles.wrappedTab, value === view && styles.selected]}
    >
      <Text style={[styles.label, variant === 'wrap' && styles.wrappedLabel, value === view && styles.selectedLabel]}>{labels[view]}{count === undefined ? '' : ` (${count})`}</Text>
    </Pressable>
  ));

  if (variant === 'wrap') {
    return <View style={styles.wrappedRow} accessibilityRole="tablist">{tabs}</View>;
  }

  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={Platform.OS === 'web'}
      style={styles.scroll}
      contentContainerStyle={styles.row}
      accessibilityRole="tablist"
    >
      {tabs}
    </ScrollView>
  );
}

export function ProcessedTaskSearchHint({
  query,
  counts,
  onView,
}: {
  query: string;
  counts: ListViewCounts;
  onView(): void;
}) {
  if (!query.trim() || counts.open !== 0 || counts.processed === 0) return null;
  return (
    <View style={styles.hint}>
      <Text style={styles.hintText}>Có {counts.processed} Công việc đã xong khớp từ khóa</Text>
      <Pressable accessibilityRole="button" onPress={onView}>
        <Text style={styles.hintLink}>Xem</Text>
      </Pressable>
    </View>
  );
}

export function ProcessedListSearchHint({ query, counts, onView }: { query: string; counts: ListViewCounts; onView(): void }) {
  if (!query.trim() || counts.open !== 0 || counts.processed === 0) return null;
  return (
    <View style={styles.hint}>
      <Text style={styles.hintText}>Có {counts.processed} mục đã xử lý khớp từ khóa</Text>
      <Pressable accessibilityRole="button" onPress={onView}>
        <Text style={styles.hintLink}>Xem</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  scroll: { height: 48, flexGrow: 0, flexShrink: 0, alignSelf: 'stretch' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 2 },
  tab: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 14, borderWidth: 1, borderColor: color.border, borderRadius: 22, backgroundColor: color.bg },
  selected: { borderColor: color.primary, backgroundColor: color.primaryLight },
  label: { color: color.textMuted, fontFamily: font.family, fontSize: 14, lineHeight: 20, fontWeight: '500' },
  selectedLabel: { color: color.primary, fontWeight: '700' },
  wrappedRow: { width: '100%', minWidth: 0, flexDirection: 'row', alignItems: 'stretch', gap: 4, padding: 4, borderRadius: 8, backgroundColor: '#F3F4F6' },
  wrappedTab: { flex: 1, minWidth: 0, minHeight: 40, alignItems: 'center', paddingHorizontal: 4, paddingVertical: 4, borderColor: 'transparent', borderRadius: 6, backgroundColor: 'transparent' },
  wrappedLabel: { flexShrink: 1, textAlign: 'center', fontSize: 12, lineHeight: 16 },
  hint: { flexDirection: 'row', alignItems: 'center', gap: 6, padding: 12, borderRadius: 8, backgroundColor: color.primaryLight },
  hintText: { color: color.text, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  hintLink: { color: color.primary, fontFamily: font.family, fontSize: 14, lineHeight: 20, fontWeight: '700' },
});
