import { Platform, StyleSheet, Text, View } from 'react-native';
import type { TimelineItem } from '@vinacon/shared';
import { fmtDateTime } from '../format';
import { color } from './theme';

export function Timeline({ items }: { items: TimelineItem[] }) {
  return <View style={styles.list}>{items.map((item, index) => (
    <View key={`${item.kind}-${index}`} style={styles.item}>
      <Text style={styles.title}>{item.title}</Text>
      <Text style={styles.meta}>{item.actorName} · {fmtDateTime(item.at)}</Text>
      {item.deviceTime ? <Text style={styles.meta}>Ghi trên máy: {fmtDateTime(item.deviceTime)} · Máy chủ nhận: {fmtDateTime(item.receivedAt ?? item.at)}</Text> : null}
      {item.reason ? <Text style={styles.meta}>Lý do: {item.reason}</Text> : null}
    </View>
  ))}</View>;
}

const styles = StyleSheet.create({ list: { gap: 12 }, item: { padding: 12, borderLeftWidth: 3, borderColor: color.primary, gap: 4 }, title: { color: color.text, fontSize: Platform.OS === 'web' ? 14 : 16, lineHeight: Platform.OS === 'web' ? 20 : 24, fontWeight: '600' }, meta: { color: color.textMuted, fontSize: Platform.OS === 'web' ? 13 : 16, lineHeight: Platform.OS === 'web' ? 18 : 24 } });
