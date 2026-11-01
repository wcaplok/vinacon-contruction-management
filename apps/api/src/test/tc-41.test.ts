import type { TaskDetailDto } from '@vinacon/shared';
import { randomUUID } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../app';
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
  crewProjectId: number;
  manager: Session;
  coordinator: Session;
  qcMobile: Session;
  leader: Session;
  workTypeId: number;
  versionId: number;
  beforePointIds: number[];
  afterPointId: number;
}

interface CrewReportSubmission {
  id: number;
  submissionNo: number;
  summary: string;
  hasBacklog: boolean;
  backlogNote: string | null;
  submittedByName: string;
  submittedAt: string;
  isProxy: boolean;
  proxyReason: string | null;
  revisionReason: string | null;
  reviewedByName: string | null;
  reviewedAt: string | null;
}

interface CrewReportPrefill {
  summary: string;
  previousSubmissions: CrewReportSubmission[];
  lastRevisionReason: string | null;
}

interface CrewReportResult {
  ok: true;
  id: number;
  submissionNo: number;
  status: string;
}

const app = createApp();
let setup: Setup;

describe('TC-41: Gửi báo cáo cấp tổ (FR-41)', () => {
  beforeAll(async () => {
    setup = await prepare(Date.now().toString().slice(-7));
  });

  it('điền tóm tắt, giữ lịch sử gửi lại, chặn sai trạng thái và chỉ cho phép Điều phối viên gửi thay sau khi mở lại', async () => {
    const taskId = await createStartedTask('TC-41 Báo cáo cấp tổ');

    await expectError(cmd(setup.leader, 'CREW_REPORT_SUBMIT', {
      taskId,
      summary: 'Báo cáo trước khi Đạt',
      hasBacklog: false,
    }), 'RULE', 'RL-09');

    const afterRequest = await db.selectFrom('inspection_request').select('id')
      .where('task_id', '=', String(taskId))
      .where('inspection_point_id', '=', String(setup.afterPointId))
      .where('status', '=', 'WAITING')
      .orderBy('id', 'desc')
      .executeTakeFirstOrThrow();
    await recordPass(taskId, setup.afterPointId, Number(afterRequest.id));

    const expectedSummary = await expectedPrefill(taskId);
    const prefill = await q<CrewReportPrefill>(setup.leader, 'CREW_REPORT_PREFILL', { taskId });
    expect(prefill.response.status).toBe(200);
    expect(prefill.body.summary).toBe(expectedSummary);
    expect(prefill.body.previousSubmissions).toEqual([]);
    expect(prefill.body.lastRevisionReason).toBeNull();

    const leaderTask = await q<TaskDetailDto>(setup.leader, 'TASK', { taskId });
    expect(leaderTask.body.allowedActions.some((action) => action.action === 'SUBMIT_REPORT')).toBe(true);
    const coordinatorTask = await q<TaskDetailDto>(setup.coordinator, 'TASK', { taskId });
    expect(coordinatorTask.body.allowedActions.some((action) => action.action === 'SUBMIT_REPORT_PROXY')).toBe(false);
    await expectError(cmd(setup.coordinator, 'CREW_REPORT_SUBMIT', {
      taskId,
      summary: expectedSummary,
      hasBacklog: false,
      proxyReason: 'Gửi thay khi Tổ vẫn còn',
    }), 'RULE');

    await expectError(cmd(setup.leader, 'CREW_REPORT_SUBMIT', {
      taskId,
      summary: '   ',
      hasBacklog: false,
    }), 'VALIDATION');
    await expectError(cmd(setup.leader, 'CREW_REPORT_SUBMIT', {
      taskId,
      summary: expectedSummary,
      hasBacklog: true,
      backlogNote: '  ',
    }), 'VALIDATION');

    const first = await cmd<CrewReportResult>(setup.leader, 'CREW_REPORT_SUBMIT', {
      taskId,
      summary: expectedSummary,
      hasBacklog: false,
    });
    expect(first.response.status).toBe(200);
    expect(first.body.submissionNo).toBe(1);
    expect(first.body.status).toBe('CREW_REPORTED');
    expect(await db.selectFrom('task').select('status').where('id', '=', String(taskId)).executeTakeFirstOrThrow())
      .toMatchObject({ status: 'CREW_REPORTED' });
    expect(await db.selectFrom('crew_report').select(['submission_no', 'is_proxy'])
      .where('task_id', '=', String(taskId)).execute()).toEqual([{ submission_no: 1, is_proxy: false }]);
    const firstHistory = await db.selectFrom('task_status_history').select(['action', 'from_status', 'to_status'])
      .where('task_id', '=', String(taskId)).where('action', '=', 'SUBMIT_REPORT').executeTakeFirstOrThrow();
    expect(firstHistory).toMatchObject({ action: 'SUBMIT_REPORT', from_status: 'PASSED', to_status: 'CREW_REPORTED' });
    const firstNotice = await db.selectFrom('notification').select(['event_code', 'needs_push'])
      .where('event_code', '=', 'CREW_REPORT_SUBMITTED').where('object_id', '=', String(taskId)).execute();
    expect(firstNotice.length).toBeGreaterThan(0);
    expect(firstNotice.every((notice) => notice.needs_push)).toBe(true);

    const revisionReason = 'Thiếu ghi chú vệ sinh chân cột';
    await withAction({ accountId: setup.coordinator.accountId, actingRole: 'COORDINATOR' }, 'REQUEST_REVISION', async (trx) => {
      await trx.updateTable('crew_report').set({
        revision_reason: revisionReason,
        reviewed_by: String(setup.coordinator.accountId),
        reviewed_at: new Date(),
      }).where('task_id', '=', String(taskId)).where('submission_no', '=', 1).execute();
      await trx.updateTable('task').set({ status: 'PASSED' }).where('id', '=', String(taskId)).execute();
    }, { reason: revisionReason });

    const revisionPrefill = await q<CrewReportPrefill>(setup.leader, 'CREW_REPORT_PREFILL', { taskId });
    expect(revisionPrefill.body.lastRevisionReason).toBe(revisionReason);
    expect(revisionPrefill.body.previousSubmissions).toHaveLength(1);
    expect(revisionPrefill.body.previousSubmissions[0]).toMatchObject({ submissionNo: 1, revisionReason });

    const second = await cmd<CrewReportResult>(setup.leader, 'CREW_REPORT_SUBMIT', {
      taskId,
      summary: `${expectedSummary}; bổ sung nội dung đã xem lại`,
      hasBacklog: false,
    });
    expect(second.response.status).toBe(200);
    expect(second.body.submissionNo).toBe(2);
    const revisions = await db.selectFrom('crew_report').select(['submission_no', 'revision_reason'])
      .where('task_id', '=', String(taskId)).orderBy('submission_no').execute();
    expect(revisions).toEqual([
      { submission_no: 1, revision_reason: revisionReason },
      { submission_no: 2, revision_reason: null },
    ]);

    await withAction({ accountId: setup.coordinator.accountId, actingRole: 'COORDINATOR' }, 'CONFIRM_COMPLETE', async (trx) => {
      await trx.updateTable('task').set({ status: 'COMPLETED' }).where('id', '=', String(taskId)).execute();
    });
    const removed = await cmd(setup.manager, 'PROJECT_CREW_REMOVE', {
      projectCrewId: setup.crewProjectId,
      reason: 'Rút Tổ sau khi Công việc đã Hoàn tất để kiểm chứng FR-41',
    });
    expect(removed.response.status).toBe(200);
    await withAction({ accountId: setup.manager.accountId, actingRole: 'PROJECT_MANAGER' }, 'REOPEN', async (trx) => {
      await trx.updateTable('task').set({ status: 'CONSTRUCTION_DONE' }).where('id', '=', String(taskId)).execute();
    }, { reason: 'REOPEN: Kiểm chứng gửi báo cáo thay FR-41' });

    await withAction({ accountId: setup.manager.accountId, actingRole: 'PROJECT_MANAGER' }, 'INSPECTION_REQUEST', async (trx) => {
      await trx.insertInto('inspection_request').values({
        task_id: String(taskId),
        inspection_point_id: String(setup.afterPointId),
        version_id: String(setup.versionId),
        request_type: 'REINSPECT',
        created_by: String(setup.manager.accountId),
      }).execute();
    });
    const reinspection = await db.selectFrom('inspection_request').select('id')
      .where('task_id', '=', String(taskId)).where('request_type', '=', 'REINSPECT')
      .orderBy('id', 'desc').executeTakeFirstOrThrow();
    await recordPass(taskId, setup.afterPointId, Number(reinspection.id));

    const proxyTask = await q<TaskDetailDto>(setup.coordinator, 'TASK', { taskId });
    expect(proxyTask.body.allowedActions.some((action) => action.action === 'SUBMIT_REPORT_PROXY')).toBe(true);
    expect(proxyTask.body.allowedActions.some((action) => action.action === 'SUBMIT_REPORT')).toBe(false);
    await expectError(cmd(setup.coordinator, 'CREW_REPORT_SUBMIT', {
      taskId,
      summary: expectedSummary,
      hasBacklog: false,
      proxyReason: ' ',
    }), 'VALIDATION');

    const proxy = await cmd<CrewReportResult>(setup.coordinator, 'CREW_REPORT_SUBMIT', {
      taskId,
      summary: expectedSummary,
      hasBacklog: false,
      proxyReason: 'Tổ cốt thép 1 đã rút khỏi dự án',
    });
    expect(proxy.response.status).toBe(200);
    expect(proxy.body.submissionNo).toBe(3);
    expect(await db.selectFrom('crew_report').select(['is_proxy', 'proxy_reason'])
      .where('task_id', '=', String(taskId)).where('submission_no', '=', 3).executeTakeFirstOrThrow())
      .toEqual({ is_proxy: true, proxy_reason: 'Tổ cốt thép 1 đã rút khỏi dự án' });
  });
});

