import { useState } from 'react';
import { Modal, StyleSheet, Text, View } from 'react-native';
import { Button } from './Button';
import { color, font } from './theme';

interface ExcelExportDialogProps {
  visible: boolean;
  reportTitle: string;
  filterSummary: string;
  onCancel(): void;
  onExport(): Promise<void>;
}

export function ExcelExportDialog({ visible, reportTitle, filterSummary, onCancel, onExport }: ExcelExportDialogProps) {
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(): Promise<void> {
    if (exporting) return;
    setExporting(true);
    setError(null);
    try {
      await onExport();
      onCancel();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không xuất được tệp Excel.');
    } finally {
      setExporting(false);
    }
  }

  return (
    <Modal transparent visible={visible} animationType="fade" onRequestClose={onCancel}>
      <View style={styles.overlay}>
        <View style={styles.dialog} accessibilityViewIsModal>
          <Text style={styles.title}>{`Xuất Excel – ${reportTitle}`}</Text>
          <Text style={styles.message}>{`Phạm vi theo bộ lọc đang xem: ${filterSummary}.`}</Text>
          <Text style={styles.helper}>File ghi người xuất và thời điểm xuất.</Text>
          {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
          <View style={styles.actions}>
            <Button size="compact" kind="secondary" label="Quay lại" disabled={exporting} onPress={onCancel} />
            <Button size="compact" label={exporting ? 'Đang xuất…' : 'Xuất'} disabled={exporting} onPress={() => void submit()} />
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 16, backgroundColor: 'rgba(15, 23, 42, 0.4)' },
  dialog: { width: '100%', maxWidth: 400, gap: 12, padding: 24, borderRadius: 12, backgroundColor: color.bg, boxShadow: '0px 8px 28px rgba(15, 23, 42, 0.16)' },
  title: { color: color.text, fontFamily: font.family, fontSize: 18, lineHeight: 26, fontWeight: '600' },
  message: { color: '#334155', fontFamily: font.family, fontSize: 14, lineHeight: 21 },
  helper: { color: '#64748B', fontFamily: font.family, fontSize: 12, lineHeight: 18 },
  error: { color: '#B91C1C', fontFamily: font.family, fontSize: 13, lineHeight: 20 },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10, marginTop: 6 },
});
