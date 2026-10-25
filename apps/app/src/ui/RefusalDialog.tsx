import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { Blocker } from '@vinacon/shared';
import { color } from './theme';

export function RefusalDialog({
  visible,
  title = 'Chưa thực hiện được',
  closeLabel = 'Đóng',
  message,
  blockers = [],
  onClose,
  onOpenBlocker,
}: {
  visible: boolean;
  title?: string;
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
          <Text style={styles.title}>{title}</Text>
          <Text>{message}</Text>
          {blockers.length ? (
            <ScrollView style={styles.blockers} contentContainerStyle={styles.blockerList}>
              {blockers.map((blocker, index) => (
                <View key={`${blocker.kind}-${blocker.refId ?? index}`} style={styles.blockerRow}>
                  <Text style={styles.bullet}>•</Text>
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
          {todos.map((todo) => <Text key={todo} style={styles.todo}>Việc cần làm: {todo}</Text>)}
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
  overlay: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: color.overlay },
  dialog: { width: '100%', maxWidth: 560, maxHeight: '85%', gap: 14, padding: 24, borderRadius: 12, backgroundColor: color.bg },
  title: { color: color.text, fontSize: 18, fontWeight: '700' },
  blockers: { flexGrow: 0, maxHeight: 300 },
  blockerList: { gap: 10 },
  blockerRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  bullet: { color: color.text, lineHeight: 20 },
  blocker: { flex: 1, color: color.text, lineHeight: 20 },
  openLink: { color: color.primary, fontWeight: '600', lineHeight: 20 },
  todo: { color: color.text, fontWeight: '600', lineHeight: 20 },
  actions: { flexDirection: 'row', justifyContent: 'flex-end' },
  button: { minHeight: 36, minWidth: 64, paddingHorizontal: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: color.bg, borderWidth: 1, borderColor: color.border, borderRadius: 8 },
  buttonText: { color: color.text, fontSize: 14, fontWeight: '600' },
});
