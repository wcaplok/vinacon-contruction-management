import { Expo, type ExpoPushMessage, type ExpoPushTicket } from 'expo-server-sdk';
import { db } from '../db/kysely';
import { withAction } from '../db/withAction';

const expo = new Expo(process.env.EXPO_ACCESS_TOKEN ? { accessToken: process.env.EXPO_ACCESS_TOKEN } : {});
const notificationBatchSize = 100;
const pushBatchSize = 100;
const maxAttempts = 3;
const dayMs = 24 * 60 * 60 * 1000;
const systemActor = { accountId: null, actingRole: 'SYSTEM' as const };

export type PushTransport = (messages: ExpoPushMessage[]) => Promise<ExpoPushTicket[]>;

interface PendingPush {
  id: string;
  recipientId: string;
  projectId: string | null;
  projectName: string | null;
  eventCode: string;
  objectType: string;
  objectId: string;
  content: string;
  pushError: string | null;
}

interface PushSession {
  id: string;
  accountId: string;
  pushToken: string;
}

interface PushOutcome {
  row: PendingPush;
  sent: boolean;
  skippedNoToken: boolean;
  permanentErrors: string[];
  transientErrors: string[];
}

export interface PushSummary {
  sent: number;
  skippedNoToken: number;
  failed: number;
}

let sending = false;

