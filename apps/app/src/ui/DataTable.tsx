import { useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import { color, font } from './theme';
import { getNextTableSort, sortTableRows, type TableSort, type TableSortValue } from './table-sort';

export interface DataColumn<T> {
  key: string;
  label: string;
  width?: number;
  interactiveContent?: boolean;
  sortValue?(row: T): TableSortValue;
  render(row: T): React.ReactNode;
}

export function DataTable<T>({
  columns,
  rows,
  onRowPress,
  emptyLabel = 'Chưa có dữ liệu.',
  tableWidth,
  getRowKey,
  getRowBackgroundColor,
  getRowOpacity,
  rowHeight = 48,
  sorting,
  pagination,
  serverSorted = false,
}: {
  columns: DataColumn<T>[];
  rows: T[];
  onRowPress?(row: T): void;
  emptyLabel?: string;
  tableWidth?: number;
  getRowKey?(row: T, index: number): string | number;
  getRowBackgroundColor?(row: T): string | undefined;
  getRowOpacity?(row: T): number | undefined;
  rowHeight?: number;
  sorting?: { value: TableSort | null; onChange(sort: TableSort | null): void };
  pagination?: { page: number; pageSize: number; onSort?(): void };
  serverSorted?: boolean;
}) {
  const [availableWidth, setAvailableWidth] = useState(0);
  const [localSort, setLocalSort] = useState<TableSort | null>(null);
  const isWeb = Platform.OS === 'web';
  const sort = sorting ? sorting.value : localSort;
  const sortColumn = isWeb && sort ? columns.find((column) => column.key === sort.key) : undefined;
  const orderedRows = !serverSorted && sort && sortColumn?.sortValue ? sortTableRows(rows, sortColumn.sortValue, sort.direction) : rows;
  const firstIndex = pagination ? (pagination.page - 1) * pagination.pageSize : 0;
  const visibleRows = pagination ? orderedRows.slice(firstIndex, firstIndex + pagination.pageSize) : orderedRows;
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

  const renderedRows = visibleRows.map((row, index) => {
    const sourceIndex = firstIndex + index;
    const key = getRowKey?.(row, sourceIndex) ?? sourceIndex;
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
        ? <View key={column.key} role={isWeb ? 'cell' : undefined} style={{ width: columnWidths[columnIndex] }}>
          <Pressable accessibilityRole="button" accessibilityState={{ selected: Boolean(rowBackgroundColor) }} onPress={() => onRowPress(row)} style={[cellStyle, styles.rowButton]}>{content}</Pressable>
        </View>
        : <View key={column.key} role={isWeb ? 'cell' : undefined} style={cellStyle}>{content}</View>;
    });

    return <View key={key} role={isWeb ? 'row' : undefined} style={[styles.row, { minHeight: rowHeight }, getRowOpacity ? { opacity: getRowOpacity(row) } : null]}>{cells}</View>;
  });

  function changeSort(key: string) {
    const next = getNextTableSort(sort, key);
    if (sorting) sorting.onChange(next);
    else setLocalSort(next);
    pagination?.onSort?.();
  }

  return (
    <View onLayout={measureTable} style={styles.container}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.scrollView} contentContainerStyle={styles.scrollContent}>
      <View role={isWeb ? 'table' : undefined} style={{ width: resolvedTableWidth }}>
        <View role={isWeb ? 'row' : undefined} style={styles.headerRow}>
          {columns.map((column, columnIndex) => {
            const direction = sortColumn === column ? sort?.direction : undefined;
            const sortable = isWeb && Boolean(column.sortValue);
            const nextAction = direction === 'descending' ? 'trở về thứ tự mặc định'
              : direction === 'ascending' ? 'sắp xếp giảm dần' : 'sắp xếp tăng dần';
            return <View
              key={column.key}
              role={isWeb ? 'columnheader' : undefined}
              aria-sort={direction}
              style={[styles.headerCell, { width: columnWidths[columnIndex] }]}
            >
              {sortable ? <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${column.label} – ${nextAction}`}
                onPress={() => changeSort(column.key)}
                style={({ pressed }) => [styles.sortButton, direction && styles.sortedHeader, pressed && styles.sortedHeader]}
              >
                <Text style={[styles.headerText, styles.sortLabel, direction && styles.sortActive]}>{column.label}</Text>
                <View aria-hidden style={styles.sortIcon}>
                  {direction !== 'descending' && <View style={[styles.caret, styles.caretUp, direction && styles.activeUp]} />}
                  {direction !== 'ascending' && <View style={[styles.caret, styles.caretDown, direction && styles.activeDown]} />}
                </View>
              </Pressable> : <Text style={[styles.headerText, styles.staticLabel]}>{column.label}</Text>}
            </View>;
          })}
        </View>
        {visibleRows.length === 0 ? (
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
  headerRow: { minHeight: 40, flexDirection: 'row', alignItems: 'stretch' },
  headerCell: { justifyContent: 'center', backgroundColor: color.bgMuted },
  headerText: { color: '#5C5C5C', fontFamily: font.family, fontSize: 14, lineHeight: 20, fontWeight: '600' },
  staticLabel: { paddingHorizontal: 12, paddingVertical: 8 },
  sortButton: { flex: 1, minHeight: 40, paddingHorizontal: 12, paddingVertical: 8, flexDirection: 'row', alignItems: 'center', gap: 5 },
  sortLabel: { flexShrink: 1 },
  sortIcon: { width: 12, height: 16, alignItems: 'center', justifyContent: 'center', gap: 2, flexShrink: 0 },
  caret: { width: 0, height: 0, borderLeftWidth: 4, borderRightWidth: 4, borderColor: 'transparent' },
  caretUp: { borderBottomWidth: 5, borderBottomColor: color.textMuted },
  caretDown: { borderTopWidth: 5, borderTopColor: color.textMuted },
  activeUp: { borderBottomColor: color.primary },
  activeDown: { borderTopColor: color.primary },
  sortedHeader: { backgroundColor: color.primaryLight },
  sortActive: { color: color.primary },
  rowButton: { flex: 1 },
  row: { minHeight: 48, flexDirection: 'row', alignItems: 'stretch' },
  dataCell: { minHeight: 48, justifyContent: 'center', paddingVertical: 8, paddingHorizontal: 12, borderBottomWidth: 1, borderColor: '#D4D4D4', backgroundColor: '#FFFFFF' },
  emptyRow: { minHeight: 96, justifyContent: 'center', borderBottomWidth: 1, borderColor: '#D4D4D4', backgroundColor: '#FFFFFF' },
  emptyText: { paddingHorizontal: 12, color: '#5C5C5C', fontFamily: font.family, fontSize: 14, lineHeight: 20 },
});
