import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import type { Blocker } from '@vinacon/shared';
import { color } from './theme';

export function RefusalDialog({ visible, title = 'Chưa thực hiện được', closeLabel = 'Đóng', message, blockers = [], onClose }: { visible: boolean; title?: string; closeLabel?: string; message: string; blockers?: Blocker[]; onClose(): void }) {
  return (
    <Modal transparent visible={visible} animationType="fade" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <View style={styles.dialog}>
            <Text style={styles.title}>{title}</Text>
          <Text>{message}</Text>
          {blockers.map((blocker, index) => <Text key={`${blocker.kind}-${blocker.refId ?? index}`} style={styles.blocker}>• {blocker.description}{blocker.todo ? ` — ${blocker.todo}` : ''}</Text>)}
            <Pressable onPress={onClose} style={styles.button}><Text style={styles.buttonText}>{closeLabel}</Text></Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({ overlay: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: color.overlay }, dialog: { width: '100%', maxWidth: 520, gap: 14, padding: 24, borderRadius: 12, backgroundColor: color.bg }, title: { color: color.text, fontSize: 18, fontWeight: '700' }, blocker: { color: color.text }, button: { minHeight: 48, alignItems: 'center', justifyContent: 'center', backgroundColor: color.primary, borderRadius: 8 }, buttonText: { color: color.bg, fontWeight: '700' } });
