import { beforeAll, describe, expect, it } from 'vitest';
import type { ExpoPushMessage } from 'expo-server-sdk';
import type { Role } from '@vinacon/shared';
import { db } from '../db/kysely';
import { withAction } from '../db/withAction';
import { resolveNotificationTarget } from '../queries/NOTIFICATIONS';
import { sendPendingPushes } from '../jobs/push-sender';
import { subscribeQueryChanges, type QueryChanges } from '../services/query-changes';
import { cmd, login, q, request, sessionIdForToken, useTestDatabase, type Session } from './helpers';

useTestDatabase();

interface Created {
  ok: true;
  id: number;
}

interface NotificationFeed {
  items: Array<{ id: number; content: string; readAt: string | null; target: { screen: string; params: Record<string, string | number> } | null }>;
  total: number;
  unreadCount: number;
}

interface NotificationTargetCase {
  channel: 'WEB' | 'MOBILE';
  eventCode: string;
  objectType: string;
  objectId: number;
  projectId: number | null;
  roles: ReadonlySet<Role>;
  isAdmin: boolean;
  taskId?: number | null;
  workTypeId?: number | null;
  conclusion?: string | null;
}

interface Setup {
  taskId: number;
  leader: Session;
  otherLeader: Session;
  qcMobile: Session;
  coordinator: Session;
}

let setup: Setup;

