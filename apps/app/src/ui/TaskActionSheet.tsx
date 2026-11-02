import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { AllowedAction } from '@vinacon/shared';
import { color, font } from './theme';

export function TaskActionSheet({
  visible,
  taskCode,
  taskName,
  actions,
  onClose,
  onAction,
  onViewDetail,
    includePrimaryActions = false,
}: {
  visible: boolean;
  taskCode: string;
  taskName: string;
  actions: AllowedAction[];
  onClose(): void;
  onAction(action: AllowedAction): void;
  onViewDetail?(): void;
    includePrimaryActions?: boolean;
}) {
    const menuActions = includePrimaryActions ? actions : actions.filter((action) => !action.primary);
  return (
    <Modal transparent visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <Pressable accessibilityRole="button" accessibilityLabel="Đóng thao tác Công việc" onPress={onClose} style={StyleSheet.absoluteFill} />
        <View style={styles.sheet}>
          <Text style={styles.taskSummary}>{taskCode} {taskName}</Text>
          <ScrollView style={styles.actionList} contentContainerStyle={styles.actionListContent} showsVerticalScrollIndicator>
            {menuActions.map((action) => {
              const canSelect = action.enabled || (includePrimaryActions && action.primary);
              return (
                <Pressable
                  key={action.action}
                  accessibilityRole="button"
                  accessibilityState={{ disabled: !canSelect }}
                  disabled={!canSelect}
                  onPress={() => onAction(action)}
                  style={[styles.action, !action.enabled && styles.actionDisabled]}
                >
                  <Text style={styles.actionLabel}>{action.label}</Text>
                  {!action.enabled && action.disabledReason ? <Text style={styles.reason}>{action.disabledReason}</Text> : null}
                </Pressable>
              );
            })}
          {onViewDetail ? (
            <Pressable accessibilityRole="button" onPress={onViewDetail} style={styles.action}>
              <Text style={styles.actionLabel}>Xem chi tiết</Text>
            </Pressable>
          ) : null}
          </ScrollView>
          <Pressable accessibilityRole="button" onPress={onClose} style={styles.back}>
            <Text style={styles.backLabel}>Quay lại</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: color.overlay },
    sheet: { maxHeight: '90%', paddingHorizontal: 16, paddingTop: 16, paddingBottom: 24, borderTopLeftRadius: 16, borderTopRightRadius: 16, backgroundColor: color.bg },
    taskSummary: { paddingBottom: 4, color: color.textMuted, fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '600' },
    actionList: { flexShrink: 1, minHeight: 0 },
    actionListContent: { paddingBottom: 4 },
    action: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 4, borderBottomWidth: 1, borderBottomColor: color.border },
  actionDisabled: { opacity: 0.55 },
  actionLabel: { flex: 1, color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24 },
    reason: { maxWidth: 136, color: color.textMuted, fontFamily: font.family, fontSize: 12, lineHeight: 16, textAlign: 'right' },
    back: { minHeight: 48, alignItems: 'center', justifyContent: 'center', marginTop: 12, borderWidth: 1, borderColor: color.border, borderRadius: 8 },
  backLabel: { color: color.text, fontFamily: font.family, fontSize: 15, lineHeight: 22, fontWeight: '600' },
});
