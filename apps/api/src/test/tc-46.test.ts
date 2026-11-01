import { type TaskDetailDto } from '@vinacon/shared';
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

interface UploadedPhoto {
  fileKey: string;
  sha256: string;
  sizeBytes: number;
  mimeType: 'image/png';
  clientUuid: string;
  takenAt: string;
}

interface QualityReport {
  summary: {
    firstPassTotal: number;
    firstPassPassed: number;
    firstPassRate: number | null;
    reworkCount: number;
    externalCauseCount: number;
  };
  byCrew: Array<{
    crewId: number;
    crewCode: string;
    firstPassTotal: number;
    firstPassPassed: number;
    firstPassRate: number | null;
    reworkCount: number;
    externalCauseCount: number;
    firstPassTaskIds: number[];
    firstPassPassedTaskIds: number[];
    reworkTaskIds: number[];
    externalCauseTaskIds: number[];
  }>;
  byWorkType: Array<{
    workTypeId: number;
    firstPassTotal: number;
    firstPassPassed: number;
    firstPassRate: number | null;
    reworkCount: number;
    externalCauseCount: number;
  }>;
  waitHours: { avg: number | null; max: number | null; inspectedRequestCount: number; taskIds: number[] };
  failures: Array<{
    inspectionId: number;
    taskId: number;
    taskCode: string;
    pointName: string;
    timing: 'BEFORE' | 'AFTER';
    attemptNo: number;
    crewCode: string;
    inspectorName: string;
    externalCause: boolean;
    criteria: Array<{ content: string; defectDescription: string }>;
    photos: Array<{ fileKey: string; url: string; criterionId: number | null; takenAt: string }>;
  }>;
  weekly: Array<{
    weekStart: string;
    weekEnd: string;
    firstPassTotal: number;
    firstPassPassed: number;
    reworkCount: number;
    externalCauseCount: number;
    waitHoursAvg: number | null;
    firstPassTaskIds: number[];
    reworkTaskIds: number[];
    externalCauseTaskIds: number[];
  }>;
}

interface Setup {
  projectId: number;
  areaAId: number;
  areaBId: number;
  outsideAreaId: number;
  crewAId: number;
  crewBId: number;
  workTypeId: number;
  versionId: number;
  beforePointId: number;
  afterPointId: number;
  manager: Session;
  coordinator: Session;
  qc: Session;
  qcMobile: Session;
  leaderA: Session;
  leaderB: Session;
  taskIds: { crewA: number[]; crewB: number[]; notApplied: number };
  externalTaskA: number;
  leaderTaskB: number;
  weekStart: string;
  weekEnd: string;
}

const app = createApp();
const pngBytes = Uint8Array.from(Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aN7sAAAAASUVORK5CYII=',
  'base64',
));

let setup: Setup;

