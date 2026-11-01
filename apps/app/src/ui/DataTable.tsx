import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { font } from './theme';

export interface DataColumn<T> { key: string; label: string; width?: number; render(row: T): React.ReactNode }

export function DataTable<T>({
  columns,
  rows,
  onRowPress,
  emptyLabel = 'Chưa có dữ liệu.',
  tableWidth,
  getRowKey,
  getRowBackgroundColor,
  rowHeight = 48,
}: {
  columns: DataColumn<T>[];
  rows: T[];
  onRowPress?(row: T): void;
  emptyLabel?: string;
  tableWidth?: number;
  getRowKey?(row: T, index: number): string | number;
  getRowBackgroundColor?(row: T): string | undefined;
    rowHeight?: number;
}) {
  const renderedRows = rows.map((row, index) => {
    const key = getRowKey?.(row, index) ?? index;
    const rowBackgroundColor = getRowBackgroundColor?.(row);
    const cells = columns.map((column) => (
        <View
          key={column.key}
          style={[
            styles.dataCell,
            rowBackgroundColor ? { backgroundColor: rowBackgroundColor } : null,
            { width: column.width ?? 120 },
              { minHeight: rowHeight },
          ]}
        >
        {column.render(row)}
      </View>
    ));

    return onRowPress
        ? <Pressable key={key} accessibilityRole="button" onPress={() => onRowPress(row)} style={[styles.row, { minHeight: rowHeight }]}>{cells}</Pressable>
        : <View key={key} style={[styles.row, { minHeight: rowHeight }]}>{cells}</View>;
  });

  return (
    <ScrollView horizontal showsHorizontalScrollIndicator style={styles.scrollView} contentContainerStyle={styles.scrollContent}>
      <View style={tableWidth ? { width: tableWidth } : undefined}>
        <View style={styles.headerRow}>
          {columns.map((column) => (
          <View key={column.key} style={[styles.headerCell, { width: column.width ?? 120 }]}>
                <Text style={styles.headerText}>{column.label}</Text>
              </View>
          ))}
        </View>
        {rows.length === 0 ? (
          <View style={[styles.emptyRow, tableWidth ? { width: tableWidth } : undefined]}>
            <Text style={styles.emptyText}>{emptyLabel}</Text>
          </View>
          ) : renderedRows}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scrollView: { flexGrow: 0, flexShrink: 0 },
  scrollContent: { alignItems: 'flex-start' },
  headerRow: { minHeight: 40, flexDirection: 'row' },
  headerCell: { height: 40, justifyContent: 'center', paddingHorizontal: 12, backgroundColor: '#F3F4F6' },
  headerText: { color: '#5C5C5C', fontFamily: font.family, fontSize: 14, lineHeight: 20, fontWeight: '600' },
  row: { minHeight: 48, flexDirection: 'row', alignItems: 'stretch' },
  dataCell: { minHeight: 48, justifyContent: 'center', paddingVertical: 8, paddingHorizontal: 12, borderBottomWidth: 1, borderColor: '#D4D4D4', backgroundColor: '#FFFFFF' },
  emptyRow: { minHeight: 96, justifyContent: 'center', borderBottomWidth: 1, borderColor: '#D4D4D4', backgroundColor: '#FFFFFF' },
  emptyText: { paddingHorizontal: 12, color: '#5C5C5C', fontFamily: font.family, fontSize: 14, lineHeight: 20 },
});
