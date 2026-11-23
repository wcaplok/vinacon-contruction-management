import type { Role } from '@vinacon/shared';
import { describe, expect, it } from 'vitest';
import { resolveNotificationTarget } from '../queries/NOTIFICATIONS';

describe('FR-24: đích thông báo kết quả ngoại lệ', () => {
  it('mở màn rà điều kiện của đúng Công việc cho Tổ trưởng trên Mobile', () => {
    expect(resolveNotificationTarget({
      channel: 'MOBILE',
      projectId: 12,
      eventCode: 'EXCEPTION_DECIDED',
      objectType: 'task',
      objectId: 81,
      roles: new Set<Role>(['CREW_LEADER']),
      isAdmin: false,
      taskId: 81,
      taskProjectId: 12,
    })).toEqual({ screen: 'MH-M03', params: { taskId: 81 } });
  });
});
