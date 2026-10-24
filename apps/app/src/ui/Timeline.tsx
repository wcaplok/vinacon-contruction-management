import { StyleSheet, Text, View } from 'react-native';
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

const styles = StyleSheet.create({ list: { gap: 12 }, item: { padding: 12, borderLeftWidth: 3, borderColor: color.primary, gap: 4 }, title: { color: color.text, fontWeight: '600' }, meta: { color: color.textMuted, fontSize: 13 } });
