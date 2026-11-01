import * as Crypto from 'expo-crypto';
import { COMMANDS } from '@vinacon/shared';
import { enqueueOutboxItem, readOutbox } from './queue';

const pendingQueues = new Map<string, Promise<boolean>>();

export async function queueTaskReportFixed(
  accountId: number,
  taskId: number,
  taskCode: string,
  note: string,
): Promise<boolean> {
  const key = `${accountId}:${taskId}`;
  const activeQueue = pendingQueues.get(key);
  if (activeQueue) {
    await activeQueue;
    return false;
  }

  const queue = createOutboxItem(accountId, taskId, taskCode, note);
  pendingQueues.set(key, queue);
  try {
    return await queue;
  } finally {
    if (pendingQueues.get(key) === queue) pendingQueues.delete(key);
  }
}

async function createOutboxItem(accountId: number, taskId: number, taskCode: string, note: string): Promise<boolean> {
  const outbox = await readOutbox(accountId);
  const alreadyQueued = outbox.some((item) => item.command === 'TASK_REPORT_FIXED'
    && Number(item.input.taskId) === taskId
    && (item.status === 'PENDING' || item.status === 'SENDING'));
  if (alreadyQueued) return false;

  const clientUuid = Crypto.randomUUID();
  const deviceTime = new Date().toISOString();
  const trimmedNote = note.trim();
  const input = COMMANDS.TASK_REPORT_FIXED.input.parse({
    taskId,
    ...(trimmedNote ? { note: trimmedNote } : {}),
    clientUuid,
    deviceTime,
  });
  await enqueueOutboxItem({
    id: clientUuid,
    accountId,
    command: 'TASK_REPORT_FIXED',
    input: input as Record<string, unknown>,
    createdAt: deviceTime,
    status: 'PENDING',
    attempts: 0,
    label: `Báo Đã khắc phục · ${taskCode}`,
  });
  return true;
}
