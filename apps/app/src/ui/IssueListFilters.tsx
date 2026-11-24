import { LIST_VIEW_LABEL, LIST_VIEWS, type ListView, type ListViewCounts } from '@vinacon/shared';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { color, font } from './theme';

export type IssueMineFilter = 'HANDLING' | 'REPORTED' | 'ALL';

const mineFilters: Array<{ value: IssueMineFilter; label: string }> = [
  { value: 'HANDLING', label: 'Tôi xử lý' },
  { value: 'REPORTED', label: 'Tôi ghi' },
  { value: 'ALL', label: 'Mọi người' },
];

export function IssueListFilters({
  view,
  counts,
  mineCounts,
  mine,
  onViewChange,
  onMineChange,
}: {
  view: ListView;
  counts?: Partial<ListViewCounts>;
  mineCounts?: Partial<Record<IssueMineFilter, number>>;
  mine: IssueMineFilter;
  onViewChange(view: ListView): void;
  onMineChange(mine: IssueMineFilter): void;
}) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={styles.scroll}
      contentContainerStyle={styles.row}
      accessibilityLabel="Bộ lọc vướng mắc"
    >
      <View style={styles.group} accessibilityRole="tablist" accessibilityLabel="Trạng thái">
        {LIST_VIEWS.map((value) => {
          const countKey = value === 'OPEN' ? 'open' : value === 'PROCESSED' ? 'processed' : 'total';
          const count = counts?.[countKey];
          return (
            <Pressable
              key={value}
              accessibilityRole="tab"
              accessibilityState={{ selected: view === value }}
              onPress={() => onViewChange(value)}
              style={[styles.tab, view === value && styles.selected]}
            >
              <Text style={[styles.label, view === value && styles.selectedLabel]}>{LIST_VIEW_LABEL[value]}{count === undefined ? '' : ` (${count})`}</Text>
            </Pressable>
          );
        })}
      </View>
      <View style={styles.divider} accessible={false} />
      <View style={styles.group} accessibilityRole="tablist" accessibilityLabel="Người liên quan">
        {mineFilters.map(({ value, label }) => {
          const count = mineCounts?.[value];
          return (
            <Pressable
              key={value}
              accessibilityRole="tab"
              accessibilityState={{ selected: mine === value }}
              onPress={() => onMineChange(value)}
              style={[styles.tab, mine === value && styles.selected]}
            >
              <Text style={[styles.label, mine === value && styles.selectedLabel]}>{label}{count === undefined ? '' : ` (${count})`}</Text>
            </Pressable>
          );
        })}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { height: 48, flexGrow: 0, flexShrink: 0, alignSelf: 'stretch' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 8, borderBottomWidth: 1, borderColor: color.border },
  group: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  divider: { width: 1, height: 24, backgroundColor: color.border },
  tab: { minHeight: 48, flexShrink: 0, justifyContent: 'center', paddingHorizontal: 2, borderBottomWidth: 2, borderColor: 'transparent' },
  selected: { borderColor: color.primary },
  label: { color: color.textMuted, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  selectedLabel: { color: color.primary, fontWeight: '700' },
});
