import { StyleSheet, Text, View, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';
import { color } from './theme';

type StatusColor = keyof typeof color.status;

export function StatusChip({ label, colorName = 'gray', style, textStyle }: { label: string; colorName?: StatusColor; style?: StyleProp<ViewStyle>; textStyle?: StyleProp<TextStyle> }) {
  const [backgroundColor, textColor] = color.status[colorName];
  return <View style={[styles.chip, { backgroundColor }, style]}><Text style={[styles.text, { color: textColor }, textStyle]}>{label}</Text></View>;
}

const styles = StyleSheet.create({
  chip: { alignSelf: 'flex-start', borderRadius: 12, paddingHorizontal: 10, paddingVertical: 4 },
  text: { fontFamily: 'Arial', fontSize: 14, lineHeight: 20, fontWeight: '500' },
});
