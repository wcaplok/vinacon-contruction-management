import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { Blocker } from '@vinacon/shared';
import { color } from './theme';

export function RefusalDialog({
  visible,
  title = 'Chưa thực hiện được',
  tone = 'default',
  closeLabel = 'Đóng',
  message,
  blockers = [],
  onClose,
  onOpenBlocker,
}: {
  visible: boolean;
  title?: string;
    tone?: 'default' | 'danger';
  closeLabel?: string;
  message: string;
  blockers?: Blocker[];
  onClose(): void;
  onOpenBlocker?(blocker: Blocker): void;
}) {
  const todos = [...new Set(blockers.map((blocker) => blocker.todo).filter((todo): todo is string => Boolean(todo)))];
  return (
    <Modal transparent visible={visible} animationType="fade" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <View style={styles.dialog}>
            <Text style={[styles.title, tone === 'danger' && styles.dangerTitle]}>{title}</Text>
          <Text>{message}</Text>
          {blockers.length ? (
            <ScrollView style={styles.blockers} contentContainerStyle={styles.blockerList}>
              {blockers.map((blocker, index) => (
                <View key={`${blocker.kind}-${blocker.refId ?? index}`} style={styles.blockerRow}>
                  <Text style={styles.blocker}>{blocker.description}</Text>
                  {blocker.screen && onOpenBlocker ? (
                    <Pressable accessibilityRole="link" onPress={() => onOpenBlocker(blocker)}>
                      <Text style={styles.openLink}>Mở ›</Text>
                    </Pressable>
                  ) : null}
                </View>
              ))}
            </ScrollView>
          ) : null}
            {todos.length > 0 ? <Text style={styles.todo}>Việc cần làm: {todos.join('; ')}</Text> : null}
          <View style={styles.actions}>
              <Pressable accessibilityRole="button" onPress={onClose} style={styles.button}>
              <Text style={styles.buttonText}>{closeLabel}</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 16, backgroundColor: color.overlay },
  dialog: { width: '100%', maxWidth: 560, maxHeight: '85%', gap: 14, padding: 20, borderRadius: 12, backgroundColor: color.bg },
  title: { color: color.text, fontSize: 18, fontWeight: '700' },
  dangerTitle: { color: '#B91C1C' },
  blockers: { flexGrow: 0, maxHeight: 300 },
  blockerList: { gap: 8 },
  blockerRow: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12, borderRadius: 8, backgroundColor: color.bgMuted },
  blocker: { flex: 1, color: color.text, fontSize: 16, lineHeight: 24 },
  openLink: { color: color.primary, fontWeight: '600', lineHeight: 20 },
  todo: { color: color.textMuted, fontSize: 16, lineHeight: 24 },
  actions: { flexDirection: 'row' },
  button: { flex: 1, minHeight: 48, paddingHorizontal: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: color.bg, borderWidth: 1, borderColor: color.border, borderRadius: 8 },
  buttonText: { color: color.text, fontSize: 16, fontWeight: '600' },
});
