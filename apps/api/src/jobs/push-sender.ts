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
    const sessionsByRecipient = new Map<string, Map<string, PushSession[]>>();
    for (const session of activeSessions) {
      const sessionsByToken = sessionsByRecipient.get(session.accountId) ?? new Map<string, PushSession[]>();
      const sessions = sessionsByToken.get(session.pushToken) ?? [];
      sessions.push(session);
      sessionsByToken.set(session.pushToken, sessions);
      sessionsByRecipient.set(session.accountId, sessionsByToken);
    }

    const outcomes = new Map<string, PushOutcome>();
    const deadSessionIds = new Set<string>();
    const messages: ExpoPushMessage[] = [];
    const messageRows: Array<{ rowId: string; sessionIds: string[] }> = [];
    for (const row of pending) {
      const outcome: PushOutcome = { row, sent: false, skippedNoToken: false, permanentErrors: [], transientErrors: [] };
      outcomes.set(row.id, outcome);
      const sessionsByToken = sessionsByRecipient.get(row.recipientId);
      if (!sessionsByToken || sessionsByToken.size === 0) {
        outcome.skippedNoToken = true;
        continue;
      }

      for (const sessions of sessionsByToken.values()) {
        const session = sessions[0];
        if (!session) continue;
        if (!Expo.isExpoPushToken(session.pushToken)) {
          for (const duplicate of sessions) deadSessionIds.add(duplicate.id);
          outcome.permanentErrors.push('Expo Push token không hợp lệ');
          continue;
        }
        messages.push({
          to: session.pushToken,
          title: row.projectName ?? 'VINACON',
          subtitle: eventSubtitle(row.eventCode),
          body: row.content,
          // Android 8+ chỉ hiện thông báo khi tin nhắn trỏ tới một kênh đã tạo trong app; thiếu
          // channelId là hệ thống chặn im lặng. priority 'high' mới bật heads-up trên Android.
          channelId: 'default',
          sound: 'default',
          priority: 'high',
          data: {
            notificationId: Number(row.id),
            objectType: row.objectType,
            objectId: Number(row.objectId),
            projectId: row.projectId === null ? null : Number(row.projectId),
          },
        });
        messageRows.push({ rowId: row.id, sessionIds: sessions.map(({ id }) => id) });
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
          for (const sessionId of item.sessionIds) deadSessionIds.add(sessionId);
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

/**
 * Phụ đề ngắn hiện trên thanh thông báo của điện thoại, để người dùng biết ngay đây là việc gì mà
 * không phải mở app. Nội dung chính vẫn là `content` đã soạn theo `EVENTS`; phụ đề chỉ là nhãn loại
 * việc. Mã lạ (sự kiện mới thêm mà quên ở đây) thì để trống, không chặn việc gửi.
 */
const eventSubtitles: Record<string, string> = {
  TASK_ASSIGNED: 'Công việc mới được giao',
  TASK_REVOKED: 'Công việc bị thu hồi',
  ACCEPTANCE_OVERDUE: 'Quá hạn tiếp nhận',
  TASK_ACCEPTED: 'Tổ đã tiếp nhận',
  TASK_STARTED: 'Công việc đã bắt đầu',
  REVIEW_REQUESTED: 'Yêu cầu xem xét',
  REVIEW_OVERDUE: 'Yêu cầu xem xét quá hạn',
  REVIEW_DECIDED: 'Đã xét yêu cầu',
  EXCEPTION_REQUESTED: 'Xin ngoại lệ',
  EXCEPTION_DECIDED: 'Đã xét ngoại lệ',
  INSPECTION_REQUESTED: 'Yêu cầu kiểm',
  CONSTRUCTION_DONE_WITHDRAWN: 'Rút lại báo Thi công xong',
  INSPECTION_WAIT_OVERDUE: 'Chờ kiểm quá lâu',
  INSPECTION_RECORDED: 'Đã có kết quả kiểm',
  CONSECUTIVE_FAIL: 'Kiểm Không đạt liên tiếp',
  TASK_PASSED: 'Công việc Đạt',
  REVISION_REQUESTED: 'Yêu cầu làm lại',
  CREW_REPORT_SUBMITTED: 'Báo cáo cấp tổ',
  TASK_COMPLETED: 'Công việc Hoàn tất',
  PREDECESSORS_READY: 'Đủ việc tiền nhiệm',
  ISSUE_NEW: 'Vướng mắc mới',
  ISSUE_ESCALATED: 'Vướng mắc chuyển cấp',
  ISSUE_TRANSFERRED: 'Vướng mắc chuyển người xử lý',
  ISSUE_OVERDUE: 'Vướng mắc quá hạn',
  ISSUE_REJECTED: 'Vướng mắc bị trả lại',
  ISSUE_ACCEPTED: 'Vướng mắc được tiếp nhận',
  ISSUE_RESOLVED: 'Vướng mắc đã giải quyết',
  ISSUE_CONFIRM_OVERDUE: 'Chờ xác nhận khắc phục',
  BLOCKING_ISSUE_CLOSED: 'Vướng mắc chặn đã đóng',
  TASK_PLAN_CHANGED: 'Đổi lịch, hạn',
  TASK_SUSPENDED: 'Công việc tạm dừng',
  TASK_RESUMED: 'Công việc tiếp tục',
  TASK_CANCELLED: 'Công việc bị hủy',
  TASK_REOPENED: 'Công việc mở lại',
  TASK_DUE_SOON: 'Sắp tới hạn',
  TASK_OVERDUE: 'Công việc quá hạn',
  CATALOG_SUBMITTED: 'Danh mục trình duyệt',
  CATALOG_ISSUED: 'Danh mục ban hành',
  CATALOG_RETURNED: 'Danh mục trả về',
  CREW_LEADER_CHANGED: 'Đổi Tổ trưởng',
  ACCOUNT_LOCKED_WITH_HOLDINGS: 'Tài khoản bị khóa',
  SYNC_NOT_APPLIED: 'Kết quả kiểm không áp dụng',
};

function eventSubtitle(eventCode: string): string {
  return eventSubtitles[eventCode] ?? '';
}