async function prepare(suffix: string): Promise<Setup> {
  const projectId = 1;
  const manager = await login('0900000002');
  const coordinator = await login('0900000003');
  const qc = await login('0900000005');
  const qcMobile = await login('0900000005', 'Vinacon2026', 'MOBILE');
  const leader = await login('0900000011', 'Vinacon2026', 'MOBILE');
  const area = await db.selectFrom('area').select('id')
    .where('project_id', '=', String(projectId)).where('code', '=', 'K1').executeTakeFirstOrThrow();

  const workType = await cmd<Created>(qc, 'WORK_TYPE_CREATE', {
    projectId,
    code: `TC41-${suffix}`,
    name: 'Loại công việc kiểm chứng FR-41',
  });
  expect(workType.response.status).toBe(200);
  const draft = await cmd<Created>(qc, 'CATALOG_DRAFT_CREATE', { workTypeId: workType.body.id });
  expect(draft.response.status).toBe(200);
  const saved = await cmd(qc, 'CATALOG_DRAFT_SAVE', {
    versionId: draft.body.id,
    changeNote: 'Chuẩn bị các mốc kiểm và điều kiện bắt đầu có mục đích cho TC-41',
    checklistItems: [
      { group: 'SITE', content: 'Mặt bằng đã bàn giao', isMandatory: true },
      { group: 'MATERIAL', content: 'Vật liệu đúng quy cách', isMandatory: true },
      { group: 'LABOR', content: 'Tổ đã bố trí nhân lực', isMandatory: true },
      { group: 'DOCUMENT', content: 'Có bản vẽ thi công tại chỗ', isMandatory: true },
    ],
    inspectionPoints: [
      { name: 'Kiểm tra trước thi công', timing: 'BEFORE', criteria: [
        { content: 'Mặt bằng đúng thiết kế', methodTolerance: 'Đối chiếu bản vẽ hiệu lực' },
      ] },
      { name: 'Kiểm tra sau thi công', timing: 'AFTER', criteria: [
        { content: 'Đúng kích thước', methodTolerance: 'Đo tại ba vị trí' },
      ] },
    ],
  });
  expect(saved.response.status).toBe(200);
  expect((await cmd(qc, 'CATALOG_SUBMIT', { versionId: draft.body.id })).response.status).toBe(200);
  expect((await cmd(manager, 'CATALOG_ISSUE', { versionId: draft.body.id })).response.status).toBe(200);

  const crew = await db.selectFrom('project_crew as projectCrew')
    .innerJoin('crew', 'crew.id', 'projectCrew.crew_id')
    .innerJoin('crew_member as member', (join) => join.onRef('member.crew_id', '=', 'crew.id')
      .on('member.role', '=', 'LEADER').on('member.valid_to', 'is', null))
    .select(['crew.id as crewId', 'projectCrew.id as crewProjectId'])
    .where('projectCrew.project_id', '=', String(projectId))
    .where('projectCrew.left_on', 'is', null)
    .where('crew.status', '=', 'ACTIVE')
    .where('member.account_id', '=', String(leader.accountId))
    .executeTakeFirstOrThrow();
  const points = await db.selectFrom('inspection_point').select(['id', 'timing'])
    .where('version_id', '=', String(draft.body.id)).orderBy('id').execute();
  const beforePointIds = points.filter((point) => point.timing === 'BEFORE').map((point) => Number(point.id));
  const afterPointId = points.find((point) => point.timing === 'AFTER')?.id;
  if (afterPointId === undefined) throw new Error('TC-41 cần mốc kiểm sau thi công.');
  return {
    projectId,
    areaId: Number(area.id),
    crewId: Number(crew.crewId),
    crewProjectId: Number(crew.crewProjectId),
    manager,
    coordinator,
    qcMobile,
    leader,
    workTypeId: workType.body.id,
    versionId: draft.body.id,
    beforePointIds,
    afterPointId: Number(afterPointId),
  };
}

