import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { PROJECT_STATUS_LABEL } from '@vinacon/shared';
import { useSession } from '../session';
import { color } from './theme';

export function ProjectPicker() {
  const { me, selectedProjectId, selectProject } = useSession();
  const [visible, setVisible] = useState(false);
  const projects = me?.projects ?? [];
  const selected = projects.find((project) => project.id === selectedProjectId);
  if (projects.length === 0) return null;
  return (
    <>
      <Pressable onPress={() => setVisible(true)} style={styles.trigger} accessibilityRole="button">
        <Text style={styles.label}>Dự án</Text>
        <Text numberOfLines={1} style={styles.value}>{selected?.code} · {selected?.name}{selected?.status === 'CLOSED' ? ' · chỉ xem' : ''}</Text>
      </Pressable>
      <Modal transparent visible={visible} animationType="fade" onRequestClose={() => setVisible(false)}>
        <View style={styles.overlay}>
          <ScrollView style={styles.list}>
            {projects.map((project) => (
              <Pressable key={project.id} onPress={() => { selectProject(project.id); setVisible(false); }} style={styles.option}>
                <Text style={styles.value}>{project.code} · {project.name}</Text>
                <Text style={styles.status}>{PROJECT_STATUS_LABEL[project.status as keyof typeof PROJECT_STATUS_LABEL]}{project.status === 'CLOSED' ? ' · chỉ xem' : ''}</Text>
              </Pressable>
            ))}
          </ScrollView>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({ trigger: { width: '100%', minWidth: 0, flexShrink: 1, gap: 2, paddingVertical: 6, paddingHorizontal: 10, borderWidth: 1, borderColor: color.border, borderRadius: 8 }, label: { color: color.textMuted, fontSize: 12 }, value: { minWidth: 0, flexShrink: 1, color: color.text, fontWeight: '600' }, status: { color: color.textMuted, fontSize: 13 }, overlay: { flex: 1, justifyContent: 'center', padding: 24, backgroundColor: color.overlay }, list: { maxHeight: '70%', backgroundColor: color.bg, borderRadius: 10 }, option: { gap: 4, padding: 16, borderBottomWidth: 1, borderColor: color.border } });
