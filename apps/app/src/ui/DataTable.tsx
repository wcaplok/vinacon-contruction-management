import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import { font } from './theme';

export interface DataColumn<T> { key: string; label: string; width?: number; interactiveContent?: boolean; render(row: T): React.ReactNode }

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
  const [availableWidth, setAvailableWidth] = useState(0);
  const baseColumnWidths = columns.map((column) => column.width ?? 120);
  const naturalTableWidth = baseColumnWidths.reduce((total, width) => total + width, 0);
  const preferredTableWidth = Math.max(naturalTableWidth, tableWidth ?? 0);
  const minimumTableWidth = columns.length * 80;
  const fillsAvailableWidth = preferredTableWidth >= 400;
  const resolvedTableWidth = availableWidth > 0
    ? fillsAvailableWidth
      ? Math.max(preferredTableWidth, availableWidth)
      : Math.max(minimumTableWidth, Math.min(preferredTableWidth, availableWidth))
    : preferredTableWidth;
  const widthScale = naturalTableWidth > 0 ? resolvedTableWidth / naturalTableWidth : 1;
  const columnWidths = baseColumnWidths.map((width) => width * widthScale);

  function measureTable(event: LayoutChangeEvent) {
    const nextWidth = Math.round(event.nativeEvent.layout.width);
    setAvailableWidth((currentWidth) => currentWidth === nextWidth ? currentWidth : nextWidth);
  }

  const renderedRows = rows.map((row, index) => {
    const key = getRowKey?.(row, index) ?? index;
    const rowBackgroundColor = getRowBackgroundColor?.(row);
    const cells = columns.map((column, columnIndex) => {
      const cellStyle = [
        styles.dataCell,
        rowBackgroundColor ? { backgroundColor: rowBackgroundColor } : null,
        { width: columnWidths[columnIndex] },
        { minHeight: rowHeight },
      ];
      const content = column.render(row);
      return onRowPress && !column.interactiveContent
        ? <Pressable key={column.key} accessibilityRole="button" accessibilityState={{ selected: Boolean(rowBackgroundColor) }} onPress={() => onRowPress(row)} style={cellStyle}>{content}</Pressable>
        : <View key={column.key} style={cellStyle}>{content}</View>;
    });

    return <View key={key} style={[styles.row, { minHeight: rowHeight }]}>{cells}</View>;
  });

  return (
    <View onLayout={measureTable} style={styles.container}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.scrollView} contentContainerStyle={styles.scrollContent}>
      <View style={{ width: resolvedTableWidth }}>
        <View style={styles.headerRow}>
          {columns.map((column, columnIndex) => (
          <View key={column.key} style={[styles.headerCell, { width: columnWidths[columnIndex] }]}>
                <Text style={styles.headerText}>{column.label}</Text>
              </View>
          ))}
        </View>
        {rows.length === 0 ? (
          <View style={[styles.emptyRow, { width: resolvedTableWidth }]}>
            <Text style={styles.emptyText}>{emptyLabel}</Text>
          </View>
          ) : renderedRows}
      </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { width: '100%', minWidth: 0, flexShrink: 1 },
  scrollView: { width: '100%', minWidth: 0, flexGrow: 1, flexShrink: 1 },
  scrollContent: { alignItems: 'flex-start' },
  headerRow: { minHeight: 40, flexDirection: 'row' },
  headerCell: { height: 40, justifyContent: 'center', paddingHorizontal: 12, backgroundColor: '#F3F4F6' },
  headerText: { color: '#5C5C5C', fontFamily: font.family, fontSize: 14, lineHeight: 20, fontWeight: '600' },
  row: { minHeight: 48, flexDirection: 'row', alignItems: 'stretch' },
  dataCell: { minHeight: 48, justifyContent: 'center', paddingVertical: 8, paddingHorizontal: 12, borderBottomWidth: 1, borderColor: '#D4D4D4', backgroundColor: '#FFFFFF' },
  emptyRow: { minHeight: 96, justifyContent: 'center', borderBottomWidth: 1, borderColor: '#D4D4D4', backgroundColor: '#FFFFFF' },
  emptyText: { paddingHorizontal: 12, color: '#5C5C5C', fontFamily: font.family, fontSize: 14, lineHeight: 20 },
});