describe('TC-46: Báo cáo chất lượng (FR-46)', () => {
  beforeAll(async () => {
    setup = await prepare();
  });

  it('tổng hợp lần kiểm đầu, làm lại, nguyên nhân ngoài Tổ đã đóng, thời gian chờ, lỗi và ảnh', async () => {
    const report = await q<QualityReport>(setup.manager, 'REPORT_QUALITY', {
      projectId: setup.projectId,
      from: setup.weekStart,
      to: setup.weekEnd,
      workTypeId: setup.workTypeId,
    });

    expect(report.response.status).toBe(200);
    expect(report.body.summary).toMatchObject({
        firstPassTotal: 8,
        firstPassPassed: 5,
        firstPassRate: 62.5,
      reworkCount: 2,
      externalCauseCount: 1,
    });
    expect(report.body.byCrew.find((row) => row.crewId === setup.crewAId)).toMatchObject({
        firstPassTotal: 5,
        firstPassPassed: 3,
        firstPassRate: 60,
      reworkCount: 1,
      externalCauseCount: 1,
      firstPassTaskIds: expect.arrayContaining(setup.taskIds.crewA),
      reworkTaskIds: [setup.taskIds.crewA[1]],
      externalCauseTaskIds: [setup.externalTaskA],
    });
    expect(report.body.byCrew.find((row) => row.crewId === setup.crewBId)).toMatchObject({
        firstPassTotal: 3,
        firstPassPassed: 2,
        firstPassRate: 66.7,
      reworkCount: 1,
      externalCauseCount: 0,
      reworkTaskIds: [setup.leaderTaskB],
    });
    expect(report.body.byWorkType.find((row) => row.workTypeId === setup.workTypeId)).toMatchObject({
        firstPassTotal: 8,
        firstPassPassed: 5,
        firstPassRate: 62.5,
      reworkCount: 2,
      externalCauseCount: 1,
    });
    expect(report.body.waitHours).toMatchObject({ avg: 1.3, max: 3, inspectedRequestCount: 9 });
    expect(report.body.waitHours.taskIds).toHaveLength(5);

    const week = report.body.weekly.find((row) => row.weekStart === setup.weekStart);
    expect(week).toMatchObject({
      weekEnd: setup.weekEnd,
        firstPassTotal: 8,
        firstPassPassed: 5,
      reworkCount: 2,
      externalCauseCount: 1,
        waitHoursAvg: 1.3,
    });
    expect(week?.firstPassTaskIds).toHaveLength(5);
    expect(week?.reworkTaskIds).toEqual(expect.arrayContaining([setup.taskIds.crewA[1]!, setup.leaderTaskB]));
    expect(week?.externalCauseTaskIds).toEqual([setup.externalTaskA]);

    expect(report.body.failures).toHaveLength(3);
    expect(report.body.failures.map((row) => row.taskId)).toEqual(expect.arrayContaining([
      setup.taskIds.crewA[1]!, setup.externalTaskA, setup.leaderTaskB,
    ]));
    const externalFailure = report.body.failures.find((row) => row.taskId === setup.externalTaskA);
    expect(externalFailure).toMatchObject({
      timing: 'AFTER',
      attemptNo: 1,
      externalCause: true,
      criteria: [{ content: 'Bề mặt hoàn thiện đúng yêu cầu', defectDescription: 'Bề mặt còn rỗ tại góc A1' }],
      photos: [expect.objectContaining({
        fileKey: expect.stringContaining('inspections/'),
        url: expect.stringContaining('/photos/inspections/'),
        criterionId: expect.any(Number),
      })],
    });
    expect(report.body.failures.find((row) => row.taskId === setup.leaderTaskB)?.externalCause).toBe(false);
    expect(report.body.failures.some((row) => row.taskId === setup.taskIds.notApplied)).toBe(false);
  });

  it('lọc Loại mốc, Tổ, khu vực và chỉ để Điều phối viên xem khu vực được giao', async () => {
    const before = await q<QualityReport>(setup.qc, 'REPORT_QUALITY', {
      projectId: setup.projectId,
      from: setup.weekStart,
      to: setup.weekEnd,
      workTypeId: setup.workTypeId,
      timing: 'BEFORE',
    });
    expect(before.response.status).toBe(200);
      expect(before.body.summary).toMatchObject({ firstPassTotal: 5, firstPassPassed: 5, reworkCount: 0, externalCauseCount: 0 });
    expect(before.body.failures).toHaveLength(0);

    const crew = await q<QualityReport>(setup.manager, 'REPORT_QUALITY', {
      projectId: setup.projectId,
      from: setup.weekStart,
      to: setup.weekEnd,
      crewId: setup.crewAId,
      workTypeId: setup.workTypeId,
    });
    expect(crew.response.status).toBe(200);
    expect(crew.body.byCrew).toHaveLength(1);
    expect(crew.body.byCrew[0]?.crewId).toBe(setup.crewAId);

    const coordinatorOutsideArea = await q<QualityReport>(setup.coordinator, 'REPORT_QUALITY', {
      projectId: setup.projectId,
      from: setup.weekStart,
      to: setup.weekEnd,
      areaId: setup.outsideAreaId,
      workTypeId: setup.workTypeId,
    });
    expect(coordinatorOutsideArea.response.status).toBe(200);
    expect(coordinatorOutsideArea.body.summary.firstPassTotal).toBe(0);
    expect(coordinatorOutsideArea.body.byCrew).toEqual([]);
    expect(coordinatorOutsideArea.body.failures).toEqual([]);

    await expectError(q(setup.leaderA, 'REPORT_QUALITY', {
      projectId: setup.projectId,
      from: setup.weekStart,
      to: setup.weekEnd,
    }), 'FORBIDDEN');
    await expectError(q(setup.manager, 'REPORT_QUALITY', {
      projectId: setup.projectId,
      from: setup.weekEnd,
      to: setup.weekStart,
    }), 'VALIDATION');
  });
});

