import { ApiClientError, runCommand, uploadInspectionPhoto } from '../api/client';
import type { CommandInput } from '@vinacon/shared';
import { File as ExpoFile } from 'expo-file-system';
import { getStoredToken } from '../session-storage';
import { removeInspectionDraft } from './inspection-draft';
import {
  readOutbox,
  removeOutboxItem,
  updateOutboxItem,
} from './queue';

const activeFlushes = new Map<number, Promise<void>>();

export function flushOutbox(accountId: number, token: string | null): Promise<void> {
  if (!token) return Promise.resolve();
  const current = activeFlushes.get(accountId);
  if (current) return current;
  const flush = Promise.resolve().then(() => flushQueue(accountId, token)).finally(() => {
    if (activeFlushes.get(accountId) === flush) activeFlushes.delete(accountId);
  });
  activeFlushes.set(accountId, flush);
  return flush;
}

async function flushQueue(accountId: number, token: string): Promise<void> {
  while (await getStoredToken() === token) {
    const item = (await readOutbox(accountId))
      .filter((entry) => entry.status === 'PENDING' || entry.status === 'SENDING')
      .sort((left, right) => left.createdAt.localeCompare(right.createdAt))[0];
    if (!item) return;
    if (item.nextAttemptAt && Date.parse(item.nextAttemptAt) > Date.now()) return;

    await updateOutboxItem(accountId, item.id, (current) => ({ ...current, status: 'SENDING' }));
    try {
      const commandInput = { ...item.input };
      if (item.command === 'INSPECTION_RECORD' && item.photos?.length) {
        const requestId = Number(commandInput.requestId);
        const uploaded = [] as { fileKey: string; clientUuid: string; takenAt: string; criterionId?: number }[];
        for (const photo of item.photos) {
          const response = await uploadInspectionPhoto({
            localUri: photo.localUri,
            clientUuid: photo.clientUuid,
            requestId,
            deviceTime: photo.takenAt,
          }, token) as { data?: { fileKey?: string } };
          const fileKey = response.data?.fileKey;
          if (!fileKey) throw new Error('Máy chủ không trả về khóa ảnh');
          uploaded.push({ fileKey, clientUuid: photo.clientUuid, takenAt: photo.takenAt,
            ...(photo.criterionId === undefined ? {} : { criterionId: photo.criterionId }) });
        }
        commandInput.photos = uploaded;
      }
      const result = await runCommand(item.command, commandInput as CommandInput<typeof item.command>, token);
      if (isNotApplied(result)) {
        await cleanupInspectionLocalData(item);
        await updateOutboxItem(accountId, item.id, (current) => ({
          ...current,
          status: 'NOT_APPLIED',
          lastError: result.notAppliedReason ?? 'Dữ liệu đã lưu nhưng không áp dụng được.',
          nextAttemptAt: undefined,
        }));
      } else {
        await cleanupInspectionLocalData(item);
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

async function cleanupInspectionLocalData(item: import('./queue').OutboxItem): Promise<void> {
  if (item.command !== 'INSPECTION_RECORD') return;
  for (const photo of item.photos ?? []) {
    try {
      const file = new ExpoFile(photo.localUri);
      if (file.exists) file.delete();
    } catch {
      // Tệp đã được máy chủ ghi nhận; dọn cục bộ không được chặn mục đã đồng bộ.
    }
  }
  const requestId = Number(item.input.requestId);
  if (Number.isSafeInteger(requestId) && requestId > 0) await removeInspectionDraft(item.accountId, requestId);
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
