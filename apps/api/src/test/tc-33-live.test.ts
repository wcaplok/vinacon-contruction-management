import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../app';
import { db } from '../db/kysely';
import { withAction } from '../db/withAction';
import { ApiError } from '../db/errors';
import { hasChangeSubscribers, publishQueryChanges, subscribeQueryChanges, type QueryChanges } from '../services/query-changes';
import { cmd, login, q, useTestDatabase, type Session } from './helpers';

useTestDatabase();
const app = createApp();
let coordinator: Session;
let leader: Session;
let taskId: number;

describe('TC-33: thông báo thay đổi sau COMMIT qua kết nối giữ mở', () => {
  beforeAll(async () => {
    coordinator = await login('0900000003');
    leader = await login('0900000011', 'Vinacon2026', 'MOBILE');
    const area = await db.selectFrom('area').select('id').where('project_id', '=', '1').where('code', '=', 'K1').executeTakeFirstOrThrow();
    const workType = await db.selectFrom('work_type').select('id').where('project_id', '=', '1').where('code', '=', 'LCV-02').executeTakeFirstOrThrow();
    const created = await cmd<{ id: number }>(coordinator, 'TASK_CREATE', {
      projectId: 1, areaId: Number(area.id), workTypeId: Number(workType.id),
      name: 'TC-33: Kiểm chứng Web nhận trạng thái Tiếp nhận từ Mobile',
      plannedStartDate: '2026-11-11', dueDate: '2026-11-18', predecessorIds: [],
    });
    expect(created.response.status).toBe(200);
    taskId = created.body.id;
    const crew = await db.selectFrom('crew').select('id').where('code', '=', 'TCT-01').executeTakeFirstOrThrow();
    expect((await cmd(coordinator, 'TASK_ASSIGN', { taskIds: [taskId], crewId: Number(crew.id) })).response.status).toBe(200);
  });

  it('xác thực kết nối; Mobile Tiếp nhận xong mới báo Web, GET JSON cũ vẫn dùng được', async () => {
    const rejected = await app.request('/api/v1/notifications', { headers: { Accept: 'text/event-stream' } });
    expect(rejected.status).toBe(401);
    const abort = new AbortController();
    const response = await app.request('/api/v1/notifications', {
      headers: { Authorization: `Bearer ${coordinator.token}`, 'X-Channel': 'WEB', Accept: 'text/event-stream' }, signal: abort.signal,
    });
    expect(response.headers.get('content-type')).toBe('text/event-stream');
    const reader = response.body!.getReader();
    try {
      expect(new TextDecoder().decode((await reader.read()).value)).toContain('TASK_TRACKING');
      expect((await cmd(leader, 'TASK_ACCEPT', { taskId })).response.status).toBe(200);
      const message = new TextDecoder().decode((await reader.read()).value);
      expect(message).toContain('TASK_TRACKING');
      expect(message).toContain('"projectIds":[1]');
      const detail = await q<{ status: string }>(coordinator, 'TASK', { taskId });
      expect(detail.body.status).toBe('ACCEPTED');
      expect((await q(coordinator, 'NOTIFICATIONS')).response.status).toBe(200);
    } finally { abort.abort(); await reader.cancel(); }
    expect(hasChangeSubscribers()).toBe(false);
  });

  it('không phát khi rollback; không báo dữ liệu dự án khác và không biến lỗi kết nối thành lỗi ghi', async () => {
    const received: QueryChanges[] = [];
    const stop = subscribeQueryChanges(new Set([1]), change => received.push(change), coordinator.accountId);
    const other: QueryChanges[] = [];
    const stopOther = subscribeQueryChanges(new Set([99]), change => other.push(change), leader.accountId);
    try {
      await expect(withAction({ accountId: coordinator.accountId, actingRole: 'COORDINATOR' }, 'TASK_CHANGE_PLAN', async trx => {
        await trx.updateTable('task').set({ description: 'TC-33 thay đổi phải rollback' }).where('id', '=', String(taskId)).execute();
        throw new ApiError('RULE', 'TC33_ROLLBACK');
      }, { reason: 'TC-33 kiểm chứng rollback không phát dữ liệu' })).rejects.toThrow('TC33_ROLLBACK');
      expect(received).toHaveLength(0);
      await withAction({ accountId: coordinator.accountId, actingRole: 'COORDINATOR' }, 'TASK_CHANGE_PLAN', async trx => {
        await trx.updateTable('task').set({ description: 'TC-33 thay đổi đã lưu thành công' }).where('id', '=', String(taskId)).execute();
      }, { reason: 'TC-33 kiểm chứng thông báo sau COMMIT' });
      expect(received).toEqual([expect.objectContaining({ projectIds: [1], queries: expect.arrayContaining(['TASK_TRACKING']) })]);
      expect(other).toHaveLength(0);
      const broken = subscribeQueryChanges(new Set([1]), () => { throw new Error('Kết nối đã đóng'); }, leader.accountId);
      try { expect(() => publishQueryChanges({ queries: ['TASK'], projectIds: [1] })).not.toThrow(); }
      finally { broken(); }
    } finally { stop(); stopOther(); }
  });

  it('thiết bị kết nối giữa lúc giao dịch đang chạy vẫn nhận được COMMIT đầu tiên', async () => {
    expect(hasChangeSubscribers()).toBe(false);
    const received: QueryChanges[] = [];
    let stop = () => undefined as void;
    try {
      await withAction({ accountId: coordinator.accountId, actingRole: 'COORDINATOR' }, 'TASK_CHANGE_PLAN', async trx => {
        await trx.updateTable('task').set({ description: 'TC-33 kết nối mới giữa giao dịch' }).where('id', '=', String(taskId)).execute();
        stop = subscribeQueryChanges(new Set([1]), change => received.push(change), coordinator.accountId);
      }, { reason: 'TC-33 kiểm chứng không bỏ lỡ giao dịch đầu tiên' });
      expect(received).toEqual([expect.objectContaining({ projectIds: [1], queries: expect.arrayContaining(['TASK_TRACKING']) })]);
    } finally { stop(); }
  });
});