async function prepare(): Promise<Setup> {
  const projectId = 1;
  const manager = await login('0900000002');
  const coordinator = await login('0900000003');
  const qc = await login('0900000005');
  const qcMobile = await login('0900000005', 'Vinacon2026', 'MOBILE');
  const leaderA = await login('0900000011', 'Vinacon2026', 'MOBILE');
  const leaderB = await login('0900000012', 'Vinacon2026', 'MOBILE');
  const areas = await db.selectFrom('area')
    .select(['id', 'code'])
    .where('project_id', '=', String(projectId))
    .where('code', 'in', ['K1', 'K2', 'K3'])
    .execute();
  const areaAId = Number(areas.find((area) => area.code === 'K1')?.id);
  const areaBId = Number(areas.find((area) => area.code === 'K2')?.id);
  const outsideAreaId = Number(areas.find((area) => area.code === 'K3')?.id);
  expect([areaAId, areaBId, outsideAreaId].every(Number.isSafeInteger)).toBe(true);
  const crews = await db.selectFrom('project_crew as projectCrew')
    .innerJoin('crew', 'crew.id', 'projectCrew.crew_id')
    .innerJoin('crew_member as member', (join) => join
      .onRef('member.crew_id', '=', 'crew.id')
      .on('member.role', '=', 'LEADER')
      .on('member.valid_to', 'is', null))
    .select(['crew.id as id', 'member.account_id as leaderId'])
    .where('projectCrew.project_id', '=', String(projectId))
    .where('projectCrew.left_on', 'is', null)
    .where('crew.status', '=', 'ACTIVE')
    .where('member.account_id', 'in', [String(leaderA.accountId), String(leaderB.accountId)])
    .execute();
  const crewAId = Number(crews.find((crew) => crew.leaderId === String(leaderA.accountId))?.id);
  const crewBId = Number(crews.find((crew) => crew.leaderId === String(leaderB.accountId))?.id);
  expect([crewAId, crewBId].every(Number.isSafeInteger)).toBe(true);

  const workType = await cmd<Created>(qc, 'WORK_TYPE_CREATE', {
    projectId,
    code: `TC46-${Date.now().toString().slice(-8)}`,
    name: 'Loại công việc kiểm chứng Báo cáo chất lượng',
  });
  expect(workType.response.status).toBe(200);
  const draft = await cmd<Created>(qc, 'CATALOG_DRAFT_CREATE', { workTypeId: workType.body.id });
  expect(draft.response.status).toBe(200);
  expect((await cmd(qc, 'CATALOG_DRAFT_SAVE', {
    versionId: draft.body.id,
    changeNote: 'Chuẩn bị dữ liệu nghiệp vụ cho TC-46',
    checklistItems: [
      { group: 'SITE', content: 'Mặt bằng đã bàn giao', isMandatory: true },
      { group: 'MATERIAL', content: 'Vật liệu đúng quy cách', isMandatory: true },
      { group: 'LABOR', content: 'Tổ đã bố trí nhân lực', isMandatory: true },
      { group: 'DOCUMENT', content: 'Có bản vẽ thi công tại chỗ', isMandatory: true },
    ],
    inspectionPoints: [
      { name: 'Kiểm điều kiện trước thi công', timing: 'BEFORE', criteria: [{ content: 'Mặt bằng đủ điều kiện kiểm' }] },
      { name: 'Kiểm bề mặt sau thi công', timing: 'AFTER', criteria: [{ content: 'Bề mặt hoàn thiện đúng yêu cầu' }] },
    ],
  })).response.status).toBe(200);
  expect((await cmd(qc, 'CATALOG_SUBMIT', { versionId: draft.body.id })).response.status).toBe(200);
  expect((await cmd(manager, 'CATALOG_ISSUE', { versionId: draft.body.id })).response.status).toBe(200);
  const points = await db.selectFrom('inspection_point')
    .select(['id', 'timing'])
    .where('version_id', '=', String(draft.body.id))
    .execute();
  const beforePointId = Number(points.find((point) => point.timing === 'BEFORE')?.id);
  const afterPointId = Number(points.find((point) => point.timing === 'AFTER')?.id);
  expect([beforePointId, afterPointId].every(Number.isSafeInteger)).toBe(true);

  const { weekStart, weekEnd } = currentWeek();
  const crewATasks = [
    await createAcceptedTask(coordinator, areaAId, crewAId, leaderA, workType.body.id, 'Mốc đạt ngay lần đầu'),
    await createAcceptedTask(coordinator, areaAId, crewAId, leaderA, workType.body.id, 'Mốc phải làm lại'),
    await createAcceptedTask(coordinator, areaAId, crewAId, leaderA, workType.body.id, 'Mốc ngoài Tổ đã đóng'),
  ];
  const crewBTasks = [
    await createAcceptedTask(coordinator, areaBId, crewBId, leaderB, workType.body.id, 'Mốc Tổ B đạt ngay lần đầu'),
    await createAcceptedTask(coordinator, areaBId, crewBId, leaderB, workType.body.id, 'Mốc Tổ B còn vướng mắc mở'),
  ];
  const notAppliedTask = await createAcceptedTask(coordinator, areaAId, crewAId, leaderA, workType.body.id, 'Lần kiểm chưa áp dụng');

    for (const [taskId, crewId, leader] of [
      [crewATasks[1]!, crewAId, leaderA],
      [crewATasks[2]!, crewAId, leaderA],
      [crewBTasks[1]!, crewBId, leaderB],
    ] as const) {
      await completeTaskForAfterInspection({ versionId: draft.body.id, taskId, pointId: beforePointId, crewId, leader, qc, weekStart });
    }

  const records: Array<{ taskId: number; crewId: number; pointId: number; leader: Session; dayOffset: number; conclusion: 'PASS' | 'FAIL'; waitHours: number; requestType?: 'BEFORE' | 'AFTER' | 'REINSPECT'; external?: 'CLOSED' | 'OPEN'; withPhoto?: boolean }> = [
    { taskId: crewATasks[0]!, crewId: crewAId, pointId: beforePointId, leader: leaderA, dayOffset: 0, conclusion: 'PASS', waitHours: 1 },
    { taskId: crewATasks[1]!, crewId: crewAId, pointId: afterPointId, leader: leaderA, dayOffset: 0, conclusion: 'FAIL', waitHours: 3, requestType: 'AFTER', withPhoto: true },
    { taskId: crewATasks[2]!, crewId: crewAId, pointId: afterPointId, leader: leaderA, dayOffset: 2, conclusion: 'FAIL', waitHours: 2, requestType: 'AFTER', external: 'CLOSED', withPhoto: true },
    { taskId: crewBTasks[0]!, crewId: crewBId, pointId: beforePointId, leader: leaderB, dayOffset: 3, conclusion: 'PASS', waitHours: 1 },
    { taskId: crewBTasks[1]!, crewId: crewBId, pointId: afterPointId, leader: leaderB, dayOffset: 4, conclusion: 'FAIL', waitHours: 1, requestType: 'AFTER', external: 'OPEN', withPhoto: true },
  ];

  let closedExternalTaskId = 0;
  let openExternalTaskId = 0;
  for (const [index, record] of records.entries()) {
    const day = addDays(weekStart, record.dayOffset);
    const requestId = await createRequest(draft.body.id, record.taskId, record.pointId, record.leader, record.requestType ?? (record.pointId === beforePointId ? 'BEFORE' : 'AFTER'), atVietnamTime(day, '08:00:00'));
    const photo = record.withPhoto ? await uploadPhoto(qcMobile, requestId) : null;
    const inspectionId = await recordInspection({
      taskId: record.taskId,
      crewId: record.crewId,
      pointId: record.pointId,
      requestId,
      qc,
      conclusion: record.conclusion,
      recordedAt: atVietnamTime(day, '12:00:00'),
      receivedAt: addHours(atVietnamTime(day, '08:00:00'), record.waitHours),
      ...(photo ? { photo } : {}),
    });

    if (record.external) {
      const issue = await cmd<Created>(record.leader, 'ISSUE_CREATE', {
        taskId: record.taskId,
        category: 'SITE',
        level: 'COORDINATION',
        content: 'Nguyên nhân ngoài Tổ liên quan đến tiêu chí kiểm tra',
        isBlocking: false,
        inspectionId,
      });
      expect(issue.response.status).toBe(200);
      expect((await cmd(coordinator, 'ISSUE_MARK_EXTERNAL', { issueId: issue.body.id, external: true })).response.status).toBe(200);
      if (record.external === 'CLOSED') {
        expect((await cmd(coordinator, 'ISSUE_RESOLVE', {
          issueId: issue.body.id,
          resolution: 'Điều chỉnh điều kiện hiện trường theo hồ sơ được ban hành.',
        })).response.status).toBe(200);
        expect((await cmd(record.leader, 'ISSUE_CONFIRM_CLOSE', { issueId: issue.body.id })).response.status).toBe(200);
        closedExternalTaskId = record.taskId;
      } else {
        openExternalTaskId = record.taskId;
      }
    }

    if (index === 1) {
      const reinspection = await createRequest(draft.body.id, record.taskId, record.pointId, record.leader, 'REINSPECT', atVietnamTime(addDays(weekStart, 1), '08:00:00'));
      await recordInspection({
        taskId: record.taskId,
        crewId: record.crewId,
        pointId: record.pointId,
        requestId: reinspection,
        qc,
        conclusion: 'PASS',
        recordedAt: atVietnamTime(addDays(weekStart, 1), '12:00:00'),
        receivedAt: addHours(atVietnamTime(addDays(weekStart, 1), '08:00:00'), 1),
        previousInspectionId: inspectionId,
      });
    }
  }

  const notAppliedRequest = await createRequest(draft.body.id, notAppliedTask, beforePointId, leaderA, 'BEFORE', atVietnamTime(weekStart, '08:00:00'));
  const notAppliedPhoto = await uploadPhoto(qcMobile, notAppliedRequest);
  const notAppliedInspectionId = await recordInspection({
    taskId: notAppliedTask,
    crewId: crewAId,
    pointId: beforePointId,
    requestId: notAppliedRequest,
    qc,
    conclusion: 'FAIL',
    recordedAt: atVietnamTime(weekStart, '13:00:00'),
    receivedAt: addHours(atVietnamTime(weekStart, '08:00:00'), 1),
    applyStatus: 'NOT_APPLIED',
    photo: notAppliedPhoto,
  });
  expect(notAppliedInspectionId).toBeGreaterThan(0);

  return {
    projectId,
    areaAId,
    areaBId,
    outsideAreaId,
    crewAId,
    crewBId,
    workTypeId: workType.body.id,
    versionId: draft.body.id,
    beforePointId,
    afterPointId,
    manager,
    coordinator,
    qc,
    qcMobile,
    leaderA,
    leaderB,
    taskIds: { crewA: crewATasks, crewB: crewBTasks, notApplied: notAppliedTask },
    externalTaskA: closedExternalTaskId,
    leaderTaskB: openExternalTaskId,
    weekStart,
    weekEnd,
  };
}