async function createStartedTask(name: string): Promise<number> {
  const created = await cmd<Created>(setup.coordinator, 'TASK_CREATE', {
    projectId: setup.projectId,
    areaId: setup.areaId,
    workTypeId: setup.workTypeId,
    name,
    plannedStartDate: '2026-11-02',
    dueDate: '2026-11-06',
    plannedQuantity: 4.2,
    unit: 'tấn',
    predecessorIds: [],
  });
  expect(created.response.status).toBe(200);
  const taskId = created.body.id;
  expect((await cmd(setup.coordinator, 'TASK_ASSIGN', { taskIds: [taskId], crewId: setup.crewId })).response.status).toBe(200);
  expect((await cmd(setup.leader, 'TASK_ACCEPT', { taskId })).response.status).toBe(200);
  for (const pointId of setup.beforePointIds) {
    const requestId = await createRequest(taskId, pointId, 'BEFORE');
    await recordPass(taskId, pointId, requestId);
  }
  const task = await q<TaskDetailDto>(setup.leader, 'TASK', { taskId });
  expect((await cmd(setup.leader, 'CHECKLIST_SAVE', {
    taskId,
    items: task.body.checklist.filter((item) => item.isMandatory)
      .map((item) => ({ checklistItemId: item.itemId, result: 'PASS' })),
  })).response.status).toBe(200);
  expect((await cmd(setup.leader, 'TASK_START', { taskId })).response.status).toBe(200);
  const deviceTime = new Date().toISOString();
  expect((await cmd(setup.leader, 'PROGRESS_UPDATE', {
    taskId,
    step: 'P75',
    quantityToday: 4.2,
    clientUuid: randomUUID(),
    deviceTime,
  })).response.status).toBe(200);
  expect((await cmd(setup.leader, 'TASK_REPORT_DONE', {
    taskId,
    clientUuid: randomUUID(),
    deviceTime,
  })).response.status).toBe(200);
  return taskId;
}

