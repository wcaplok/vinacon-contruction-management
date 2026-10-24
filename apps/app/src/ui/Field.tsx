import { useState } from 'react';
import { Platform, StyleSheet, Text, TextInput, type TextInputProps, View } from 'react-native';
import { color } from './theme';

interface FieldProps extends TextInputProps {
  label: string;
  error?: string;
  required?: boolean;
}

export function Field({ label, error, required = false, onFocus, onBlur, style, ...props }: FieldProps) {
  const [focused, setFocused] = useState(false);

  return (
    <View style={styles.group}>
      <Text style={styles.label}>{label}{required ? ' *' : ''}</Text>
      <TextInput
        {...props}
        accessibilityLabel={label}
        onFocus={(e) => {
          setFocused(true);
          onFocus?.(e);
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
      {error ? <Text style={styles.error}>{error}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  group: { gap: 6 },
  label: { color: color.text, fontSize: 14, fontWeight: '600' },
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
  error: { color: '#991B1B', fontSize: 13 },
});
