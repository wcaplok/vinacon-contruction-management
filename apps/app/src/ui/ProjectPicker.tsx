import { useState } from 'react';
import { router, usePathname } from 'expo-router';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { PROJECT_STATUS_LABEL } from '@vinacon/shared';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useSession } from '../session';
import { getMobileTabsForRoles, resolveMobileTabRoute } from './mobile-tabs';
import { color } from './theme';
import { projectOptions } from './project-options';

interface ProjectPickerProps {
  compact?: boolean;
}

export function ProjectPicker({ compact = false }: ProjectPickerProps) {
  const { me, selectedProjectId, selectProject } = useSession();
  const pathname = usePathname();
  const [visible, setVisible] = useState(false);
  const [search, setSearch] = useState('');
  const [expanded, setExpanded] = useState(false);
  const insets = useSafeAreaInsets();
  const projects = me?.projects ?? [];
  const selected = projects.find((project) => project.id === selectedProjectId);
  if (projects.length === 0) return null;
  const showSearch = projects.length >= 6;
  const options = visible ? projectOptions(projects, showSearch ? search : '') : [];
  const currentLabel = (
    <>
      {!compact ? <Text style={styles.label}>Dự án</Text> : null}
      <Text numberOfLines={1} style={[styles.value, compact && styles.valueCompact]}>{selected?.code} · {selected?.name}{selected?.status === 'CLOSED' ? ' · chỉ xem' : ''}</Text>
    </>
  );
  if (projects.length === 1) {
    return <View style={[styles.trigger, compact && styles.triggerCompact]}>{currentLabel}</View>;
  }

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
        <Pressable onPress={() => { setSearch(''); setExpanded(false); setVisible(true); }} style={[styles.trigger, compact && styles.triggerCompact]} accessibilityRole="button" accessibilityState={{ expanded: visible }}>
          {currentLabel}
          {compact ? <Text style={styles.chevron}>▾</Text> : null}
      </Pressable>
      <Modal transparent visible={visible} animationType="fade" onRequestClose={() => setVisible(false)}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={[styles.overlay, compact && styles.mobileOverlay]}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setVisible(false)}
            accessibilityRole="button"
            accessibilityLabel="Đóng danh sách Dự án"
          />
          <View style={[styles.list, compact && styles.sheet, compact && { paddingBottom: insets.bottom, paddingLeft: insets.left, paddingRight: insets.right }, compact && expanded && styles.expandedSheet]}>
            <View style={styles.heading}>
              <Text accessibilityRole="header" style={styles.value}>Chọn dự án</Text>
              <Pressable onPress={() => setVisible(false)} accessibilityRole="button" style={styles.close}><Text style={styles.status}>Đóng</Text></Pressable>
            </View>
            {showSearch ? <TextInput value={search} onFocus={() => setExpanded(true)} onChangeText={setSearch} accessibilityLabel="Tìm theo mã hoặc tên dự án" placeholder="Tìm theo mã hoặc tên dự án" placeholderTextColor={color.textMuted} style={styles.search} /> : null}
            <ScrollView keyboardShouldPersistTaps="handled">
              {options.map((project) => (
                <Pressable
                  key={project.id}
                  accessibilityRole="button"
                  accessibilityState={{ selected: project.id === selectedProjectId }}
                  onPress={() => handleSelect(project.id)}
                  style={[styles.option, project.id === selectedProjectId && styles.selected]}
                >
                  <Text style={styles.value}>{project.code} · {project.name}</Text>
                  <Text style={styles.status}>{PROJECT_STATUS_LABEL[project.status]}{project.status === 'CLOSED' ? ' · chỉ xem' : ''}{project.id === selectedProjectId ? '   ✓ Đang chọn' : ''}</Text>
                </Pressable>
              ))}
              {options.length === 0 ? <Text accessibilityLiveRegion="polite" style={[styles.option, styles.status]}>Không tìm thấy dự án phù hợp.</Text> : null}
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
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
  mobileOverlay: { justifyContent: 'flex-end', padding: 0 },
  list: { alignSelf: 'center', width: '100%', maxWidth: 540, maxHeight: '75%', overflow: 'hidden', backgroundColor: color.bg, borderRadius: 10 },
  sheet: { maxWidth: '100%', maxHeight: '88%', borderRadius: 0, borderTopLeftRadius: 16, borderTopRightRadius: 16 },
  expandedSheet: { height: '88%' },
  heading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16 },
  close: { minHeight: 48, minWidth: 48, justifyContent: 'center', alignItems: 'center' },
  search: { marginHorizontal: 16, marginBottom: 8, borderWidth: 1, borderColor: color.border, borderRadius: 8, color: color.text, paddingHorizontal: 12, minHeight: 48, fontSize: 16 },
  selected: { backgroundColor: color.primaryLight },
  option: { gap: 4, padding: 16, borderBottomWidth: 1, borderColor: color.border },
});
