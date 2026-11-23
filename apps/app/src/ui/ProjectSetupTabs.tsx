import { router } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SCREENS } from '@vinacon/shared';
import { font } from './theme';

const tabLabels = {
  'MH-W06': 'Thông tin dự án',
  'MH-W07': 'Hạng mục và khu vực',
  'MH-W08': 'Thành viên',
  'MH-W09': 'Tổ tham gia',
  'MH-W10': 'Ngưỡng',
} as const;

type ProjectSetupScreenCode = keyof typeof tabLabels;

const tabCodes = Object.keys(tabLabels) as ProjectSetupScreenCode[];

export function ProjectSetupTabs({
  projectId,
  activeCode,
}: {
  projectId: number;
  activeCode: ProjectSetupScreenCode;
}) {
  const tabs = SCREENS.filter((screen) => tabCodes.includes(screen.code as ProjectSetupScreenCode));

  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator
      style={styles.container}
      contentContainerStyle={styles.list}
    >
      {tabs.map((tab) => {
        const code = tab.code as ProjectSetupScreenCode;
        const isActive = code === activeCode;
        const route = tab.route.replace('[projectId]', String(projectId));

        return (
          <Pressable
            key={tab.code}
            accessibilityRole="link"
            accessibilityState={{ selected: isActive }}
            onPress={() => router.push(route as never)}
            style={styles.tab}
          >
            <Text numberOfLines={1} style={[styles.label, isActive && styles.activeLabel]}>
              {tabLabels[code]}
            </Text>
            <View style={[styles.underline, isActive && styles.activeUnderline]} />
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { width: '100%', flexGrow: 0, flexShrink: 0 },
  list: { flexDirection: 'row', alignItems: 'flex-start', gap: 20 },
  tab: { height: 28, flexShrink: 0, justifyContent: 'space-between' },
  label: { color: '#5C5C5C', fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  activeLabel: { color: '#1D4ED8', fontWeight: '600' },
  underline: { height: 2, backgroundColor: 'transparent' },
  activeUnderline: { backgroundColor: '#1D4ED8' },
});