async function createAcceptedTask(coordinator: Session, areaId: number, crewId: number, leader: Session, workTypeId: number, name: string): Promise<number> {
  const dates = currentWeek();
  const created = await cmd<Created>(coordinator, 'TASK_CREATE', {
    projectId: 1,
    areaId,
    workTypeId,
    name: `TC-46 ${name} ${randomUUID().slice(0, 8)}`,
    plannedStartDate: dates.weekStart,
    dueDate: dates.weekEnd,
    predecessorIds: [],
  });
  expect(created.response.status).toBe(200);
  const taskId = created.body.id;
  expect((await cmd(coordinator, 'TASK_ASSIGN', { taskIds: [taskId], crewId })).response.status).toBe(200);
  expect((await cmd(leader, 'TASK_ACCEPT', { taskId })).response.status).toBe(200);
  const task = await q<TaskDetailDto>(leader, 'TASK', { taskId });
  expect(task.response.status).toBe(200);
  expect((await cmd(leader, 'CHECKLIST_SAVE', {
    taskId,
    items: task.body.checklist.filter((item) => item.isMandatory)
      .map((item) => ({ checklistItemId: item.itemId, result: 'PASS' })),
  })).response.status).toBe(200);
  return taskId;
}

async function completeTaskForAfterInspection(input: {
  versionId: number;
  taskId: number;
  pointId: number;
  crewId: number;
  leader: Session;
  qc: Session;
  weekStart: string;
}): Promise<void> {
  const requestId = await createRequest(input.versionId, input.taskId, input.pointId, input.leader, 'BEFORE', atVietnamTime(input.weekStart, '08:00:00'));
  await recordInspection({
    taskId: input.taskId,
    crewId: input.crewId,
    pointId: input.pointId,
    requestId,
    qc: input.qc,
    conclusion: 'PASS',
    recordedAt: atVietnamTime(input.weekStart, '10:00:00'),
    receivedAt: atVietnamTime(input.weekStart, '09:00:00'),
  });
  expect((await cmd(input.leader, 'TASK_START', { taskId: input.taskId })).response.status).toBe(200);
  await withAction({ accountId: input.leader.accountId, actingRole: 'CREW_LEADER' }, 'REPORT_DONE', async (trx) => {
    await trx.updateTable('task').set({ status: 'CONSTRUCTION_DONE' }).where('id', '=', String(input.taskId)).execute();
  }, { reason: 'Ghi nhận Thi công xong để kiểm chứng mốc sau thi công của TC-46' });
}

