import type { PropsWithChildren } from 'react';
import { Platform, ScrollView, StyleSheet } from 'react-native';
import './table-scroll.css';

export function TableScrollView({ children }: PropsWithChildren) {
  if (Platform.OS === 'web') {
    return <div className="vinacon-table-scroll" tabIndex={0}>{children}</div>;
  }
  return <ScrollView horizontal style={styles.scrollView} contentContainerStyle={styles.content}>{children}</ScrollView>;
}

const styles = StyleSheet.create({
  scrollView: { width: '100%', minWidth: 0, flexShrink: 1 },
  content: { alignItems: 'flex-start' },
});