describe('TC-51: Thông báo (FR-51)', () => {
  beforeAll(async () => {
    setup = await prepare();
  });

  it('đánh dấu toàn bộ qua các trang, đúng người nhận trên Web và Mobile', async () => {
    const readBefore = new Date('2026-10-01T01:00:00Z');
    const before = await withAction({ accountId: null, actingRole: 'SYSTEM' }, 'TC_51_MARK_ALL', async (trx) => {
      const create = (recipientId: number, content: string, readAt: Date | null = null) => ({
        recipient_id: String(recipientId), event_code: 'TASK_ASSIGNED', object_type: 'task',
        object_id: String(setup.taskId), project_id: '1', content, needs_push: false, read_at: readAt,
      });
      const rows = await trx.insertInto('notification').values([
        create(setup.coordinator.accountId, 'Thông báo đã đọc trước khi đánh dấu hàng loạt', readBefore),
        ...Array.from({ length: 21 }, (_, i) => create(setup.coordinator.accountId, `Công việc mới cần theo dõi ${i + 1}`)),
        create(setup.leader.accountId, 'Thông báo của Tổ trưởng cần giữ trạng thái chưa đọc'),
      ]).returning('id').execute();
      return rows[0]!.id;
    });
    const markAll = (session: Session | null) => request('/api/v1/notifications/read-all', { method: 'POST', body: {}, session });
    expect((await markAll(null)).response.status).toBe(401);
    const leaderBefore = await q<NotificationFeed>(setup.leader, 'NOTIFICATIONS', { page: 1, pageSize: 20 });
    expect(leaderBefore.body.unreadCount).toBeGreaterThan(0);
    const coordinatorMessages: QueryChanges[] = [];
    const leaderMessages: QueryChanges[] = [];
    const stopCoordinator = subscribeQueryChanges(new Set([1]), (change) => coordinatorMessages.push(change), setup.coordinator.accountId);
    const stopLeader = subscribeQueryChanges(new Set([1]), (change) => leaderMessages.push(change), setup.leader.accountId);
    try {
      expect((await markAll(setup.coordinator)).response.status).toBe(200);
      expect(coordinatorMessages).toEqual([{ queries: ['NOTIFICATIONS'], projectIds: [] }]);
      expect(leaderMessages).toEqual([]);

      const pageTwo = await q<NotificationFeed>(setup.coordinator, 'NOTIFICATIONS', { page: 2, pageSize: 20 });
      expect(pageTwo.body.unreadCount).toBe(0);
      expect(pageTwo.body.items.length).toBeGreaterThan(0);
      expect(pageTwo.body.items.every((item) => item.readAt !== null)).toBe(true);
      const preserved = await db.selectFrom('notification').select('read_at').where('id', '=', before).executeTakeFirstOrThrow();
      expect(preserved.read_at).toEqual(readBefore);
      expect((await markAll(setup.coordinator)).response.status).toBe(200);
      expect(coordinatorMessages).toHaveLength(1);

      const leaderAfter = await q<NotificationFeed>(setup.leader, 'NOTIFICATIONS', { page: 1, pageSize: 20 });
      expect(leaderAfter.body.unreadCount).toBe(leaderBefore.body.unreadCount);
      expect((await markAll(setup.leader)).response.status).toBe(200);
      expect((await q<NotificationFeed>(setup.leader, 'NOTIFICATIONS')).body.unreadCount).toBe(0);
      expect(leaderMessages).toEqual([{ queries: ['NOTIFICATIONS'], projectIds: [] }]);
      expect(coordinatorMessages).toHaveLength(1);
    } finally {
      stopCoordinator();
      stopLeader();
    }
  });

  it('lọc riêng thông báo Chưa đọc và phát tín hiệu khi đánh dấu từng thông báo', async () => {
    const created = await withAction({ accountId: null, actingRole: 'SYSTEM' }, 'TC_51_MARK_ONE', async (trx) => trx
      .insertInto('notification')
      .values([
        {
          recipient_id: String(setup.leader.accountId), project_id: '1', event_code: 'TASK_ASSIGNED',
          object_type: 'task', object_id: String(setup.taskId), content: 'TC-51 thông báo riêng cần đánh dấu', needs_push: false,
        },
        {
          recipient_id: String(setup.leader.accountId), project_id: '1', event_code: 'TASK_ASSIGNED',
          object_type: 'task', object_id: String(setup.taskId), content: 'TC-51 thông báo đã đọc không nằm trong bộ lọc',
          needs_push: false, read_at: new Date('2026-10-01T01:00:00Z'),
        },
      ])
      .returning(['id', 'content'])
      .execute());
    const unreadNotification = created.find((row) => row.content.includes('cần đánh dấu'))!;
    const readNotification = created.find((row) => row.content.includes('đã đọc'))!;
    const unreadBefore = await q<NotificationFeed>(setup.leader, 'NOTIFICATIONS', {
      page: 1, pageSize: 20, unreadOnly: true,
    });
    expect(unreadBefore.body.items.map((item) => item.id)).toContain(Number(unreadNotification.id));
    expect(unreadBefore.body.items.map((item) => item.id)).not.toContain(Number(readNotification.id));

    const webUpdates: QueryChanges[] = [];
    const mobileUpdates: QueryChanges[] = [];
    const otherAccountUpdates: QueryChanges[] = [];
    const stopWeb = subscribeQueryChanges(new Set([1]), (change) => webUpdates.push(change), setup.leader.accountId);
    const stopMobile = subscribeQueryChanges(new Set([1]), (change) => mobileUpdates.push(change), setup.leader.accountId);
    const stopOtherAccount = subscribeQueryChanges(new Set([1]), (change) => otherAccountUpdates.push(change), setup.coordinator.accountId);
    try {
      expect((await cmd(setup.leader, 'NOTIFICATION_MARK_READ', {
        notificationId: Number(unreadNotification.id),
      })).response.status).toBe(200);
      const expectedUpdate = [{ queries: ['NOTIFICATIONS'], projectIds: [] }];
      expect(webUpdates).toEqual(expectedUpdate);
      expect(mobileUpdates).toEqual(expectedUpdate);
      expect(otherAccountUpdates).toEqual([]);

      const unreadAfter = await q<NotificationFeed>(setup.leader, 'NOTIFICATIONS', {
        page: 1, pageSize: 20, unreadOnly: true,
      });
      expect(unreadAfter.body.items.map((item) => item.id)).not.toContain(Number(unreadNotification.id));
      expect(unreadAfter.body.total).toBe(unreadBefore.body.total - 1);
      expect(unreadAfter.body.unreadCount).toBe(unreadBefore.body.unreadCount - 1);

      const allAfter = await q<NotificationFeed>(setup.leader, 'NOTIFICATIONS', {
        page: 1, pageSize: 20, unreadOnly: false,
      });
      expect(allAfter.body.items.find((item) => item.id === Number(unreadNotification.id))?.readAt).not.toBeNull();
      expect(allAfter.body.items.map((item) => item.id)).toContain(Number(readNotification.id));
      expect((await cmd(setup.leader, 'NOTIFICATION_MARK_READ', {
        notificationId: Number(unreadNotification.id),
      })).response.status).toBe(200);
      expect(webUpdates).toHaveLength(1);
      expect(mobileUpdates).toHaveLength(1);
      expect((await cmd(setup.coordinator, 'NOTIFICATION_MARK_READ', {
        notificationId: Number(unreadNotification.id),
      })).response.status).toBe(404);
      expect(otherAccountUpdates).toEqual([]);
    } finally {
      stopWeb();
      stopMobile();
      stopOtherAccount();
    }
  });

  it('lọc theo dự án và chỉ đánh dấu đã đọc trong dự án đang chọn', async () => {
    const admin = await login('0900000001');
    const manager = await login('0900000002');
    const projectResult = await cmd<Created>(admin, 'PROJECT_CREATE', {
      code: `TC51-${Date.now().toString().slice(-8)}`,
      name: 'Dự án kiểm thử lọc thông báo',
      managerAccountId: manager.accountId,
    });
    expect(projectResult.response.status).toBe(200);
    const otherProjectId = projectResult.body.id;
    const created = await withAction({ accountId: null, actingRole: 'SYSTEM' }, 'TC_51_PROJECT_FILTER', async (trx) => trx
      .insertInto('notification')
      .values([
        {
          recipient_id: String(manager.accountId), project_id: '1', event_code: 'TASK_ASSIGNED',
          object_type: 'task', object_id: String(setup.taskId), content: 'TC-51 dự án NXA chưa đọc', needs_push: false,
        },
        {
          recipient_id: String(manager.accountId), project_id: String(otherProjectId), event_code: 'TASK_ASSIGNED',
          object_type: 'task', object_id: String(setup.taskId), content: 'TC-51 dự án khác chưa đọc', needs_push: false,
        },
        {
          recipient_id: String(manager.accountId), project_id: String(otherProjectId), event_code: 'TASK_ASSIGNED',
          object_type: 'task', object_id: String(setup.taskId), content: 'TC-51 dự án khác đã đọc',
          needs_push: false, read_at: new Date('2026-10-01T01:00:00Z'),
        },
      ])
      .returning(['id', 'content'])
      .execute());
    const nxaUnreadId = Number(created.find((row) => row.content.includes('dự án NXA'))!.id);
    const otherUnreadId = Number(created.find((row) => row.content.includes('chưa đọc') && row.content.includes('khác'))!.id);
    const otherReadId = Number(created.find((row) => row.content.includes('đã đọc'))!.id);
    const nxaBefore = await q<NotificationFeed>(manager, 'NOTIFICATIONS', {
      page: 1, pageSize: 200, projectId: 1, unreadOnly: true,
    });
    const otherBefore = await q<NotificationFeed>(manager, 'NOTIFICATIONS', {
      page: 1, pageSize: 200, projectId: otherProjectId, unreadOnly: true,
    });
    const allBefore = await q<NotificationFeed>(manager, 'NOTIFICATIONS', { page: 1, pageSize: 200 });
    expect(nxaBefore.response.status).toBe(200);
    expect(otherBefore.response.status).toBe(200);
    expect(allBefore.response.status).toBe(200);
    expect(nxaBefore.body.items.map((item) => item.id)).toContain(nxaUnreadId);
    expect(nxaBefore.body.items.map((item) => item.id)).not.toContain(otherUnreadId);
    expect(otherBefore.body.items.map((item) => item.id)).toContain(otherUnreadId);
    expect(otherBefore.body.items.map((item) => item.id)).not.toContain(otherReadId);
    expect(otherBefore.body.unreadCount).toBeGreaterThan(0);

    expect((await cmd(manager, 'NOTIFICATION_MARK_ALL_READ', { projectId: otherProjectId })).response.status).toBe(200);
    const nxaAfter = await q<NotificationFeed>(manager, 'NOTIFICATIONS', {
      page: 1, pageSize: 200, projectId: 1, unreadOnly: true,
    });
    const otherAfter = await q<NotificationFeed>(manager, 'NOTIFICATIONS', {
      page: 1, pageSize: 200, projectId: otherProjectId, unreadOnly: true,
    });
    const allAfter = await q<NotificationFeed>(manager, 'NOTIFICATIONS', { page: 1, pageSize: 200 });
    const otherAllAfter = await q<NotificationFeed>(manager, 'NOTIFICATIONS', {
      page: 1, pageSize: 200, projectId: otherProjectId, unreadOnly: false,
    });
    expect(nxaAfter.body.unreadCount).toBe(nxaBefore.body.unreadCount);
    expect(nxaAfter.body.items.map((item) => item.id)).toContain(nxaUnreadId);
    expect(otherAfter.body.unreadCount).toBe(0);
    expect(allAfter.body.unreadCount).toBe(allBefore.body.unreadCount - otherBefore.body.unreadCount);
    expect(otherAllAfter.body.total).toBe(2);
    expect(otherAllAfter.body.items.find((item) => item.id === otherUnreadId)?.readAt).not.toBeNull();
    expect(otherAllAfter.body.items.find((item) => item.id === otherReadId)?.readAt).not.toBeNull();
  });

  it('chỉ phiên Mobile cập nhật được mã nhận thông báo đẩy', async () => {
    const pushToken = 'ExponentPushToken[TC51-leader]';
    const mobile = await cmd(setup.leader, 'AUTH_SET_PUSH_TOKEN', { devicePlatform: 'ANDROID', pushToken });
    expect(mobile.response.status).toBe(200);

    const sessionId = await sessionIdForToken(setup.leader.token);
    const stored = await db.selectFrom('auth_session').select(['device_platform as devicePlatform', 'push_token as pushToken'])
      .where('id', '=', sessionId).executeTakeFirstOrThrow();
    expect(stored).toEqual({ devicePlatform: 'ANDROID', pushToken });

    const cleared = await cmd(setup.leader, 'AUTH_SET_PUSH_TOKEN', { devicePlatform: 'ANDROID', pushToken: null });
    expect(cleared.response.status).toBe(200);
    const clearedSession = await db.selectFrom('auth_session').select(['device_platform as devicePlatform', 'push_token as pushToken'])
      .where('id', '=', sessionId).executeTakeFirstOrThrow();
    expect(clearedSession).toEqual({ devicePlatform: null, pushToken: null });

    const web = await cmd(setup.coordinator, 'AUTH_SET_PUSH_TOKEN', { devicePlatform: 'IOS', pushToken: 'ExponentPushToken[TC51-web]' });
      expect(web.response.status).toBe(403);
    expect(web.body).toMatchObject({ error: { code: 'WRONG_CHANNEL' } });
  });

  it('gửi đẩy theo token, giữ thông báo trong ứng dụng khi thiếu token hoặc thiết bị đã hủy token', async () => {
    const successToken = 'ExponentPushToken[TC51-success]';
    const deadToken = 'ExponentPushToken[TC51-unregistered]';
    expect((await cmd(setup.leader, 'AUTH_SET_PUSH_TOKEN', { devicePlatform: 'ANDROID', pushToken: successToken })).response.status).toBe(200);
    expect((await cmd(setup.otherLeader, 'AUTH_SET_PUSH_TOKEN', { devicePlatform: 'IOS', pushToken: deadToken })).response.status).toBe(200);

    const rows = await withAction({ accountId: null, actingRole: 'SYSTEM' }, 'TC_51_FIXTURE', async (trx) => trx
      .insertInto('notification')
      .values([
        { recipient_id: String(setup.leader.accountId), project_id: '1', event_code: 'TASK_ASSIGNED', object_type: 'task', object_id: String(setup.taskId), content: 'TC51 đã gửi thành công', needs_push: true },
        { recipient_id: String(setup.otherLeader.accountId), project_id: '1', event_code: 'TASK_ASSIGNED', object_type: 'task', object_id: String(setup.taskId), content: 'TC51 thiết bị đã hủy token', needs_push: true },
        { recipient_id: String(setup.qcMobile.accountId), project_id: '1', event_code: 'TASK_ASSIGNED', object_type: 'task', object_id: String(setup.taskId), content: 'TC51 không có token', needs_push: true },
      ])
      .returning(['id', 'recipient_id as recipientId', 'content'])
      .execute());

      const sentMessages: ExpoPushMessage[] = [];
    const result = await sendPendingPushes(async (messages) => {
      sentMessages.push(...messages);
      return messages.map((message) => message.to === deadToken
        ? { status: 'error' as const, message: 'Token không còn đăng ký', details: { error: 'DeviceNotRegistered' as const } }
        : { status: 'ok' as const, id: 'ticket-tc51' });
    });

    expect(sentMessages).toHaveLength(2);
      expect(sentMessages.flatMap((message) => message.to).sort()).toEqual([deadToken, successToken].sort());
      const project = await db.selectFrom('project').select('name').where('id', '=', '1').executeTakeFirstOrThrow();
      expect(sentMessages.every((message) => message.title === project.name)).toBe(true);
    expect(result).toMatchObject({ sent: 1, skippedNoToken: 1, failed: 1 });

    const sent = rows.find((row) => row.content === 'TC51 đã gửi thành công')!;
    const dead = rows.find((row) => row.content === 'TC51 thiết bị đã hủy token')!;
    const noToken = rows.find((row) => row.content === 'TC51 không có token')!;
    const [sentRow, deadRow, noTokenRow] = await Promise.all([
      db.selectFrom('notification').select(['pushed_at as pushedAt', 'push_error as pushError']).where('id', '=', String(sent.id)).executeTakeFirstOrThrow(),
      db.selectFrom('notification').select(['pushed_at as pushedAt', 'push_error as pushError']).where('id', '=', String(dead.id)).executeTakeFirstOrThrow(),
      db.selectFrom('notification').select(['pushed_at as pushedAt', 'push_error as pushError']).where('id', '=', String(noToken.id)).executeTakeFirstOrThrow(),
    ]);
    expect(sentRow.pushedAt).not.toBeNull();
    expect(sentRow.pushError).toBeNull();
      expect(deadRow.pushedAt).toBeNull();
      expect(deadRow.pushError).toMatch(/^DeviceNotRegistered:/);
    expect(noTokenRow).toMatchObject({ pushedAt: null, pushError: 'NO_PUSH_TOKEN' });

    const clearedSession = await db.selectFrom('auth_session').select(['device_platform as devicePlatform', 'push_token as pushToken'])
      .where('account_id', '=', String(setup.otherLeader.accountId)).where('channel', '=', 'MOBILE').where('ended_at', 'is', null)
      .orderBy('created_at', 'desc').executeTakeFirstOrThrow();
    expect(clearedSession).toEqual({ devicePlatform: null, pushToken: null });

    const [leaderFeed, otherFeed, qcFeed] = await Promise.all([
      q<NotificationFeed>(setup.leader, 'NOTIFICATIONS', { page: 1, pageSize: 20 }),
      q<NotificationFeed>(setup.otherLeader, 'NOTIFICATIONS', { page: 1, pageSize: 20 }),
      q<NotificationFeed>(setup.qcMobile, 'NOTIFICATIONS', { page: 1, pageSize: 20 }),
    ]);
    expect(leaderFeed.body.items.some((item) => item.id === Number(sent.id))).toBe(true);
    expect(otherFeed.body.items.some((item) => item.id === Number(dead.id))).toBe(true);
    expect(qcFeed.body.items.some((item) => item.id === Number(noToken.id))).toBe(true);
    expect(qcFeed.body.unreadCount).toBeGreaterThan(0);

    const before = await snapshotTask(setup.taskId);
    const read = await cmd(setup.leader, 'NOTIFICATION_MARK_READ', { notificationId: Number(sent.id) });
    expect(read.response.status).toBe(200);
    expect(await snapshotTask(setup.taskId)).toEqual(before);
    expect((await q<NotificationFeed>(setup.leader, 'NOTIFICATIONS', { page: 1, pageSize: 20 })).body.items.find((item) => item.id === Number(sent.id))?.readAt).not.toBeNull();

      const transient = await withAction({ accountId: null, actingRole: 'SYSTEM' }, 'TC_51_FIXTURE', async (trx) => trx
        .insertInto('notification')
        .values({ recipient_id: String(setup.leader.accountId), project_id: '1', event_code: 'TASK_ASSIGNED', object_type: 'task', object_id: String(setup.taskId), content: 'TC51 lỗi gửi tạm thời', needs_push: true })
        .returning('id')
        .executeTakeFirstOrThrow());
      for (let attempt = 1; attempt <= 3; attempt += 1) {
        const failed = await sendPendingPushes(async () => { throw new Error('Lỗi mạng TC-51'); });
        expect(failed.failed).toBe(1);
        const row = await db.selectFrom('notification').select('push_error as pushError')
          .where('id', '=', String(transient.id)).executeTakeFirstOrThrow();
        if (attempt < 3) expect(row.pushError).toMatch(new RegExp(`^RETRY:${attempt}:`));
        else expect(row.pushError).toContain('sau 3 lần');
      }
      expect((await q<NotificationFeed>(setup.leader, 'NOTIFICATIONS', { page: 1, pageSize: 20 })).body.items.some((item) => item.id === Number(transient.id))).toBe(true);
  });

  it('đẩy tới mọi thiết bị, gộp các phiên cùng thiết bị và bỏ phiên đã đăng xuất', async () => {
    const firstToken = 'ExponentPushToken[TC51-multi-first]';
    const secondToken = 'ExponentPushToken[TC51-multi-second]';
    const secondSession = await login('0900000011', 'Vinacon2026', 'MOBILE');
    const duplicateDeviceSession = await login('0900000011', 'Vinacon2026', 'MOBILE');
    expect((await cmd(setup.leader, 'AUTH_SET_PUSH_TOKEN', { devicePlatform: 'ANDROID', pushToken: firstToken })).response.ok).toBe(true);
    expect((await cmd(secondSession, 'AUTH_SET_PUSH_TOKEN', { devicePlatform: 'ANDROID', pushToken: secondToken })).response.ok).toBe(true);
    expect((await cmd(duplicateDeviceSession, 'AUTH_SET_PUSH_TOKEN', { devicePlatform: 'ANDROID', pushToken: firstToken })).response.ok).toBe(true);

    const notifications = await withAction({ accountId: null, actingRole: 'SYSTEM' }, 'TC_51_MULTI_DEVICE', async (trx) => trx
      .insertInto('notification')
      .values([
        { recipient_id: String(setup.leader.accountId), project_id: '1', event_code: 'TASK_ASSIGNED', object_type: 'task', object_id: String(setup.taskId), content: 'TC51 nhiều thiết bị cần đẩy', needs_push: true },
        { recipient_id: String(setup.leader.accountId), project_id: '1', event_code: 'TASK_ACCEPTED', object_type: 'task', object_id: String(setup.taskId), content: 'TC51 chỉ trong ứng dụng', needs_push: false },
      ])
      .returning(['id', 'content'])
      .execute());
    const messages: ExpoPushMessage[] = [];
    const result = await sendPendingPushes(async (batch) => {
      messages.push(...batch);
      return batch.map((message) => ({ status: 'ok' as const, id: `ticket-${message.to}` }));
    });

    expect(messages.map((message) => message.to).sort()).toEqual([firstToken, secondToken].sort());
    expect(result.sent).toBe(1);
    const [pushedRow, inAppOnlyRow] = await Promise.all(notifications.map((row) => db.selectFrom('notification')
      .select(['pushed_at as pushedAt', 'push_error as pushError'])
      .where('id', '=', String(row.id))
      .executeTakeFirstOrThrow()));
    expect(pushedRow?.pushedAt).not.toBeNull();
    expect(inAppOnlyRow).toEqual({ pushedAt: null, pushError: null });

    await cmd(secondSession, 'AUTH_LOGOUT', {});
    await withAction({ accountId: null, actingRole: 'SYSTEM' }, 'TC_51_LOGGED_OUT_DEVICE', async (trx) => trx
      .insertInto('notification')
      .values({ recipient_id: String(setup.leader.accountId), project_id: '1', event_code: 'TASK_ASSIGNED', object_type: 'task', object_id: String(setup.taskId), content: 'TC51 thiết bị đã đăng xuất', needs_push: true })
      .execute());
    const afterLogoutMessages: ExpoPushMessage[] = [];
    await sendPendingPushes(async (batch) => {
      afterLogoutMessages.push(...batch);
      return batch.map(() => ({ status: 'ok' as const, id: 'ticket-tc51-after-logout' }));
    });
    expect(afterLogoutMessages.map((message) => message.to)).toEqual([firstToken]);
    await cmd(duplicateDeviceSession, 'AUTH_LOGOUT', {});
  });

  it('ánh xạ đủ loại đối tượng tới đúng màn hình theo kênh và vai trò hiện tại', () => {
    const base: NotificationTargetCase = {
      channel: 'WEB', eventCode: 'TASK_ASSIGNED', objectType: 'task', objectId: 51, projectId: 1,
      roles: new Set<Role>(['COORDINATOR']), isAdmin: false, taskId: 51,
    };
    const resolve = (overrides: Partial<NotificationTargetCase> = {}) => resolveNotificationTarget({ ...base, ...overrides });

    expect(resolve()).toEqual({ screen: 'MH-W16', params: { projectId: 1, taskId: 51 } });
    expect(resolve({ channel: 'MOBILE' })).toEqual({ screen: 'MH-M02', params: { taskId: 51 } });
    expect(resolve({ objectType: 'issue', objectId: 52 })).toEqual({ screen: 'MH-W19', params: { projectId: 1, issueId: 52 } });
    expect(resolve({ channel: 'MOBILE', objectType: 'issue', objectId: 52 })).toEqual({ screen: 'MH-M10', params: { projectId: 1, issueId: 52 } });
    expect(resolve({ eventCode: 'REVIEW_REQUESTED', objectType: 'review_request', objectId: 53, taskId: 51 })).toEqual({ screen: 'MH-W17', params: { projectId: 1 } });
    expect(resolve({ channel: 'MOBILE', eventCode: 'REVIEW_REQUESTED', objectType: 'review_request', objectId: 53, taskId: 51 })).toEqual({ screen: 'MH-M18', params: { projectId: 1 } });
    expect(resolve({ channel: 'MOBILE', eventCode: 'EXCEPTION_DECIDED', objectType: 'task', objectId: 51, taskId: 51, roles: new Set<Role>(['CREW_LEADER']) })).toEqual({ screen: 'MH-M03', params: { taskId: 51 } });
    expect(resolve({ channel: 'WEB', eventCode: 'EXCEPTION_REQUESTED', objectType: 'start_exception', objectId: 54, taskId: 51, roles: new Set<Role>(['PROJECT_MANAGER']) })).toEqual({ screen: 'MH-W18', params: { projectId: 1 } });
    expect(resolve({ channel: 'MOBILE', eventCode: 'EXCEPTION_REQUESTED', objectType: 'start_exception', objectId: 54, taskId: 51, roles: new Set<Role>(['PROJECT_MANAGER']) })).toEqual({ screen: 'MH-M19', params: { projectId: 1 } });
    expect(resolve({ eventCode: 'INSPECTION_REQUESTED', objectType: 'inspection_request', objectId: 55, taskId: 51, roles: new Set<Role>(['QC']) })).toEqual({ screen: 'MH-W20', params: { projectId: 1 } });
    expect(resolve({ channel: 'MOBILE', eventCode: 'INSPECTION_REQUESTED', objectType: 'inspection_request', objectId: 55, taskId: 51, roles: new Set<Role>(['QC']) })).toEqual({ screen: 'MH-M14', params: { requestId: 55 } });
    expect(resolve({ channel: 'MOBILE', eventCode: 'INSPECTION_RECORDED', objectType: 'inspection', objectId: 56, taskId: 51, conclusion: 'FAIL', roles: new Set<Role>(['CREW_LEADER']) })).toEqual({ screen: 'MH-M07', params: { inspectionId: 56 } });
    expect(resolve({ eventCode: 'CATALOG_ISSUED', objectType: 'catalog_version', objectId: 57, workTypeId: 58, roles: new Set<Role>(['PROJECT_MANAGER']) })).toEqual({ screen: 'MH-W12', params: { projectId: 1, workTypeId: 58 } });
    expect(resolve({ channel: 'MOBILE', objectType: 'catalog_version', objectId: 57, workTypeId: 58 })).toBeNull();
    expect(resolve({ objectType: 'crew', objectId: 59, roles: new Set<Role>(['COORDINATOR']) })).toEqual({ screen: 'MH-W03', params: { crewId: 59 } });
      expect(resolve({ channel: 'MOBILE', objectType: 'crew', objectId: 59, roles: new Set<Role>(['CREW_LEADER']) })).toBeNull();
      expect(resolve({ objectType: 'account', objectId: 60, roles: new Set<Role>(['PROJECT_MANAGER']) })).toBeNull();
      expect(resolve({ objectType: 'account', objectId: 60, projectId: null, isAdmin: true, roles: new Set<Role>() })).toEqual({ screen: 'MH-W01', params: { accountId: 60 } });
    expect(resolve({ projectId: null })).toBeNull();
      expect(resolve({ isAdmin: true })).toEqual({ screen: 'MH-W16', params: { projectId: 1, taskId: 51 } });
  });
});

