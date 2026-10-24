import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { color } from './theme';

export interface DataColumn<T> { key: string; label: string; width?: number; render(row: T): React.ReactNode }

export function DataTable<T>({ columns, rows, onRowPress }: { columns: DataColumn<T>[]; rows: T[]; onRowPress?(row: T): void }) {
  return (
    <ScrollView horizontal>
      <View>
        <View style={styles.row}>
          {columns.map((column) => <Text key={column.key} style={[styles.header, column.width ? { width: column.width } : styles.cell]}>{column.label}</Text>)}
        </View>
        {rows.length === 0 ? <Text style={styles.empty}>Chưa có</Text> : rows.map((row, index) => (
            <Pressable key={index} accessibilityRole={onRowPress ? 'button' : undefined} disabled={!onRowPress} onPress={() => onRowPress?.(row)} style={styles.row}>
            {columns.map((column) => <View key={column.key} style={[column.width ? { width: column.width } : styles.cell, styles.dataCell]}>{column.render(row)}</View>)}
            </Pressable>
        ))}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({ row: { flexDirection: 'row', borderBottomWidth: 1, borderColor: color.border }, header: { padding: 12, fontWeight: '700', color: color.text, backgroundColor: color.bgMuted }, cell: { minWidth: 120, flex: 1 }, dataCell: { padding: 12, justifyContent: 'center' }, empty: { padding: 24, color: color.textMuted, textAlign: 'center' } });
