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
}: {
  columns: DataColumn<T>[];
  rows: T[];
  onRowPress?(row: T): void;
  emptyLabel?: string;
  tableWidth?: number;
  getRowKey?(row: T, index: number): string | number;
}) {
  const renderedRows = rows.map((row, index) => {
    const key = getRowKey?.(row, index) ?? index;
    const cells = columns.map((column) => (
      <View key={column.key} style={[styles.dataCell, { width: column.width ?? 120 }]}>
        {column.render(row)}
      </View>
    ));

    return onRowPress
      ? <Pressable key={key} accessibilityRole="button" onPress={() => onRowPress(row)} style={styles.row}>{cells}</Pressable>
      : <View key={key} style={styles.row}>{cells}</View>;
  });

  return (
    <ScrollView horizontal showsHorizontalScrollIndicator style={styles.scrollView} contentContainerStyle={styles.scrollContent}>
      <View style={tableWidth ? { width: tableWidth } : undefined}>
        <View style={styles.headerRow}>
          {columns.map((column) => (
            <Text key={column.key} style={[styles.header, { width: column.width ?? 120 }]}>{column.label}</Text>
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
  headerRow: { height: 40, flexDirection: 'row' },
  header: { height: 40, paddingHorizontal: 12, paddingVertical: 10, color: '#5C5C5C', backgroundColor: '#F3F4F6', fontFamily: font.family, fontSize: 14, lineHeight: 20, fontWeight: '600' },
  row: { height: 48, flexDirection: 'row' },
  dataCell: { height: 48, justifyContent: 'center', paddingHorizontal: 12, borderBottomWidth: 1, borderColor: '#D4D4D4', backgroundColor: '#FFFFFF' },
  emptyRow: { height: 96, justifyContent: 'center', borderBottomWidth: 1, borderColor: '#D4D4D4', backgroundColor: '#FFFFFF' },
  emptyText: { paddingHorizontal: 12, color: '#5C5C5C', fontFamily: font.family, fontSize: 14, lineHeight: 20 },
});