async function createRequest(
  versionId: number,
  taskId: number,
  pointId: number,
  leader: Session,
  requestType: 'BEFORE' | 'AFTER' | 'REINSPECT',
  queuedAt: string,
): Promise<number> {
  return withAction({ accountId: leader.accountId, actingRole: 'CREW_LEADER' }, 'INSPECTION_REQUEST', async (trx) => {
    const request = await trx.insertInto('inspection_request').values({
      task_id: String(taskId),
      inspection_point_id: String(pointId),
        version_id: String(versionId),
      request_type: requestType,
      created_by: String(leader.accountId),
      queued_at: queuedAt,
    }).returning('id').executeTakeFirstOrThrow();
    return Number(request.id);
  });
}

async function recordInspection(input: {
  taskId: number;
  crewId: number;
  pointId: number;
  requestId: number;
    qc: Session;
  conclusion: 'PASS' | 'FAIL';
  recordedAt: string;
  receivedAt: string;
  applyStatus?: 'APPLIED' | 'NOT_APPLIED';
  previousInspectionId?: number;
  photo?: UploadedPhoto;
}): Promise<number> {
  const criteria = await db.selectFrom('inspection_criterion')
    .select(['id', 'content'])
    .where('point_id', '=', String(input.pointId))
    .orderBy('sort_order')
    .execute();
  const failCriterion = criteria[0];
    return withAction({ accountId: input.qc.accountId, actingRole: 'QC' }, 'INSPECTION_RECORD', async (trx) => {
    const inspection = await trx.insertInto('inspection').values({
      request_id: String(input.requestId),
      task_id: String(input.taskId),
      inspection_point_id: String(input.pointId),
      crew_id: String(input.crewId),
        inspector_id: String(input.qc.accountId),
      recorded_at: input.recordedAt,
      received_at: input.receivedAt,
      conclusion: input.conclusion,
      apply_status: input.applyStatus ?? 'APPLIED',
      previous_inspection_id: input.previousInspectionId === undefined ? null : String(input.previousInspectionId),
    }).returning('id').executeTakeFirstOrThrow();
    const resultRows = await trx.insertInto('criterion_result').values(criteria.map((criterion) => ({
      inspection_id: inspection.id,
      criterion_id: String(criterion.id),
      result: criterion.id === failCriterion?.id && input.conclusion === 'FAIL' ? 'FAIL' : 'PASS',
      defect_description: criterion.id === failCriterion?.id && input.conclusion === 'FAIL' ? 'Bề mặt còn rỗ tại góc A1' : null,
    }))).returning(['id', 'criterion_id']).execute();
    if (input.photo && failCriterion) {
      const resultId = resultRows.find((row) => row.criterion_id === String(failCriterion.id))?.id;
      await trx.insertInto('inspection_photo').values({
        inspection_id: inspection.id,
        criterion_result_id: resultId ?? null,
        file_key: input.photo.fileKey,
        file_sha256: input.photo.sha256,
        mime_type: input.photo.mimeType,
        size_bytes: input.photo.sizeBytes,
        taken_at: input.photo.takenAt,
          taken_by: String(input.qc.accountId),
        client_uuid: input.photo.clientUuid,
      }).execute();
    }
    return Number(inspection.id);
  });
}

