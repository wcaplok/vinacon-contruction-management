import type { ErrorBody, TaskDetailDto } from '@vinacon/shared';
import { beforeAll, describe, expect, it } from 'vitest';
import { db } from '../db/kysely';
import { withAction } from '../db/withAction';
import { cmd, expectError, login, q, useTestDatabase, type Session } from './helpers';

useTestDatabase();

interface Created {
  ok: true;
  id: number;
}

interface Setup {
  projectId: number;
  areaId: number;
  crewId: number;
  manager: Session;
  coordinator: Session;
  qc: Session;
  leader: Session;
  workTypeId: number;
}

let setup: Setup;

describe('TC-26: Cập nhật tiến độ (FR-26)', () => {
  beforeAll(async () => {
    setup = await prepare(String(Date.now()));
  });

  it('ghi bước tiến độ, cộng dồn khối lượng và lưu nhật ký theo ngày Việt Nam', async () => {
    const taskId = await createRunningTask('TC-26.1');
    const first = await cmd(setup.leader, 'PROGRESS_UPDATE', {
      taskId,
      step: 'P50',
      quantityToday: 2.5,
      logContent: 'Đã lắp dựng cốt thép khu vực phía Đông',
      workerCount: 5,
      clientUuid: '26000000-0000-4000-8000-000000000001',
      deviceTime: '2026-11-02T16:30:00+07:00',
    });
    expect(first.response.status).toBe(200);
    expect(first.body).toMatchObject({ ok: true, applied: 'APPLIED' });

    const second = await cmd(setup.leader, 'PROGRESS_UPDATE', {
      taskId,
      step: 'P75',
      quantityToday: 3,
      clientUuid: '26000000-0000-4000-8000-000000000002',
      deviceTime: '2026-11-03T09:15:00+07:00',
    });
    expect(second.response.status).toBe(200);
    const [task, updates, logs] = await Promise.all([
      db.selectFrom('task').select(['status', 'progress_step as step', 'cumulative_quantity as quantity'])
        .where('id', '=', String(taskId)).executeTakeFirstOrThrow(),
      db.selectFrom('progress_update').select(['step', 'quantity_today as quantity', 'is_applied as applied'])
        .where('task_id', '=', String(taskId)).orderBy('id').execute(),
      db.selectFrom('daily_log').select(['log_date as logDate', 'content', 'worker_count as workerCount', 'progress_update_id as progressUpdateId'])
        .where('task_id', '=', String(taskId)).execute(),
    ]);
    expect(task).toMatchObject({ status: 'IN_PROGRESS', step: 'P75', quantity: '5.500' });
    expect(updates).toHaveLength(2);
    const detail = await q<TaskDetailDto>(setup.coordinator, 'TASK', { taskId });
    expect(detail.body.progressUpdates.map((update) => update.cumulativeQuantity)).toEqual([5.5, 2.5]);
    expect(logs).toEqual([expect.objectContaining({
      logDate: new Date('2026-11-01T17:00:00.000Z'),
      content: 'Đã lắp dựng cốt thép khu vực phía Đông',
      workerCount: 5,
      progressUpdateId: expect.any(String),
    })]);
  });

  it('giữ nguyên trạng thái khi chọn bước tiến độ Hoàn tất và chống ghi trùng theo clientUuid', async () => {
    const taskId = await createRunningTask('TC-26.2');
    const input = {
      taskId,
      step: 'NEAR_DONE',
      clientUuid: '26000000-0000-4000-8000-000000000003',
      deviceTime: '2026-11-04T10:00:00+07:00',
    };
    const first = await cmd(setup.leader, 'PROGRESS_UPDATE', input);
    expect(first.response.status).toBe(200);
    const duplicate = await cmd(setup.leader, 'PROGRESS_UPDATE', input);
    expect(duplicate.response.status).toBe(200);
    expect(duplicate.body).toMatchObject({ ok: true, duplicate: true });
    const [task, updates] = await Promise.all([
      db.selectFrom('task').select(['status', 'progress_step as step']).where('id', '=', String(taskId)).executeTakeFirstOrThrow(),
      db.selectFrom('progress_update').select('id').where('task_id', '=', String(taskId)).execute(),
    ]);
    expect(task).toEqual({ status: 'IN_PROGRESS', step: 'NEAR_DONE' });
    expect(updates).toHaveLength(1);
  });

  it('cho phép cập nhật tiến độ khi Công việc đang Yêu cầu làm lại', async () => {
    const taskId = await createRunningTask('TC-26.3');
    await withAction({ accountId: setup.leader.accountId, actingRole: 'CREW_LEADER' }, 'REPORT_DONE', async (trx) => {
      await trx.updateTable('task').set({ status: 'CONSTRUCTION_DONE' }).where('id', '=', String(taskId)).execute();
    });
    await withAction({ accountId: setup.qc.accountId, actingRole: 'QC' }, 'INSPECT_FAIL', async (trx) => {
      await trx.updateTable('task').set({ status: 'REWORK_REQUIRED' }).where('id', '=', String(taskId)).execute();
    });
    const result = await cmd(setup.leader, 'PROGRESS_UPDATE', {
      taskId,
      step: 'P25',
      clientUuid: '26000000-0000-4000-8000-000000000004',
      deviceTime: '2026-11-05T10:00:00+07:00',
    });
    expect(result.response.status).toBe(200);
    expect(result.body).toMatchObject({ ok: true, applied: 'APPLIED' });
    const task = await db.selectFrom('task').select('status').where('id', '=', String(taskId)).executeTakeFirstOrThrow();
    expect(task.status).toBe('REWORK_REQUIRED');
  });

  it('lưu nhưng không áp dụng nếu trạng thái đã đổi trước khi đồng bộ và gửi thông báo', async () => {
    const taskId = await createRunningTask('TC-26.4');
    await withAction({ accountId: setup.manager.accountId, actingRole: 'PROJECT_MANAGER' }, 'SUSPEND', async (trx) => {
      await trx.updateTable('task').set({ status: 'SUSPENDED' }).where('id', '=', String(taskId)).execute();
    }, { reason: 'Tạm dừng để kiểm tra dữ liệu ngoại tuyến TC-26.4' });

    const result = await cmd(setup.leader, 'PROGRESS_UPDATE', {
      taskId,
      step: 'P50',
      quantityToday: 1,
      logContent: 'Đã buộc thép chờ đồng bộ',
      workerCount: 3,
      clientUuid: '26000000-0000-4000-8000-000000000005',
      deviceTime: '2026-11-06T15:00:00+07:00',
    });
    expect(result.response.status).toBe(200);
    expect(result.body).toMatchObject({ ok: true, applied: 'NOT_APPLIED' });
    const [update, task, notices] = await Promise.all([
      db.selectFrom('progress_update').select(['is_applied as applied', 'quantity_today as quantity'])
        .where('client_uuid', '=', '26000000-0000-4000-8000-000000000005').executeTakeFirstOrThrow(),
      db.selectFrom('task').select(['status', 'cumulative_quantity as quantity']).where('id', '=', String(taskId)).executeTakeFirstOrThrow(),
      db.selectFrom('notification').select(['recipient_id as recipientId', 'content'])
        .where('event_code', '=', 'SYNC_NOT_APPLIED').where('object_id', '=', String(taskId)).execute(),
    ]);
    expect(update).toEqual({ applied: false, quantity: '1.000' });
    expect(task).toEqual({ status: 'SUSPENDED', quantity: '0.000' });
    expect(notices.map((notice) => String(notice.recipientId))).toContain(String(setup.leader.accountId));
    expect(notices.some((notice) => notice.content.includes('không áp dụng được'))).toBe(true);
    const logs = await db.selectFrom('daily_log').select('id').where('task_id', '=', String(taskId)).execute();
    expect(logs).toHaveLength(1);
  });

  it('nhận đồng bộ của Tổ trưởng đã được xác thực tại lúc ghi, nhưng giữ không áp dụng sau khi thu hồi', async () => {
    const taskId = await createRunningTask('TC-26.5');
    const deviceTime = new Date().toISOString();
    const revoked = await cmd(setup.coordinator, 'TASK_REVOKE', {
      taskId,
      reason: 'Điều chỉnh tiến độ giao việc để kiểm chứng đồng bộ ngoại tuyến TC-26.5',
    });
    expect(revoked.response.status).toBe(200);

    const result = await cmd(setup.leader, 'PROGRESS_UPDATE', {
      taskId,
      step: 'P75',
      logContent: 'Đã lắp dựng thép trước khi bị thu hồi',
      clientUuid: '26000000-0000-4000-8000-000000000008',
      deviceTime,
    });
    expect(result.response.status).toBe(200);
    expect(result.body).toMatchObject({
      ok: true,
      applied: 'NOT_APPLIED',
      notAppliedReason: 'Công việc đã được thu hồi khỏi Tổ',
    });
    const [task, update, log] = await Promise.all([
      db.selectFrom('task').select(['status', 'progress_step as step', 'cumulative_quantity as quantity'])
        .where('id', '=', String(taskId)).executeTakeFirstOrThrow(),
      db.selectFrom('progress_update').select('is_applied as applied')
        .where('client_uuid', '=', '26000000-0000-4000-8000-000000000008').executeTakeFirstOrThrow(),
      db.selectFrom('daily_log').select('content').where('task_id', '=', String(taskId)).executeTakeFirstOrThrow(),
    ]);
    expect(task).toEqual({ status: 'UNASSIGNED', step: null, quantity: '0.000' });
    expect(update.applied).toBe(false);
    expect(log.content).toBe('Đã lắp dựng thép trước khi bị thu hồi');
  });

  it('TASK trả lịch sử tiến độ và nhật ký để hiển thị trên Web', async () => {
    const taskId = await createRunningTask('TC-26.6');
    await cmd(setup.leader, 'PROGRESS_UPDATE', {
      taskId,
      step: 'P25',
      logContent: 'Đã định vị thép móng',
      clientUuid: '26000000-0000-4000-8000-000000000006',
      deviceTime: '2026-11-07T08:00:00+07:00',
    });
    const result = await q<TaskDetailDto & { progressUpdates?: unknown[]; dailyLogs?: unknown[] }>(setup.coordinator, 'TASK', { taskId });
    expect(result.response.status).toBe(200);
    expect(result.body.progressUpdates).toHaveLength(1);
    expect(result.body.dailyLogs).toHaveLength(1);
  });

  it('từ chối số công nhân nếu không có nội dung nhật ký', async () => {
    const taskId = await createRunningTask('TC-26.7');
    const result = await cmd<ErrorBody>(setup.leader, 'PROGRESS_UPDATE', {
      taskId,
      step: 'P25',
      workerCount: 2,
      clientUuid: '26000000-0000-4000-8000-000000000007',
      deviceTime: '2026-11-08T08:00:00+07:00',
    });
    expect(result.response.status).toBe(400);
    expect(result.body.error.code).toBe('VALIDATION');
  });

  it('từ chối khối lượng hôm nay có hơn hai chữ số thập phân', async () => {
    const taskId = await createRunningTask('TC-26.8');
    const result = await cmd<ErrorBody>(setup.leader, 'PROGRESS_UPDATE', {
      taskId,
      step: 'P25',
      quantityToday: 1.234,
      clientUuid: '26000000-0000-4000-8000-000000000009',
      deviceTime: '2026-11-09T08:00:00+07:00',
    });
    expect(result.response.status).toBe(400);
    expect(result.body.error.code).toBe('VALIDATION');
  });

  it('không nhận khối lượng nếu Công việc chưa có khối lượng dự kiến', async () => {
    const taskId = await createRunningTask('TC-26.9', null);
    await expectError(cmd(setup.leader, 'PROGRESS_UPDATE', {
      taskId,
      step: 'P25',
      quantityToday: 0.5,
      clientUuid: '26000000-0000-4000-8000-000000000010',
      deviceTime: '2026-11-10T08:00:00+07:00',
    }), 'VALIDATION');
  });
});

