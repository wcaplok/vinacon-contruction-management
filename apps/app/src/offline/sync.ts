import { ApiClientError, runCommand } from '../api/client';
import type { CommandInput } from '@vinacon/shared';
import {
  readOutbox,
  removeOutboxItem,
  updateOutboxItem,
} from './queue';

const activeFlushes = new Map<number, Promise<void>>();

export function flushOutbox(accountId: number): Promise<void> {
  const current = activeFlushes.get(accountId);
  if (current) return current;
  const flush = Promise.resolve().then(() => flushQueue(accountId)).finally(() => {
    if (activeFlushes.get(accountId) === flush) activeFlushes.delete(accountId);
  });
  activeFlushes.set(accountId, flush);
  return flush;
}

async function flushQueue(accountId: number): Promise<void> {
  while (true) {
    const item = (await readOutbox(accountId))
      .filter((entry) => entry.status === 'PENDING' || entry.status === 'SENDING')
      .sort((left, right) => left.createdAt.localeCompare(right.createdAt))[0];
    if (!item) return;
    if (item.nextAttemptAt && Date.parse(item.nextAttemptAt) > Date.now()) return;

    await updateOutboxItem(accountId, item.id, (current) => ({ ...current, status: 'SENDING' }));
    try {
      const result = await runCommand(item.command, item.input as CommandInput<typeof item.command>);
      if (isNotApplied(result)) {
        await updateOutboxItem(accountId, item.id, (current) => ({
          ...current,
          status: 'NOT_APPLIED',
          lastError: result.notAppliedReason ?? 'Dữ liệu đã lưu nhưng không áp dụng được.',
          nextAttemptAt: undefined,
        }));
      } else {
        await removeOutboxItem(accountId, item.id);
      }
    } catch (error) {
      if (error instanceof ApiClientError && error.status === 401) {
        await updateOutboxItem(accountId, item.id, (current) => ({
          ...current,
          status: 'PENDING',
          lastError: error.body.error.message,
          nextAttemptAt: undefined,
        }));
        return;
      }
      if (isTerminal(error)) {
        await updateOutboxItem(accountId, item.id, (current) => ({
          ...current,
          status: 'FAILED',
          lastError: error instanceof ApiClientError ? error.body.error.message : 'Dữ liệu không hợp lệ, cần kiểm tra lại.',
          nextAttemptAt: undefined,
        }));
        continue;
      }
      const attempts = item.attempts + 1;
      const delayMs = Math.min(60_000 * 2 ** item.attempts, 600_000);
      await updateOutboxItem(accountId, item.id, (current) => ({
        ...current,
        status: 'PENDING',
        attempts,
        lastError: error instanceof Error ? error.message : 'Chưa gửi được dữ liệu.',
        nextAttemptAt: new Date(Date.now() + delayMs).toISOString(),
      }));
      return;
    }
  }
}

function isNotApplied(value: unknown): value is { applied?: string; notAppliedReason?: string } {
  return typeof value === 'object' && value !== null && 'applied' in value
    && (value as { applied?: unknown }).applied === 'NOT_APPLIED';
}

function isTerminal(error: unknown): boolean {
  if (!(error instanceof ApiClientError)) return false;
  const code = error.body.error.code;
  if (['RULE', 'VALIDATION', 'FORBIDDEN', 'NOT_FOUND'].includes(code)) return true;
  return error.status < 500 && error.status !== 409;
}
