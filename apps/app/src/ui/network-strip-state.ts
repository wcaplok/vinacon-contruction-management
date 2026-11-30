import type { OutboxStatus } from '../offline/queue-state';

interface OutboxAttentionEntry {
  id: string;
  status: OutboxStatus;
}

export function getVisibleAttentionItems<T extends OutboxAttentionEntry>(
  items: readonly T[], dismissedIds: ReadonlySet<string>,
): T[] {
  return items.filter((item) => (item.status === 'NOT_APPLIED' || item.status === 'FAILED')
    && !dismissedIds.has(item.id));
}
