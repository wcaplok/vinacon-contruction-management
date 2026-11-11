import { Modal, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { Button } from './Button';
import { color, font } from './theme';

export function RejectDialog({ visible, title, message, onClose }: { visible: boolean; title: string; message: string; onClose(): void }) {
  return (
    <Modal transparent visible={visible} animationType="fade" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <Pressable accessibilityRole="button" accessibilityLabel="Đóng thông báo" onPress={onClose} style={styles.backdrop} />
        <View style={styles.dialog}>
          <Text style={styles.title}>{title}</Text>
          <Text style={styles.message}>{message}</Text>
          <View style={styles.actions}><Button size="compact" label="Đã hiểu" onPress={onClose} /></View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: 'rgba(17, 24, 39, 0.45)' },
  backdrop: { ...StyleSheet.absoluteFill },
  dialog: { width: '100%', maxWidth: 520, gap: 16, padding: 24, borderRadius: 12, backgroundColor: color.bg },
  title: { color: color.text, fontFamily: font.family, fontSize: 18, lineHeight: 26, fontWeight: '700' },
  message: { color: color.text, fontFamily: font.family, fontSize: Platform.OS === 'web' ? 14 : 16, lineHeight: 24 },
  actions: { flexDirection: 'row', justifyContent: 'flex-end' },
});