export async function sendPendingPushes(sendFn: PushTransport = sendExpoPushes): Promise<PushSummary> {
  if (sending) return { sent: 0, skippedNoToken: 0, failed: 0 };
  sending = true;
  try {
    const pending = await db.selectFrom('notification as notification')
      .leftJoin('project as project', 'project.id', 'notification.project_id')
      .select([
        'notification.id as id',
        'notification.recipient_id as recipientId',
        'notification.project_id as projectId',
        'project.name as projectName',
        'notification.event_code as eventCode',
        'notification.object_type as objectType',
        'notification.object_id as objectId',
        'notification.content as content',
        'notification.push_error as pushError',
      ])
      .where('notification.needs_push', '=', true)
      .where('notification.pushed_at', 'is', null)
      .where('notification.created_at', '>=', new Date(Date.now() - dayMs))
      .where((eb) => eb.or([
        eb('notification.push_error', 'is', null),
        eb('notification.push_error', 'like', 'RETRY:%'),
      ]))
      .orderBy('notification.created_at', 'asc')
      .orderBy('notification.id', 'asc')
      .limit(notificationBatchSize)
      .execute() as PendingPush[];

    if (pending.length === 0) return { sent: 0, skippedNoToken: 0, failed: 0 };

    const recipientIds = [...new Set(pending.map((row) => row.recipientId))];
    const activeSessions = await db.selectFrom('auth_session')
      .select(['id', 'account_id as accountId', 'push_token as pushToken'])
      .where('account_id', 'in', recipientIds)
      .where('channel', '=', 'MOBILE')
      .where('ended_at', 'is', null)
      .where('push_token', 'is not', null)
      .execute() as PushSession[];
    const sessionsByRecipient = new Map<string, PushSession[]>();
    for (const session of activeSessions) {
      const sessions = sessionsByRecipient.get(session.accountId) ?? [];
      sessions.push(session);
      sessionsByRecipient.set(session.accountId, sessions);
    }

    const outcomes = new Map<string, PushOutcome>();
    const deadSessionIds = new Set<string>();
    const messages: ExpoPushMessage[] = [];
    const messageRows: Array<{ rowId: string; sessionId: string }> = [];
    for (const row of pending) {
      const outcome: PushOutcome = { row, sent: false, skippedNoToken: false, permanentErrors: [], transientErrors: [] };
      outcomes.set(row.id, outcome);
      const sessions = sessionsByRecipient.get(row.recipientId) ?? [];
      if (sessions.length === 0) {
        outcome.skippedNoToken = true;
        continue;
      }

      for (const session of sessions) {
        if (!Expo.isExpoPushToken(session.pushToken)) {
          deadSessionIds.add(session.id);
          outcome.permanentErrors.push('Expo Push token không hợp lệ');
          continue;
        }
        messages.push({
          to: session.pushToken,
          title: row.projectName ?? 'VINACON',
          body: row.content,
          data: {
            notificationId: Number(row.id),
            objectType: row.objectType,
            objectId: Number(row.objectId),
            projectId: row.projectId === null ? null : Number(row.projectId),
          },
        });
        messageRows.push({ rowId: row.id, sessionId: session.id });
      }
    }

    for (let start = 0; start < messages.length; start += pushBatchSize) {
      const chunk = messages.slice(start, start + pushBatchSize);
      const chunkRows = messageRows.slice(start, start + pushBatchSize);
      let tickets: ExpoPushTicket[];
      try {
        tickets = await sendFn(chunk);
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Không gửi được thông báo đẩy';
        for (const item of chunkRows) outcomes.get(item.rowId)?.transientErrors.push(message);
        continue;
      }

      for (let index = 0; index < chunkRows.length; index += 1) {
        const item = chunkRows[index];
          if (!item) continue;
        const ticket = tickets[index];
        const outcome = outcomes.get(item.rowId);
        if (!outcome) continue;
        if (!ticket) {
          outcome.transientErrors.push('Dịch vụ đẩy không trả kết quả cho thiết bị');
        } else if (ticket.status === 'ok') {
          outcome.sent = true;
        } else if (ticket.details?.error === 'DeviceNotRegistered') {
          deadSessionIds.add(item.sessionId);
          outcome.permanentErrors.push(ticket.message);
        } else {
          outcome.transientErrors.push(ticket.message);
        }
      }
    }

    const summary: PushSummary = { sent: 0, skippedNoToken: 0, failed: 0 };
    const now = new Date();
    await withAction(systemActor, 'SEND_PUSH', async (trx) => {
      for (const sessionId of deadSessionIds) {
        await trx.updateTable('auth_session')
          .set({ device_platform: null, push_token: null })
          .where('id', '=', sessionId)
          .where('channel', '=', 'MOBILE')
          .where('ended_at', 'is', null)
          .execute();
      }

      for (const outcome of outcomes.values()) {
        if (outcome.sent) {
          await trx.updateTable('notification')
            .set({ pushed_at: now, push_error: null })
            .where('id', '=', outcome.row.id)
            .where('pushed_at', 'is', null)
            .execute();
          summary.sent += 1;
          continue;
        }

        if (outcome.skippedNoToken) {
          await trx.updateTable('notification')
            .set({ push_error: 'NO_PUSH_TOKEN' })
            .where('id', '=', outcome.row.id)
            .where('pushed_at', 'is', null)
            .execute();
          summary.skippedNoToken += 1;
          continue;
        }

        const error = outcome.transientErrors[0] ?? outcome.permanentErrors[0] ?? 'Không gửi được thông báo đẩy';
        const attempt = getAttempt(outcome.row.pushError) + 1;
        if (outcome.transientErrors.length === 0 && outcome.permanentErrors.length > 0) {
          await trx.updateTable('notification')
            .set({ push_error: shorten(`DeviceNotRegistered: ${error}`) })
            .where('id', '=', outcome.row.id)
            .where('pushed_at', 'is', null)
            .execute();
        } else if (attempt >= maxAttempts) {
          await trx.updateTable('notification')
            .set({ push_error: shorten(`Gửi thông báo đẩy thất bại sau ${maxAttempts} lần: ${error}`) })
            .where('id', '=', outcome.row.id)
            .where('pushed_at', 'is', null)
            .execute();
        } else {
          await trx.updateTable('notification')
            .set({ push_error: shorten(`RETRY:${attempt}:${error}`) })
            .where('id', '=', outcome.row.id)
            .where('pushed_at', 'is', null)
            .execute();
        }
        summary.failed += 1;
      }
    });

    return summary;
  } finally {
    sending = false;
  }
}

async function sendExpoPushes(messages: ExpoPushMessage[]): Promise<ExpoPushTicket[]> {
  return expo.sendPushNotificationsAsync(messages);
}

function getAttempt(pushError: string | null): number {
  const match = /^RETRY:(\d+):/.exec(pushError ?? '');
  return match ? Number(match[1]) : 0;
}

function shorten(value: string): string {
  return value.slice(0, 255);
}
