import { useEffect, useState } from 'react';
import { Modal, Platform, StyleSheet, Text, TextInput, View } from 'react-native';
import { Button } from './Button';
import { color, font } from './theme';

interface ConfirmDialogProps {
  visible: boolean;
  title: string;
  message: string;
  requireReason?: boolean;
  noteLabel?: string;
  notePlaceholder?: string;
  noteMaxLength?: number;
  confirmLabel?: string;
  cancelLabel?: string;
  onCancel(): void;
  onConfirm(reason: string): void;
  onDismiss?(): void;
}

export function ConfirmDialog({
  visible,
  title,
  message,
  requireReason = false,
  noteLabel,
  notePlaceholder,
  noteMaxLength,
  confirmLabel = 'Xác nhận',
  cancelLabel = 'Quay lại',
  onCancel,
  onConfirm,
  onDismiss,
}: ConfirmDialogProps) {
  const [reason, setReason] = useState('');
  const [focused, setFocused] = useState(false);
  const valid = !requireReason || Boolean(reason.trim());
  useEffect(() => {
    if (visible) {
      setReason('');
      setFocused(false);
    }
  }, [visible]);
  return (
    <Modal transparent visible={visible} animationType="fade" onRequestClose={onCancel} onDismiss={onDismiss}>
        <View style={styles.overlay}>
          <View style={styles.dialog}>
          <Text style={styles.title}>{title}</Text>
          <Text style={styles.message}>{message}</Text>
            {requireReason || noteLabel ? (
              <View style={styles.reasonGroup}>
                  <Text style={styles.reasonLabel}>{noteLabel ?? 'Lý do *'}</Text>
            <TextInput
              value={reason}
              onChangeText={setReason}
              onFocus={() => setFocused(true)}
              onBlur={() => setFocused(false)}
                  placeholder={notePlaceholder ?? 'Nhập lý do'}
                maxLength={noteMaxLength}
              multiline
              style={[styles.input, focused && styles.inputFocused]}
            />
              </View>
          ) : null}
            <View style={styles.actions}>
              <Button style={styles.actionButton} kind="secondary" label={cancelLabel} onPress={onCancel} />
                <Button style={styles.actionButton} kind={valid ? 'primary' : 'disabled'} label={confirmLabel} disabled={!valid} onPress={() => onConfirm(reason.trim())} />
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 16, backgroundColor: color.overlay },
  dialog: { width: '100%', maxWidth: 520, gap: 16, padding: 20, borderRadius: 12, backgroundColor: color.bg },
    title: { color: color.text, fontFamily: font.family, fontSize: 20, lineHeight: 28, fontWeight: '600' },
    message: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24 },
  reasonGroup: { gap: 6 },
    reasonLabel: { color: color.text, fontFamily: font.family, fontSize: Platform.OS === 'web' ? 14 : 16, lineHeight: Platform.OS === 'web' ? 20 : 24, fontWeight: '500' },
  input: {
      minHeight: 96,
    borderWidth: 1,
    borderColor: color.border,
    borderRadius: 8,
    padding: 12,
    color: color.text,
      fontFamily: font.family,
        fontSize: 16,
        lineHeight: 24,
      textAlignVertical: 'top',
    outlineWidth: 0,
  },
  inputFocused: {
    borderColor: color.primary,
  },
    actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  actionButton: { flex: 1, minWidth: 112 },
});
