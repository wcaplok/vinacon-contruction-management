import { useState } from 'react';
import { Modal, StyleSheet, Text, TextInput, View } from 'react-native';
import { Button } from './Button';
import { color } from './theme';

interface ConfirmDialogProps {
  visible: boolean;
  title: string;
  message: string;
  requireReason?: boolean;
  noteLabel?: string;
  onCancel(): void;
  onConfirm(reason: string): void;
}

export function ConfirmDialog({ visible, title, message, requireReason = false, noteLabel, onCancel, onConfirm }: ConfirmDialogProps) {
  const [reason, setReason] = useState('');
  const valid = !requireReason || Boolean(reason.trim());
  return (
    <Modal transparent visible={visible} animationType="fade" onRequestClose={onCancel}>
      <View style={styles.overlay}>
        <View style={styles.dialog}>
          <Text style={styles.title}>{title}</Text>
          <Text style={styles.message}>{message}</Text>
          {requireReason ? <TextInput value={reason} onChangeText={setReason} placeholder={noteLabel ?? 'Lý do'} multiline style={styles.input} /> : null}
          <View style={styles.actions}>
            <Button kind="secondary" label="Quay lại" onPress={onCancel} />
            <Button kind={valid ? 'primary' : 'disabled'} label="Xác nhận" disabled={!valid} onPress={() => onConfirm(reason.trim())} />
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({ overlay: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: color.overlay }, dialog: { width: '100%', maxWidth: 520, gap: 16, padding: 24, borderRadius: 12, backgroundColor: color.bg }, title: { color: color.text, fontSize: 18, fontWeight: '700' }, message: { color: color.text, fontSize: 16, lineHeight: 24 }, input: { minHeight: 88, borderWidth: 1, borderColor: color.border, borderRadius: 8, padding: 12, color: color.text }, actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8 } });
