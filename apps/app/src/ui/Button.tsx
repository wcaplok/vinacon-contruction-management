import { Pressable, StyleSheet, Text, type PressableProps } from 'react-native';
import { color, touch } from './theme';

interface ButtonProps extends Omit<PressableProps, 'style'> {
  kind?: 'primary' | 'secondary' | 'disabled';
  label: string;
}

export function Button({ kind = 'primary', label, disabled, ...props }: ButtonProps) {
  const isDisabled = disabled || kind === 'disabled';
  return (
    <Pressable {...props} accessibilityRole="button" disabled={isDisabled} style={[styles.base, kind === 'primary' ? styles.primary : styles.secondary, isDisabled && styles.disabled]}>
      <Text style={[styles.label, kind === 'primary' ? styles.primaryLabel : styles.secondaryLabel]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: { minHeight: touch.minSize, minWidth: touch.minSize, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16, borderWidth: 1, borderRadius: 8 },
  primary: { borderColor: color.primary, backgroundColor: color.primary },
  secondary: { borderColor: color.border, backgroundColor: color.bg },
  disabled: { opacity: 0.55 },
  label: { fontSize: 16, fontWeight: '600' },
  primaryLabel: { color: color.bg },
  secondaryLabel: { color: color.text },
});
