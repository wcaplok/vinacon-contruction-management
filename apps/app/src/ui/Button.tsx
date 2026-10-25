import { Pressable, StyleSheet, Text, type PressableProps } from 'react-native';
import { color, touch } from './theme';

interface ButtonProps extends Omit<PressableProps, 'style'> {
  kind?: 'primary' | 'secondary' | 'disabled';
  label: string;
  size?: 'default' | 'compact';
}

export function Button({ kind = 'primary', label, disabled, size = 'default', ...props }: ButtonProps) {
  const isDisabled = disabled || kind === 'disabled';
  return (
    <Pressable {...props} accessibilityRole="button" disabled={isDisabled} style={[styles.base, size === 'compact' && styles.compact, kind === 'primary' ? styles.primary : styles.secondary, isDisabled && styles.disabled]}>
      <Text style={[styles.label, size === 'compact' && styles.compactLabel, kind === 'primary' ? styles.primaryLabel : styles.secondaryLabel]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: { minHeight: touch.minSize, minWidth: touch.minSize, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16, borderWidth: 1, borderRadius: 8 },
  compact: { alignSelf: 'flex-start', minHeight: 36, minWidth: 36, paddingHorizontal: 12 },
  primary: { borderColor: color.primary, backgroundColor: color.primary },
  secondary: { borderColor: color.border, backgroundColor: color.bg },
  disabled: { opacity: 0.55 },
  label: { fontSize: 16, fontWeight: '600' },
  compactLabel: { fontSize: 14, lineHeight: 20 },
  primaryLabel: { color: color.bg },
  secondaryLabel: { color: color.text },
});
