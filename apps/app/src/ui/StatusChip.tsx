import { Platform, StyleSheet, Text, View, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';
import { color, font } from './theme';

type StatusColor = keyof typeof color.status;

export function StatusChip({ label, colorName = 'gray', style, textStyle, numberOfLines }: { label: string; colorName?: StatusColor; style?: StyleProp<ViewStyle>; textStyle?: StyleProp<TextStyle>; numberOfLines?: number }) {
  const [backgroundColor, textColor] = color.status[colorName];
  // Dùng phông có sẵn và chiều cao dòng tự nhiên trên Mobile để không cắt dấu, chữ khi xuống dòng.
  if (Platform.OS !== 'web') {
    return <Text
      numberOfLines={numberOfLines}
      ellipsizeMode="tail"
      accessibilityLabel={label}
      textBreakStrategy="simple"
      android_hyphenationFrequency="none"
      style={[styles.chip, styles.nativeText, { backgroundColor, color: textColor }, style, textStyle]}
    >{label}</Text>;
  }
  return <View style={[styles.chip, { backgroundColor }, style]}><Text numberOfLines={numberOfLines} ellipsizeMode="tail" accessibilityLabel={label} style={[styles.text, { color: textColor }, textStyle]}>{label}</Text></View>;
}

const styles = StyleSheet.create({
  chip: { alignSelf: 'flex-start', maxWidth: '100%', minWidth: 0, flexShrink: 1, borderRadius: 12, paddingHorizontal: 10, paddingVertical: 4 },
  text: { flexShrink: 1, fontFamily: font.family, fontSize: 14, lineHeight: 20, fontWeight: '500' },
  nativeText: { fontFamily: Platform.OS === 'android' ? 'sans-serif' : 'System', fontSize: 16, lineHeight: 24, fontWeight: '500', includeFontPadding: true, overflow: 'visible' },
});
