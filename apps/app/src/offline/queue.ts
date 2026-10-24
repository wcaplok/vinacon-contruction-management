import AsyncStorage from '@react-native-async-storage/async-storage';
import { hasPendingOutboxItems, type OutboxStatus } from './queue-state';

export interface OutboxItem {
  id: string;
  accountId: number;
  command: 'PROGRESS_UPDATE' | 'TASK_REPORT_DONE' | 'TASK_REPORT_FIXED' | 'ISSUE_CREATE' | 'INSPECTION_RECORD';
  input: Record<string, unknown>;
  photos?: { clientUuid: string; localUri: string; criterionId?: number; takenAt: string }[];
  createdAt: string;
  status: OutboxStatus;
  attempts: number;
  lastError?: string;
  label: string;
}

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
  return hasPendingOutboxItems(await readOutbox(accountId));
}