async function prepare(suffix: string): Promise<Setup> {
  const projectId = 1;
  const manager = await login('0900000002');
  const coordinator = await login('0900000003');
  const qc = await login('0900000005');
  const leader = await login('0900000011', 'Vinacon2026', 'MOBILE');
  const area = await db.selectFrom('area').select('id').where('project_id', '=', String(projectId)).where('code', '=', 'K1').executeTakeFirstOrThrow();
  const workType = await cmd<Created>(qc, 'WORK_TYPE_CREATE', { projectId, code: `TC26-${suffix}`, name: 'Loại công việc kiểm chứng cập nhật tiến độ' });
  expect(workType.response.status).toBe(200);
  const draft = await cmd<Created>(qc, 'CATALOG_DRAFT_CREATE', { workTypeId: workType.body.id });
  expect(draft.response.status).toBe(200);
  expect((await cmd(qc, 'CATALOG_DRAFT_SAVE', {
    versionId: draft.body.id,
    changeNote: 'Chuẩn bị dữ liệu có mục đích cho TC-26',
    checklistItems: [
      { group: 'SITE', content: 'Mặt bằng đã bàn giao', isMandatory: true },
      { group: 'MATERIAL', content: 'Vật liệu đúng quy cách', isMandatory: true },
      { group: 'LABOR', content: 'Tổ đã bố trí nhân lực', isMandatory: true },
      { group: 'DOCUMENT', content: 'Có bản vẽ thi công tại chỗ', isMandatory: true },
    ],
    inspectionPoints: [{ name: 'Kiểm tra sau thi công', timing: 'AFTER', criteria: [{ content: 'Đúng kích thước', methodTolerance: '±5 mm' }] }],
  })).response.status).toBe(200);
  expect((await cmd(qc, 'CATALOG_SUBMIT', { versionId: draft.body.id })).response.status).toBe(200);
  expect((await cmd(manager, 'CATALOG_ISSUE', { versionId: draft.body.id })).response.status).toBe(200);
  const crew = await db.selectFrom('project_crew as projectCrew')
    .innerJoin('crew', 'crew.id', 'projectCrew.crew_id')
    .innerJoin('crew_member as crewMember', (join) => join.onRef('crewMember.crew_id', '=', 'crew.id')
      .on('crewMember.role', '=', 'LEADER').on('crewMember.valid_to', 'is', null))
    .select('crew.id as id')
    .where('projectCrew.project_id', '=', String(projectId)).where('projectCrew.left_on', 'is', null)
    .where('crew.status', '=', 'ACTIVE').where('crewMember.account_id', '=', String(leader.accountId))
    .executeTakeFirstOrThrow();
  return { projectId, areaId: Number(area.id), crewId: Number(crew.id), manager, coordinator, qc, leader, workTypeId: workType.body.id };
}