async function prepare(): Promise<Setup> {
  const projectId = 1;
  const manager = await login('0900000002');
  const qc = await login('0900000005');
  const coordinator = await login('0900000003');
  const leader = await login('0900000011', 'Vinacon2026', 'MOBILE');
  const otherLeader = await login('0900000013', 'Vinacon2026', 'MOBILE');
  const qcMobile = await login('0900000005', 'Vinacon2026', 'MOBILE');
  const area = await db.selectFrom('area').select('id')
    .where('project_id', '=', String(projectId)).where('code', '=', 'K1').executeTakeFirstOrThrow();

  const workType = await cmd<Created>(qc, 'WORK_TYPE_CREATE', {
    projectId,
    code: `TC51-${Date.now().toString().slice(-8)}`,
    name: 'Loại Công việc kiểm chứng thông báo FR-51',
  });
  expect(workType.response.status).toBe(200);
  const draft = await cmd<Created>(qc, 'CATALOG_DRAFT_CREATE', { workTypeId: workType.body.id });
  expect(draft.response.status).toBe(200);
  expect((await cmd(qc, 'CATALOG_DRAFT_SAVE', {
    versionId: draft.body.id,
    changeNote: 'Chuẩn bị Công việc để kiểm chứng FR-51',
    checklistItems: [
      { group: 'SITE', content: 'Mặt bằng đã bàn giao', isMandatory: true },
      { group: 'MATERIAL', content: 'Vật liệu đúng quy cách', isMandatory: true },
      { group: 'LABOR', content: 'Tổ đã bố trí nhân lực', isMandatory: true },
      { group: 'DOCUMENT', content: 'Có bản vẽ thi công tại chỗ', isMandatory: true },
    ],
    inspectionPoints: [
      { name: 'Kiểm tra trước thi công', timing: 'BEFORE', criteria: [{ content: 'Cốt thép đúng bản vẽ', methodTolerance: 'Đối chiếu bản vẽ hiệu lực' }] },
        { name: 'Kiểm tra sau thi công', timing: 'AFTER', criteria: [{ content: 'Kích thước đúng thiết kế', methodTolerance: 'Đo tại hiện trường' }] },
    ],
  })).response.status).toBe(200);
  expect((await cmd(qc, 'CATALOG_SUBMIT', { versionId: draft.body.id })).response.status).toBe(200);
  expect((await cmd(manager, 'CATALOG_ISSUE', { versionId: draft.body.id })).response.status).toBe(200);

  const task = await cmd<Created>(coordinator, 'TASK_CREATE', {
    projectId,
    areaId: Number(area.id),
    workTypeId: workType.body.id,
    name: 'Công việc kiểm chứng FR-51 không đổi trạng thái',
    plannedStartDate: '2026-11-02',
    dueDate: '2026-11-06',
    predecessorIds: [],
  });
  expect(task.response.status).toBe(200);
  return { taskId: task.body.id, leader, otherLeader, qcMobile, coordinator };
}

async function snapshotTask(taskId: number): Promise<{ status: string; history: Array<{ id: string; action: string }> }> {
  const task = await db.selectFrom('task').select('status').where('id', '=', String(taskId)).executeTakeFirstOrThrow();
  const history = await db.selectFrom('task_status_history').select(['id', 'action'])
    .where('task_id', '=', String(taskId)).orderBy('id').execute();
  return { status: task.status, history };
}
