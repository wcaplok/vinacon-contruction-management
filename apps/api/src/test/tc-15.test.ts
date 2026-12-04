import { describe, expect, it } from 'vitest';
import { db } from '../db/kysely';
import { cmd, expectError, login, q, useTestDatabase } from './helpers';

useTestDatabase();

interface ProjectInfo {
  project: { id: number; status: string };
  thresholds: {
    acceptanceWaitHours: number;
    dueSoonDays: number;
    issueResolveHours: number;
    reviewWaitHours: number;
    inspectionWaitHours: number;
    consecutiveFailLimit: number;
    staleProgressDays: number;
    updatedAt: string;
  };
}

describe('TC-15: Cấu hình ngưỡng (FR-15)', () => {
  it('tạo mặc định, chỉ Quản lý dự án Web được cập nhật, ghi nhật ký và chặn sửa dự án đã kết thúc', async () => {
    const suffix = String(Date.now());
    const admin = await login('0900000001');
    const manager = await login('0900000002');
    const managerMobile = await login('0900000002', 'Vinacon2026', 'MOBILE');
    const qc = await login('0900000005');

    const created = await cmd<{ ok: true; id: number }>(admin, 'PROJECT_CREATE', {
      code: `TC15-${suffix}`,
      name: 'Dự án kiểm chứng FR-15',
      managerAccountId: manager.accountId,
    });
    expect(created.response.status).toBe(200);
    const projectId = created.body.id;

    const initial = await q<ProjectInfo>(manager, 'PROJECT', { projectId });
    expect(initial.body.thresholds).toMatchObject({
      acceptanceWaitHours: 24,
      dueSoonDays: 2,
      issueResolveHours: 48,
      reviewWaitHours: 24,
      inspectionWaitHours: 24,
      consecutiveFailLimit: 3,
      staleProgressDays: 2,
    });

    const values = {
      acceptanceWaitHours: 12,
      dueSoonDays: 4,
      issueResolveHours: 72,
      reviewWaitHours: 18,
      inspectionWaitHours: 36,
      consecutiveFailLimit: 2,
      staleProgressDays: 3,
    };
    await expectError(cmd(qc, 'THRESHOLD_UPDATE', { projectId, ...values }), 'FORBIDDEN');
    await expectError(cmd(managerMobile, 'THRESHOLD_UPDATE', { projectId, ...values }), 'FORBIDDEN');
    await expectError(cmd(manager, 'THRESHOLD_UPDATE', { projectId, ...values, dueSoonDays: 0 }), 'VALIDATION');

    const updated = await cmd(manager, 'THRESHOLD_UPDATE', { projectId, ...values });
    expect(updated.response.status).toBe(200);

    const current = await q<ProjectInfo>(manager, 'PROJECT', { projectId });
    expect(current.body.thresholds).toMatchObject(values);
    expect(Date.parse(current.body.thresholds.updatedAt)).toBeGreaterThan(Date.parse(initial.body.thresholds.updatedAt));

    const audit = await db
      .selectFrom('audit_log')
      .select(['action', 'actor_id', 'object_type', 'object_id'])
      .where('project_id', '=', String(projectId))
      .where('object_type', '=', 'project_threshold')
      .where('object_id', '=', String(projectId))
      .where('action', '=', 'THRESHOLD_UPDATE')
      .execute();
    expect(audit).toHaveLength(1);
    expect(Number(audit[0]?.actor_id)).toBe(manager.accountId);

    await cmd(manager, 'MEMBER_ADD', { projectId, accountId: qc.accountId, role: 'QC' });
    await cmd(manager, 'PROJECT_ACTIVATE', { projectId });
    await cmd(manager, 'PROJECT_CLOSE', { projectId, reason: 'Đóng dự án để kiểm chứng TC-15' });
    await expectError(cmd(manager, 'THRESHOLD_UPDATE', { projectId, ...values }), 'RULE', 'FR-09');
  });
});
