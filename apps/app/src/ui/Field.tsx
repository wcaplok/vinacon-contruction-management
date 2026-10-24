import { StyleSheet, Text, TextInput, type TextInputProps, View } from 'react-native';
import { color } from './theme';

interface FieldProps extends TextInputProps {
  label: string;
  error?: string;
  required?: boolean;
}

export function Field({ label, error, required = false, ...props }: FieldProps) {
  return (
    <View style={styles.group}>
      <Text style={styles.label}>{label}{required ? ' *' : ''}</Text>
      <TextInput {...props} accessibilityLabel={label} style={[styles.input, props.style]} />
      {error ? <Text style={styles.error}>{error}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({ group: { gap: 6 }, label: { color: color.text, fontSize: 14, fontWeight: '600' }, input: { minHeight: 48, borderWidth: 1, borderColor: color.border, borderRadius: 8, paddingHorizontal: 12, color: color.text }, error: { color: '#991B1B', fontSize: 13 } });
