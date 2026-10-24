import { StyleSheet, Text, View } from 'react-native';
import { color } from './theme';

type StatusColor = keyof typeof color.status;

export function StatusChip({ label, colorName = 'gray' }: { label: string; colorName?: StatusColor }) {
  const [backgroundColor, textColor] = color.status[colorName];
  return <View style={[styles.chip, { backgroundColor }]}><Text style={[styles.text, { color: textColor }]}>{label}</Text></View>;
}

const styles = StyleSheet.create({ chip: { alignSelf: 'flex-start', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 }, text: { fontSize: 13, fontWeight: '600' } });
