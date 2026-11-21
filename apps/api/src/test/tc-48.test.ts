import { beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { ISSUE_CATEGORIES } from '@vinacon/shared';
import { db } from '../db/kysely';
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
  workTypeId: number;
  manager: Session;
  coordinator: Session;
  leader: Session;
  otherLeader: Session;
  qcMobile: Session;
}

interface TimelineItem {
  at: string;
  deviceTime: string | null;
  receivedAt: string | null;
  actorName: string;
  actorRole: string | null;
  kind: string;
  title: string;
  reason: string | null;
  refId: number | null;
}

interface TrackingPage {
  items: Array<{ id: number; code: string }>;
  total: number;
}

let setup: Setup;

describe('TC-48: Truy vết Công việc (FR-48)', () => {
  beforeAll(async () => {
    setup = await prepare(Date.now().toString().slice(-8));
  });

  it('hiển thị các sự kiện lập, giao, tiếp nhận, checklist; mở đúng Công việc từ ids và chặn Tổ khác', async () => {
    const task = await cmd<Created>(setup.coordinator, 'TASK_CREATE', {
      projectId: setup.projectId,
      areaId: setup.areaId,
      workTypeId: setup.workTypeId,
      name: `TC-48 truy vết ${Date.now()}`,
      plannedStartDate: '2026-11-02',
      dueDate: '2026-11-06',
      predecessorIds: [],
    });
    expect(task.response.status).toBe(200);
    const taskId = task.body.id;

    expect((await cmd(setup.coordinator, 'TASK_ASSIGN', { taskIds: [taskId], crewId: setup.crewId })).response.status).toBe(200);
    expect((await cmd(setup.leader, 'TASK_ACCEPT', { taskId })).response.status).toBe(200);
    const detail = await q<{ checklist: Array<{ itemId: number; isMandatory: boolean }> }>(setup.leader, 'TASK', { taskId });
    expect(detail.response.status).toBe(200);
    expect((await cmd(setup.leader, 'CHECKLIST_SAVE', {
      taskId,
      items: detail.body.checklist.filter((item) => item.isMandatory)
        .map((item) => ({ checklistItemId: item.itemId, result: 'PASS' })),
    })).response.status).toBe(200);

    const timeline = await q<TimelineItem[]>(setup.manager, 'TASK_TIMELINE', { taskId });
    expect(timeline.response.status).toBe(200);
    const eventTimes = timeline.body.map((item) => Date.parse(item.at));
    expect(eventTimes).toEqual([...eventTimes].sort((left, right) => right - left));
    expect(timeline.body.map((item) => item.kind)).toEqual(expect.arrayContaining(['STATUS', 'ASSIGNMENT', 'CHECKLIST']));
    expect(timeline.body).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'STATUS', title: expect.stringContaining('Lập Công việc'), actorName: expect.any(String), actorRole: 'COORDINATOR' }),
      expect.objectContaining({ kind: 'ASSIGNMENT', title: expect.stringContaining('Giao'), actorName: expect.any(String) }),
      expect.objectContaining({ kind: 'ASSIGNMENT', title: expect.stringContaining('Tiếp nhận'), actorRole: 'CREW_LEADER' }),
      expect.objectContaining({ kind: 'CHECKLIST', title: expect.stringContaining('Rà điều kiện') }),
    ]));

    const tracking = await q<TrackingPage>(setup.manager, 'TASK_TRACKING', {
      projectId: setup.projectId,
      ids: String(taskId),
      page: 1,
      pageSize: 100,
    });
    expect(tracking.response.status).toBe(200);
    expect(tracking.body.items).toEqual(expect.arrayContaining([expect.objectContaining({ id: taskId })]));
      await expectError(q(setup.otherLeader, 'TASK_TIMELINE', { taskId }), 'NOT_FOUND');
  });

  it('truy được đủ 11 nhóm sự kiện qua vòng đời Công việc và chi tiết lần kiểm', async () => {
    const predecessor = await cmd<Created>(setup.coordinator, 'TASK_CREATE', {
      projectId: setup.projectId,
      areaId: setup.areaId,
      workTypeId: setup.workTypeId,
      name: `TC-48 tiền nhiệm ${Date.now()}`,
      plannedStartDate: '2026-11-02',
      dueDate: '2026-11-06',
      predecessorIds: [],
    });
    expect(predecessor.response.status).toBe(200);
    const predecessorTaskId = predecessor.body.id;
    expect((await cmd(setup.coordinator, 'TASK_ASSIGN', { taskIds: [predecessorTaskId], crewId: setup.crewId })).response.status).toBe(200);
    expect((await cmd(setup.leader, 'TASK_ACCEPT', { taskId: predecessorTaskId })).response.status).toBe(200);
    const predecessorDetail = await q<{ checklist: Array<{ itemId: number; isMandatory: boolean }> }>(setup.leader, 'TASK', { taskId: predecessorTaskId });
    expect((await cmd(setup.leader, 'CHECKLIST_SAVE', {
      taskId: predecessorTaskId,
      items: predecessorDetail.body.checklist.filter((item) => item.isMandatory)
        .map((item) => ({ checklistItemId: item.itemId, result: 'PASS' })),
    })).response.status).toBe(200);
    expect((await cmd(setup.leader, 'TASK_START', { taskId: predecessorTaskId })).response.status).toBe(200);
    expect((await cmd(setup.leader, 'TASK_REPORT_DONE', {
      taskId: predecessorTaskId,
      note: 'Thi công xong để tạo dữ liệu kiểm chứng điều kiện tiền nhiệm TC-48',
      clientUuid: randomUUID(),
      deviceTime: new Date().toISOString(),
    })).response.status).toBe(200);

    const task = await cmd<Created>(setup.coordinator, 'TASK_CREATE', {
      projectId: setup.projectId,
      areaId: setup.areaId,
      workTypeId: setup.workTypeId,
      name: `TC-48 đủ nhóm sự kiện ${Date.now()}`,
      plannedStartDate: '2026-11-02',
      dueDate: '2026-11-06',
      plannedQuantity: 4.2,
      unit: 'tấn',
      predecessorIds: [predecessorTaskId],
    });
    expect(task.response.status).toBe(200);
    const taskId = task.body.id;
    expect((await cmd(setup.coordinator, 'TASK_ASSIGN', { taskIds: [taskId], crewId: setup.crewId })).response.status).toBe(200);
    expect((await cmd(setup.coordinator, 'TASK_CHANGE_PLAN', {
      taskId,
      dueDate: '2026-11-12',
      reason: 'Điều chỉnh hạn để kiểm chứng lịch sử thay đổi TC-48',
    })).response.status).toBe(200);
    expect((await cmd(setup.leader, 'TASK_ACCEPT', { taskId })).response.status).toBe(200);
    const detail = await q<{ checklist: Array<{ itemId: number; isMandatory: boolean }> }>(setup.leader, 'TASK', { taskId });
    expect((await cmd(setup.leader, 'CHECKLIST_SAVE', {
      taskId,
      items: detail.body.checklist.filter((item) => item.isMandatory)
        .map((item) => ({ checklistItemId: item.itemId, result: 'PASS' })),
    })).response.status).toBe(200);

    const exception = await cmd<Created>(setup.leader, 'EXCEPTION_REQUEST', {
      taskId,
      predecessorTaskIds: [predecessorTaskId],
      reason: 'Xin làm gối đầu trong lúc chờ kiểm Công việc tiền nhiệm',
      risk: 'Có thể phải dừng nếu kết quả kiểm tiền nhiệm không đạt',
      mitigation: 'Chỉ triển khai phần không phụ thuộc và dừng khi có yêu cầu',
    });
    expect(exception.response.status).toBe(200);
    expect((await cmd(setup.manager, 'EXCEPTION_DECIDE', {
      exceptionId: exception.body.id,
      approve: true,
      note: 'Đồng ý làm gối đầu trong lúc chờ kiểm',
    })).response.status).toBe(200);
    await recordAfterInspectionPass(predecessorTaskId);
    expect((await cmd(setup.leader, 'CREW_REPORT_SUBMIT', {
      taskId: predecessorTaskId,
      summary: 'Hoàn tất Công việc tiền nhiệm để mở điều kiện TC-48',
      hasBacklog: false,
    })).response.status).toBe(200);
    expect((await cmd(setup.coordinator, 'TASK_CONFIRM_COMPLETE', { taskId: predecessorTaskId })).response.status).toBe(200);
    expect((await cmd(setup.leader, 'TASK_START', { taskId })).response.status).toBe(200);

    expect((await cmd(setup.leader, 'PROGRESS_UPDATE', {
      taskId,
      step: 'P25',
      quantityToday: 1,
      clientUuid: randomUUID(),
      deviceTime: new Date().toISOString(),
    })).response.status).toBe(200);
    expect((await cmd(setup.leader, 'DAILY_LOG_CREATE', {
      taskId,
      content: 'Ghi nhật ký riêng cho kiểm chứng timeline TC-48',
      workerCount: 6,
    })).response.status).toBe(200);
    const issue = await cmd<Created>(setup.leader, 'ISSUE_CREATE', {
      taskId,
      category: ISSUE_CATEGORIES[0],
      content: 'Thiếu vật liệu không chặn phần việc đang triển khai',
      isBlocking: false,
    });
    expect(issue.response.status).toBe(200);
    const review = await cmd<Created>(setup.leader, 'REVIEW_REQUEST_CREATE', {
      taskId,
      reasonCode: 'OVERLOADED',
      proposal: 'RESCHEDULE',
      note: 'Xin xem xét lịch do thay đổi điều kiện hiện trường',
    });
    expect(review.response.status).toBe(200);
    expect((await cmd(setup.coordinator, 'REVIEW_REQUEST_DECIDE', {
      reviewRequestId: review.body.id,
      decision: 'KEEP',
      response: 'Giữ lịch sau khi đã thống nhất nhân lực',
    })).response.status).toBe(200);
    expect((await cmd(setup.coordinator, 'ISSUE_RESOLVE', {
      issueId: issue.body.id,
      resolution: 'Bổ sung vật liệu theo lịch cấp mới',
    })).response.status).toBe(200);
    expect((await cmd(setup.leader, 'ISSUE_CONFIRM_CLOSE', { issueId: issue.body.id })).response.status).toBe(200);
    expect((await cmd(setup.leader, 'TASK_REPORT_DONE', {
      taskId,
      note: 'Đã thi công xong để QC kiểm tra TC-48',
      clientUuid: randomUUID(),
      deviceTime: new Date().toISOString(),
    })).response.status).toBe(200);
    const inspectionId = await recordAfterInspectionPass(taskId);
    const inspection = await q<{ inspection: { conclusion: string }; criteria: unknown[] }>(setup.manager, 'INSPECTION', { inspectionId });
    expect(inspection.response.status).toBe(200);
    expect(inspection.body).toMatchObject({ inspection: { conclusion: 'PASS' } });
    expect(inspection.body.criteria.length).toBeGreaterThan(0);
    expect((await cmd(setup.leader, 'CREW_REPORT_SUBMIT', {
      taskId,
      summary: 'Đã hoàn tất theo khối lượng dự kiến',
      hasBacklog: false,
    })).response.status).toBe(200);
    expect((await cmd(setup.coordinator, 'TASK_CONFIRM_COMPLETE', { taskId })).response.status).toBe(200);

    const timeline = await q<TimelineItem[]>(setup.manager, 'TASK_TIMELINE', { taskId });
    expect(timeline.response.status).toBe(200);
    expect(timeline.body.map((item) => item.kind)).toEqual(expect.arrayContaining([
      'STATUS', 'ASSIGNMENT', 'CHECKLIST', 'EXCEPTION', 'REVIEW', 'PROGRESS', 'LOG', 'ISSUE', 'INSPECTION', 'CREW_REPORT', 'CHANGE',
    ]));
    expect(timeline.body).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'EXCEPTION', actorName: expect.any(String), reason: 'Xin làm gối đầu trong lúc chờ kiểm Công việc tiền nhiệm' }),
      expect.objectContaining({ kind: 'REVIEW', actorName: expect.any(String) }),
      expect.objectContaining({ kind: 'ISSUE', title: expect.stringContaining('Thiếu vật liệu') }),
      expect.objectContaining({ kind: 'INSPECTION', actorRole: 'QC', refId: inspectionId }),
      expect.objectContaining({ kind: 'CREW_REPORT', title: expect.stringContaining('Gửi báo cáo cấp tổ') }),
      expect.objectContaining({ kind: 'CHANGE', title: expect.stringContaining('Hạn') }),
    ]));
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
  const crew = await db.selectFrom('project_crew as projectCrew')
    .innerJoin('crew', 'crew.id', 'projectCrew.crew_id')
    .innerJoin('crew_member as member', (join) => join.onRef('member.crew_id', '=', 'crew.id')
      .on('member.role', '=', 'LEADER').on('member.valid_to', 'is', null))
    .select('crew.id as id')
    .where('projectCrew.project_id', '=', String(projectId)).where('projectCrew.left_on', 'is', null)
    .where('crew.status', '=', 'ACTIVE').where('member.account_id', '=', String(leader.accountId))
    .executeTakeFirstOrThrow();
    const otherLeaderAccount = await db.selectFrom('project_crew as projectCrew')
      .innerJoin('crew', 'crew.id', 'projectCrew.crew_id')
      .innerJoin('crew_member as member', (join) => join.onRef('member.crew_id', '=', 'crew.id')
        .on('member.role', '=', 'LEADER').on('member.valid_to', 'is', null))
      .innerJoin('account', 'account.id', 'member.account_id')
      .select('account.phone as phone')
      .where('projectCrew.project_id', '=', String(projectId)).where('projectCrew.left_on', 'is', null)
      .where('crew.status', '=', 'ACTIVE').where('crew.id', '!=', crew.id).where('account.status', '=', 'ACTIVE')
      .orderBy('crew.id', 'asc')
      .executeTakeFirstOrThrow();
    const otherLeader = await login(otherLeaderAccount.phone, 'Vinacon2026', 'MOBILE');

  const workType = await cmd<Created>(qc, 'WORK_TYPE_CREATE', {
    projectId,
    code: `TC48-${suffix}`,
    name: 'Loại Công việc kiểm chứng truy vết',
  });
  expect(workType.response.status).toBe(200);
  const draft = await cmd<Created>(qc, 'CATALOG_DRAFT_CREATE', { workTypeId: workType.body.id });
  expect(draft.response.status).toBe(200);
  expect((await cmd(qc, 'CATALOG_DRAFT_SAVE', {
    versionId: draft.body.id,
    changeNote: 'Chuẩn bị dữ liệu nghiệp vụ có mục đích cho TC-48',
    checklistItems: [{ group: 'MATERIAL', content: 'Vật liệu đúng quy cách', isMandatory: true }],
    inspectionPoints: [{ name: 'Kiểm tra sau thi công', timing: 'AFTER', criteria: [{ content: 'Đúng kích thước' }] }],
  })).response.status).toBe(200);
  expect((await cmd(qc, 'CATALOG_SUBMIT', { versionId: draft.body.id })).response.status).toBe(200);
  expect((await cmd(manager, 'CATALOG_ISSUE', { versionId: draft.body.id })).response.status).toBe(200);

  return {
    projectId,
    areaId: Number(area.id),
    crewId: Number(crew.id),
    workTypeId: workType.body.id,
    manager,
    coordinator,
    leader,
    otherLeader,
    qcMobile,
  };
}

async function recordAfterInspectionPass(taskId: number): Promise<number> {
  const request = await db.selectFrom('inspection_request')
    .select(['id', 'inspection_point_id as inspectionPointId'])
    .where('task_id', '=', String(taskId))
    .where('request_type', '=', 'AFTER')
    .where('status', '=', 'WAITING')
    .executeTakeFirstOrThrow();
  const criteria = await db.selectFrom('inspection_criterion')
    .select('id')
    .where('point_id', '=', request.inspectionPointId)
    .orderBy('sort_order')
    .execute();
  const recorded = await cmd(setup.qcMobile, 'INSPECTION_RECORD', {
    requestId: Number(request.id),
    conclusion: 'PASS',
    criteria: criteria.map((criterion) => ({ criterionId: Number(criterion.id), result: 'PASS' })),
    photos: [],
    clientUuid: randomUUID(),
    deviceTime: new Date().toISOString(),
  });
  expect(recorded.response.status).toBe(200);
  const inspection = await db.selectFrom('inspection')
    .select('id')
    .where('request_id', '=', request.id)
    .where('apply_status', '=', 'APPLIED')
    .executeTakeFirstOrThrow();
  return Number(inspection.id);
}
