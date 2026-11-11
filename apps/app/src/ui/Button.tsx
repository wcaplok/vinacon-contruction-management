import { Platform, Pressable, StyleSheet, Text, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';
import { color, touch } from './theme';

interface ButtonProps extends Omit<PressableProps, 'style'> {
  kind?: 'primary' | 'secondary' | 'disabled';
  label: string;
  size?: 'default' | 'compact';
  allowDisabledPress?: boolean;
  style?: StyleProp<ViewStyle>;
}

export function Button({ kind = 'primary', label, disabled, allowDisabledPress = false, size = 'default', style, ...props }: ButtonProps) {
  const isDisabled = disabled || kind === 'disabled';
  return (
    <Pressable {...props} accessibilityRole="button" disabled={isDisabled && !allowDisabledPress} style={[styles.base, Platform.OS === 'web' && styles.webBase, size === 'compact' && styles.compact, kind === 'primary' ? styles.primary : styles.secondary, kind === 'disabled' && styles.disabled, isDisabled && kind !== 'disabled' && styles.inactive, style]}>
      <Text style={[styles.label, size === 'compact' && styles.compactLabel, kind === 'primary' ? styles.primaryLabel : kind === 'disabled' ? styles.disabledLabel : styles.secondaryLabel]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: { minHeight: touch.minSize, minWidth: touch.minSize, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16, borderWidth: 1, borderRadius: 8 },
  webBase: { minHeight: 36, minWidth: 36, paddingHorizontal: 12 },
  compact: {
    alignSelf: 'flex-start',
    minHeight: Platform.OS === 'web' ? 36 : touch.minSize,
    minWidth: Platform.OS === 'web' ? 36 : touch.minSize,
    paddingHorizontal: 12,
  },
  primary: { borderColor: color.primary, backgroundColor: color.primary },
  secondary: { borderColor: color.border, backgroundColor: color.bg },
  disabled: { borderColor: '#E5E7EB', backgroundColor: '#E5E7EB' },
  inactive: {},
  label: { fontSize: 16, fontWeight: '600' },
  compactLabel: {
    fontSize: Platform.OS === 'web' ? 14 : 16,
    lineHeight: Platform.OS === 'web' ? 20 : 24,
  },
  primaryLabel: { color: color.bg },
  secondaryLabel: { color: color.text },
  disabledLabel: { color: color.textMuted },
});
