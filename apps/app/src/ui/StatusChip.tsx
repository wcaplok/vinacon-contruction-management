import { StyleSheet, Text, View, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';
import { color, font } from './theme';

type StatusColor = keyof typeof color.status;

export function StatusChip({ label, colorName = 'gray', style, textStyle, numberOfLines }: { label: string; colorName?: StatusColor; style?: StyleProp<ViewStyle>; textStyle?: StyleProp<TextStyle>; numberOfLines?: number }) {
  const [backgroundColor, textColor] = color.status[colorName];
  return <View style={[styles.chip, { backgroundColor }, style]}><Text numberOfLines={numberOfLines} style={[styles.text, { color: textColor }, textStyle]}>{label}</Text></View>;
}

const styles = StyleSheet.create({
  chip: { alignSelf: 'flex-start', borderRadius: 12, paddingHorizontal: 10, paddingVertical: 4 },
  text: { fontFamily: font.family, fontSize: 14, lineHeight: 20, fontWeight: '500' },
});
