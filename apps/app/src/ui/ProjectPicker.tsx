import { useState } from 'react';
import { router, usePathname } from 'expo-router';
import { Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { PROJECT_STATUS_LABEL } from '@vinacon/shared';
import { useSession } from '../session';
import { getMobileTabsForRoles, resolveMobileTabRoute } from './mobile-tabs';
import { color } from './theme';

interface ProjectPickerProps {
  compact?: boolean;
}

export function ProjectPicker({ compact = false }: ProjectPickerProps) {
  const { me, selectedProjectId, selectProject } = useSession();
  const pathname = usePathname();
  const [visible, setVisible] = useState(false);
  const projects = me?.projects ?? [];
  const selected = projects.find((project) => project.id === selectedProjectId);
  if (projects.length === 0) return null;

  function handleSelect(newId: number) {
    selectProject(newId);
    setVisible(false);
    const match = pathname.match(/^\/web\/p\/[^/]+(\/.*)?$/);
    if (match) {
      const subpath = match[1] ?? '/info';
      router.replace(`/web/p/${newId}${subpath}` as never);
      return;
    }
    if (pathname.startsWith('/m/')) {
      const nextProject = projects.find((project) => project.id === newId);
      if (!nextProject) return;
      const nextTabs = getMobileTabsForRoles(nextProject.roles);
      const currentProjectId = selected?.id ?? selectedProjectId;
      const currentCrewIds = selected?.crewIds ?? [];
      const matchingTab = currentProjectId !== null
        ? nextTabs.find((tab) => resolveMobileTabRoute(tab.screen, currentProjectId, currentCrewIds) === pathname)
        : undefined;
      const targetTab = matchingTab ?? nextTabs[0];
      const nextRoute = targetTab
        ? resolveMobileTabRoute(targetTab.screen, nextProject.id, nextProject.crewIds)
        : '/account';
      if (nextRoute) {
        router.replace(nextRoute as never);
      }
    }
  }

  return (
    <>
        <Pressable onPress={() => setVisible(true)} style={[styles.trigger, compact && styles.triggerCompact]} accessibilityRole="button">
          {!compact ? <Text style={styles.label}>Dự án</Text> : null}
          <Text numberOfLines={1} style={[styles.value, compact && styles.valueCompact]}>{selected?.code} · {selected?.name}{selected?.status === 'CLOSED' ? ' · chỉ xem' : ''}</Text>
          {compact ? <Text style={styles.chevron}>▾</Text> : null}
      </Pressable>
      <Modal transparent visible={visible} animationType="fade" onRequestClose={() => setVisible(false)}>
        <View style={styles.overlay}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setVisible(false)}
            accessibilityRole="button"
            accessibilityLabel="Đóng danh sách Dự án"
          />
          <ScrollView style={styles.list}>
            {projects.map((project) => (
              <Pressable key={project.id} onPress={() => handleSelect(project.id)} style={styles.option}>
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

const styles = StyleSheet.create({
  trigger: { width: '100%', minWidth: 0, flexShrink: 1, gap: 2, paddingVertical: 6, paddingHorizontal: 10, borderWidth: 1, borderColor: color.border, borderRadius: 8 },
  triggerCompact: { width: undefined, flex: 1, minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 0, paddingHorizontal: 0, borderWidth: 0, borderRadius: 0 },
  label: { color: color.textMuted, fontSize: Platform.OS === 'web' ? 12 : 16, lineHeight: Platform.OS === 'web' ? 16 : 24 },
  value: { minWidth: 0, flexShrink: 1, color: color.text, fontSize: Platform.OS === 'web' ? 14 : 16, lineHeight: Platform.OS === 'web' ? 20 : 24, fontWeight: '600' },
  valueCompact: { flex: 1 },
  chevron: { color: color.textMuted, fontSize: Platform.OS === 'web' ? 14 : 16, lineHeight: Platform.OS === 'web' ? 18 : 24 },
  status: { color: color.textMuted, fontSize: Platform.OS === 'web' ? 13 : 16, lineHeight: Platform.OS === 'web' ? 18 : 24 },
  overlay: { flex: 1, justifyContent: 'center', padding: 24, backgroundColor: color.overlay },
  list: { flexGrow: 0, maxHeight: '70%', backgroundColor: color.bg, borderRadius: 10 },
  option: { gap: 4, padding: 16, borderBottomWidth: 1, borderColor: color.border },
});
