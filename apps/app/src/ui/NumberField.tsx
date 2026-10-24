import { Field } from './Field';

export function NumberField(props: { label: string; value: string; onChangeText(value: string): void; error?: string }) {
  return <Field {...props} keyboardType="decimal-pad" />;
}