async function uploadPhoto(session: Session, requestId: number): Promise<UploadedPhoto> {
  const clientUuid = randomUUID();
  const takenAt = new Date().toISOString();
  const fileBuffer = new ArrayBuffer(pngBytes.byteLength);
  new Uint8Array(fileBuffer).set(pngBytes);
  const form = new FormData();
  form.append('clientUuid', clientUuid);
  form.append('requestId', String(requestId));
  form.append('deviceTime', takenAt);
  form.append('file', new File([fileBuffer], 'tc-46.png', { type: 'image/png' }));
  const response = await app.request(new Request(new URL('/api/v1/photos', 'http://localhost'), {
    method: 'POST',
    headers: { Authorization: `Bearer ${session.token}`, 'X-Channel': 'MOBILE' },
    body: form,
  }));
  const body = await response.json() as { data?: { fileKey?: string; sha256?: string; sizeBytes?: number; mimeType?: string } };
  expect(response.status).toBe(200);
  expect(body.data?.fileKey).toBeTruthy();
  expect(body.data?.sha256).toBeTruthy();
  expect(body.data?.sizeBytes).toBe(pngBytes.byteLength);
  return {
    fileKey: body.data!.fileKey!,
    sha256: body.data!.sha256!,
    sizeBytes: body.data!.sizeBytes!,
    mimeType: 'image/png',
    clientUuid,
    takenAt,
  };
}

function currentWeek(): { weekStart: string; weekEnd: string } {
  const today = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date());
  const date = new Date(`${today}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
  const weekStart = date.toISOString().slice(0, 10);
  date.setUTCDate(date.getUTCDate() + 6);
  return { weekStart, weekEnd: date.toISOString().slice(0, 10) };
}

function addDays(day: string, days: number): string {
  const value = new Date(`${day}T00:00:00.000Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

function atVietnamTime(day: string, time: string): string {
  return new Date(`${day}T${time}+07:00`).toISOString();
}

function addHours(instant: string, hours: number): string {
  return new Date(new Date(instant).getTime() + hours * 60 * 60 * 1000).toISOString();
}
