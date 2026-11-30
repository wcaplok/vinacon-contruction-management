import AsyncStorage from '@react-native-async-storage/async-storage';
import { hasPendingOutboxItems, type OutboxStatus } from './queue-state';

export interface OutboxItem {
  id: string;
  accountId: number;
  command: 'PROGRESS_UPDATE' | 'TASK_REPORT_DONE' | 'TASK_REPORT_FIXED' | 'ISSUE_CREATE' | 'INSPECTION_RECORD';
  input: Record<string, unknown>;
  photos?: { clientUuid: string; localUri: string; criterionId?: number; takenAt: string; fileKey?: string }[];
  createdAt: string;
  status: OutboxStatus;
  attempts: number;
  lastError?: string;
  nextAttemptAt?: string;
  label: string;
}

type QueueListener = (accountId: number) => void;
const listeners = new Set<QueueListener>();
const writes = new Map<number, Promise<void>>();

function key(accountId: number): string {
  return `outbox:${accountId}`;
}

export async function readOutbox(accountId: number): Promise<OutboxItem[]> {
  const raw = await AsyncStorage.getItem(key(accountId));
  if (!raw) return [];
  try {
    const value: unknown = JSON.parse(raw);
    return Array.isArray(value) ? value as OutboxItem[] : [];
  } catch {
    return [];
  }
}

export async function hasPendingOutbox(accountId: number): Promise<boolean> {
  const items = await readOutbox(accountId);
  return hasPendingOutboxItems(items) || items.some((item) => item.status === 'SENDING');
}

export function subscribeOutbox(listener: QueueListener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export async function enqueueOutboxItem(item: OutboxItem): Promise<void> {
  await mutateOutbox(item.accountId, (items) => items.some((entry) => entry.id === item.id) ? items : [...items, item]);
}

export async function updateOutboxItem(
  accountId: number,
  id: string,
  update: (item: OutboxItem) => OutboxItem,
): Promise<void> {
  await mutateOutbox(accountId, (items) => items.map((item) => item.id === id ? update(item) : item));
}

export async function removeOutboxItem(accountId: number, id: string): Promise<void> {
  await mutateOutbox(accountId, (items) => items.filter((item) => item.id !== id));
}

async function mutateOutbox(accountId: number, update: (items: OutboxItem[]) => OutboxItem[]): Promise<void> {
  const previous = writes.get(accountId) ?? Promise.resolve();
  const current = previous.catch(() => undefined).then(async () => {
    const items = await readOutbox(accountId);
    const next = update(items);
    await AsyncStorage.setItem(key(accountId), JSON.stringify(next));
    for (const listener of listeners) listener(accountId);
  });
  writes.set(accountId, current);
  try {
    await current;
  } finally {
    if (writes.get(accountId) === current) writes.delete(accountId);
  }
}
