export type OutboxStatus = 'PENDING' | 'SENDING' | 'NOT_APPLIED' | 'FAILED';

export function countPendingOutboxItems(items: readonly { status: OutboxStatus }[]): number {
  return items.filter((item) => item.status === 'PENDING').length;
}

export function hasPendingOutboxItems(items: readonly { status: OutboxStatus }[]): boolean {
  return countPendingOutboxItems(items) > 0;
}
