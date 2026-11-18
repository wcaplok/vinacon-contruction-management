import { useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import {
  TASK_FORM_PDF_LABEL,
  TASK_FORM_PDF_MENU_BUSY,
  TASK_FORM_PDF_MENU_CLOSE,
  TASK_FORM_PDF_MENU_DESCRIPTION,
  TASK_FORM_PDF_MENU_LABEL,
  TASK_FORM_PDF_MENU_TITLE,
  TASK_FORM_PDF_ERROR,
  TASK_FORM_PDF_TYPES,
  type TaskFormPdfType,
} from '@vinacon/shared';
import { downloadTaskFormPdf } from '../api/client';
import { Button } from './Button';
import { color, font } from './theme';

export function TaskFormPdfMenu({ taskId }: { taskId: number }) {
  const [visible, setVisible] = useState(false);
  const [busyForm, setBusyForm] = useState<TaskFormPdfType | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function exportForm(form: TaskFormPdfType): Promise<void> {
    setBusyForm(form);
    setError(null);
    try {
      await downloadTaskFormPdf({ taskId, form });
      setVisible(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : TASK_FORM_PDF_ERROR);
    } finally {
      setBusyForm(null);
    }
  }

  return (
    <>
      <Button
        label={TASK_FORM_PDF_MENU_LABEL}
        kind="secondary"
        size="compact"
        onPress={() => { setError(null); setVisible(true); }}
        accessibilityLabel={TASK_FORM_PDF_MENU_LABEL}
      />
      <Modal visible={visible} transparent animationType="fade" onRequestClose={() => setVisible(false)}>
        <View style={styles.overlay}>
          <View style={styles.dialog} accessibilityViewIsModal>
            <Text accessibilityRole="header" style={styles.title}>{TASK_FORM_PDF_MENU_TITLE}</Text>
            <Text style={styles.description}>{TASK_FORM_PDF_MENU_DESCRIPTION}</Text>
            <ScrollView style={styles.options} contentContainerStyle={styles.optionsContent}>
              {TASK_FORM_PDF_TYPES.map((form) => (
                <Pressable
                  key={form}
                  accessibilityRole="button"
                  accessibilityState={{ disabled: busyForm !== null }}
                  disabled={busyForm !== null}
                  onPress={() => void exportForm(form)}
                  style={({ pressed }) => [styles.option, pressed && styles.optionPressed]}
                >
                  <Text style={styles.optionText}>{TASK_FORM_PDF_LABEL[form]}</Text>
                  {busyForm === form ? <ActivityIndicator color={color.primary} /> : null}
                </Pressable>
              ))}
            </ScrollView>
            {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
            <Button
              label={busyForm ? TASK_FORM_PDF_MENU_BUSY : TASK_FORM_PDF_MENU_CLOSE}
              kind="secondary"
              disabled={busyForm !== null}
              onPress={() => setVisible(false)}
              style={styles.closeButton}
            />
          </View>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: 'center', padding: 20, backgroundColor: 'rgba(17,24,39,0.45)' },
  dialog: { width: '100%', maxWidth: 560, maxHeight: '85%', alignSelf: 'center', gap: 12, padding: 20, borderRadius: 12, backgroundColor: color.bg },
  title: { color: color.text, fontFamily: font.family, fontSize: 20, fontWeight: '700' },
  description: { color: color.textMuted, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  options: { flexGrow: 0 },
  optionsContent: { gap: 8, paddingVertical: 2 },
  option: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingHorizontal: 12, paddingVertical: 8, borderWidth: 1, borderColor: color.border, borderRadius: 8, backgroundColor: color.bg },
  optionPressed: { backgroundColor: color.bgMuted },
  optionText: { flex: 1, color: color.text, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  error: { color: '#B91C1C', fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  closeButton: { alignSelf: 'flex-end', minHeight: 40 },
});