async function createRunningTask(name: string, plannedQuantity: number | null = 4.2): Promise<number> {
  const created = await cmd<Created>(setup.coordinator, 'TASK_CREATE', {
    projectId: setup.projectId,
    areaId: setup.areaId,
    workTypeId: setup.workTypeId,
    name,
    plannedStartDate: '2026-11-02',
    dueDate: '2026-11-06',
    ...(plannedQuantity === null ? {} : { plannedQuantity, unit: 'tấn' }),
    predecessorIds: [],
  });
  expect(created.response.status).toBe(200);
  const taskId = created.body.id;
  expect((await cmd(setup.coordinator, 'TASK_ASSIGN', { taskIds: [taskId], crewId: setup.crewId })).response.status).toBe(200);
  expect((await cmd(setup.leader, 'TASK_ACCEPT', { taskId })).response.status).toBe(200);
  const detail = await q<TaskDetailDto>(setup.leader, 'TASK', { taskId });
  expect(detail.response.status).toBe(200);
  expect((await cmd(setup.leader, 'CHECKLIST_SAVE', {
    taskId,
    items: detail.body.checklist.filter((item) => item.isMandatory).map((item) => ({ checklistItemId: item.itemId, result: 'PASS' })),
  })).response.status).toBe(200);
  expect((await cmd(setup.leader, 'TASK_START', { taskId })).response.status).toBe(200);
  return taskId;
}
