import { Field } from './Field';

export function DateField(props: { label: string; value: string; onChangeText(value: string): void; error?: string; placeholder?: string }) {
  return <Field {...props} placeholder={props.placeholder ?? 'yyyy-mm-dd'} />;
}