async function createRequest(taskId: number, pointId: number, requestType: 'BEFORE' | 'AFTER' | 'REINSPECT'): Promise<number> {
  return withAction({ accountId: setup.leader.accountId, actingRole: 'CREW_LEADER' }, 'INSPECTION_REQUEST', async (trx) => {
    const request = await trx.insertInto('inspection_request').values({
      task_id: String(taskId),
      inspection_point_id: String(pointId),
      version_id: String(setup.versionId),
      request_type: requestType,
      created_by: String(setup.leader.accountId),
    }).returning('id').executeTakeFirstOrThrow();
    return Number(request.id);
  });
}

async function recordPass(taskId: number, pointId: number, requestId: number): Promise<void> {
  const criteria = await db.selectFrom('inspection_criterion').select('id')
    .where('point_id', '=', String(pointId)).orderBy('sort_order').execute();
  const deviceTime = new Date().toISOString();
  const result = await cmd(setup.qcMobile, 'INSPECTION_RECORD', {
    requestId,
    conclusion: 'PASS',
    criteria: criteria.map((criterion) => ({ criterionId: Number(criterion.id), result: 'PASS' })),
    photos: [],
    clientUuid: randomUUID(),
    deviceTime,
  });
  expect(result.response.status).toBe(200);
}

async function expectedPrefill(taskId: number): Promise<string> {
  const task = await db.selectFrom('task as task')
    .innerJoin('area', 'area.id', 'task.area_id')
    .innerJoin('work_type as workType', 'workType.id', 'task.work_type_id')
    .innerJoin('crew_assignment as assignment', (join) => join
      .onRef('assignment.task_id', '=', 'task.id').on('assignment.revoked_at', 'is', null))
    .innerJoin('crew', 'crew.id', 'assignment.crew_id')
    .select([
      'workType.name as workTypeName', 'area.name as areaName', 'crew.name as crewName',
      'task.planned_quantity as plannedQuantity', 'task.unit as unit', 'task.cumulative_quantity as cumulativeQuantity',
    ])
    .where('task.id', '=', String(taskId)).executeTakeFirstOrThrow();
  const history = await db.selectFrom('task_status_history')
    .select(['action', 'to_status as toStatus', 'device_time as deviceTime', 'changed_at as changedAt'])
    .where('task_id', '=', String(taskId)).orderBy('id').execute();
  const start = history.find((row) => row.action === 'START' && row.toStatus === 'IN_PROGRESS');
  const done = history.filter((row) => row.toStatus === 'CONSTRUCTION_DONE').at(-1);
  const passed = history.filter((row) => row.toStatus === 'PASSED').at(-1);
  if (!start || !done || !passed) throw new Error('TC-41 cần đủ mốc bắt đầu, Thi công xong và Đạt.');
  const qty = task.plannedQuantity === null
    ? ''
    : `; khối lượng ${formatQuantity(Number(task.cumulativeQuantity))}/${formatQuantity(Number(task.plannedQuantity))} ${task.unit}`;
  return `${task.workTypeName} ${task.areaName} – ${task.crewName}; bắt đầu ${formatDdMm(start.deviceTime ?? start.changedAt)}, Thi công xong ${formatDdMm(done.deviceTime ?? done.changedAt)}, Đạt ${formatDdMm(passed.deviceTime ?? passed.changedAt)}${qty}`;
}

function formatDdMm(value: Date | string): string {
  return new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: '2-digit',
    timeZone: 'Asia/Ho_Chi_Minh',
  }).format(new Date(value));
}

function formatQuantity(value: number): string {
  return new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 3 }).format(value);
}
