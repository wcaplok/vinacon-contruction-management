import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { color } from './theme';

export interface SelectOption { value: string; label: string }

export function SelectField({ label, value, options, onChange, error }: { label: string; value: string; options: SelectOption[]; onChange(value: string): void; error?: string }) {
  const [visible, setVisible] = useState(false);
  const selected = options.find((option) => option.value === value)?.label ?? '';
  return (
    <View style={styles.group}>
      <Text style={styles.label}>{label}</Text>
      <Pressable accessibilityRole="button" onPress={() => setVisible(true)} style={styles.input}><Text style={styles.value}>{selected || 'Chọn'}</Text></Pressable>
      {error ? <Text style={styles.error}>{error}</Text> : null}
      <Modal transparent visible={visible} animationType="fade" onRequestClose={() => setVisible(false)}>
        <View style={styles.overlay}>
          <ScrollView style={styles.options}>
            {options.map((option) => <Pressable key={option.value} onPress={() => { onChange(option.value); setVisible(false); }} style={styles.option}><Text>{option.label}</Text></Pressable>)}
          </ScrollView>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({ group: { gap: 6 }, label: { color: color.text, fontSize: 14, fontWeight: '600' }, input: { minHeight: 48, justifyContent: 'center', borderWidth: 1, borderColor: color.border, borderRadius: 8, paddingHorizontal: 12 }, value: { color: color.text }, error: { color: '#991B1B', fontSize: 13 }, overlay: { flex: 1, justifyContent: 'center', padding: 24, backgroundColor: color.overlay }, options: { maxHeight: '70%', backgroundColor: color.bg, borderRadius: 10 }, option: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 16, borderBottomWidth: 1, borderColor: color.border } });
