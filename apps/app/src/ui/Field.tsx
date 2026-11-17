import { useState } from 'react';
import { Platform, StyleSheet, Text, TextInput, type StyleProp, type TextInputProps, type TextStyle, View } from 'react-native';
import { color } from './theme';

interface FieldProps extends TextInputProps {
  label: string;
  error?: string;
  required?: boolean;
  labelStyle?: StyleProp<TextStyle>;
  errorStyle?: StyleProp<TextStyle>;
}

export function Field({ label, error, required = false, labelStyle, errorStyle, onFocus, onBlur, selectTextOnFocus, style, ...props }: FieldProps) {
  const [focused, setFocused] = useState(false);

  return (
    <View style={styles.group}>
        <Text style={[styles.label, labelStyle]}>{label}{required ? ' *' : ''}</Text>
      <TextInput
        {...props}
        selectTextOnFocus={Platform.OS === 'web' ? false : selectTextOnFocus}
        accessibilityLabel={label}
        onFocus={(e) => {
          setFocused(true);
          onFocus?.(e);
          if (Platform.OS === 'web' && selectTextOnFocus) {
            (e.target as unknown as { select?: () => void }).select?.();
          }
        }}
        onBlur={(e) => {
          setFocused(false);
          onBlur?.(e);
        }}
        style={[
          styles.input,
          style,
          focused && styles.inputFocused,
          Boolean(error) && styles.inputError,
        ]}
      />
        {error ? <Text style={[styles.error, errorStyle]}>{error}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  group: { gap: 6 },
  label: { color: color.text, fontSize: Platform.OS === 'web' ? 14 : 16, lineHeight: Platform.OS === 'web' ? 20 : 24, fontWeight: '600' },
  input: {
    minHeight: 48,
    borderWidth: 1,
    borderColor: color.border,
    borderRadius: 8,
    paddingHorizontal: 12,
    color: color.text,
    outlineWidth: 0,
  },
  inputFocused: {
    borderColor: color.primary,
  },
  inputError: {
    borderColor: '#991B1B',
  },
  error: { color: '#991B1B', fontSize: Platform.OS === 'web' ? 13 : 16, lineHeight: Platform.OS === 'web' ? 20 : 24 },
});
