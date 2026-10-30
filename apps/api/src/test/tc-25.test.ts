import type { Blocker, ErrorBody, TaskCardDto, TaskDetailDto } from '@vinacon/shared';
import { beforeAll, describe, expect, it } from 'vitest';
import { db } from '../db/kysely';
import { withAction } from '../db/withAction';
import { cmd, expectError, login, q, useTestDatabase, type Session } from './helpers';

useTestDatabase();

interface Created {
  ok: true;
  id: number;
}

interface ProjectMember {
  memberId: number;
  accountId: number;
  role: string;
}

interface Setup {
  projectId: number;
  areaId: number;
  crewId: number;
  crewName: string;
  manager: Session;
  coordinatorWeb: Session;
  coordinator: Session;
  qc: Session;
  leader: Session;
  workTypeWithBeforeId: number;
  workTypeWithoutBeforeId: number;
}

let setup: Setup;

describe('TC-25: Bắt đầu Công việc (FR-25)', () => {
  beforeAll(async () => {
    setup = await prepare(String(Date.now()));
  });

  it('từ chối khi thiếu checklist, việc tiền nhiệm và mốc trước thi công; trả đủ điều kiện cho MH-M01/MH-M02', async () => {
    const predecessorId = await createTask(setup, setup.workTypeWithBeforeId, 'Việc tiền nhiệm TC-25.1', []);
    const taskId = await createTask(setup, setup.workTypeWithBeforeId, 'Công việc thiếu điều kiện TC-25.1', [predecessorId]);
    await assignAndAccept(setup, taskId);

    const [detail, crewTasks, blockersResult] = await Promise.all([
      q<TaskDetailDto>(setup.leader, 'TASK', { taskId }),
      q<TaskCardDto[]>(setup.leader, 'MY_CREW_TASKS', { projectId: setup.projectId }),
      q<Blocker[]>(setup.leader, 'TASK_START_BLOCKERS', { taskId }),
    ]);
    expect(detail.response.status).toBe(200);
    expect(crewTasks.response.status).toBe(200);
    expect(blockersResult.response.status).toBe(200);

    const blockers = blockersResult.body;
    expect(blockers.map((blocker) => blocker.kind)).toEqual(expect.arrayContaining(['CHECKLIST', 'PREDECESSOR', 'BEFORE_POINT']));
    const expectedAction = {
      action: 'START',
      enabled: false,
      disabledReason: `Còn ${blockers.length} điều kiện chưa đủ`,
      blockers,
    };
    expect(detail.body.allowedActions).toEqual(expect.arrayContaining([expect.objectContaining(expectedAction)]));
    expect(crewTasks.body.find((task) => task.id === taskId)?.actions)
      .toEqual(expect.arrayContaining([expect.objectContaining(expectedAction)]));

    const result = await cmd<ErrorBody>(setup.leader, 'TASK_START', { taskId });
    expect(result.response.status).toBe(422);
    expect(result.body.error).toMatchObject({ code: 'BLOCKED', rule: 'FR-25' });
    expect(result.body.error.blockers).toEqual(blockers);

    const status = await db.selectFrom('task').select('status').where('id', '=', String(taskId)).executeTakeFirstOrThrow();
    expect(status.status).toBe('ACCEPTED');
    expect(await db.selectFrom('task_status_history').select('id').where('task_id', '=', String(taskId)).where('action', '=', 'START').execute()).toHaveLength(0);
  });

  it('bắt đầu thành công khi checklist đã Đạt hoặc có ngoại lệ hợp lệ; ghi lịch sử và báo người giao cùng Điều phối viên khu vực', async () => {
    const taskId = await createTask(setup, setup.workTypeWithoutBeforeId, 'Công việc đủ điều kiện TC-25.2', []);
    await assignAndAccept(setup, taskId);
    const detail = await q<TaskDetailDto>(setup.leader, 'TASK', { taskId });
    const waivedItem = detail.body.checklist.find((item) => item.group === 'SITE' && item.isMandatory)!;
    expect(waivedItem).toBeDefined();
    await saveMandatoryChecklist(setup.leader, taskId, waivedItem.itemId);

    const exception = await cmd<Created>(setup.leader, 'EXCEPTION_REQUEST', {
      taskId,
      checklistItemIds: [waivedItem.itemId],
      reason: 'Thiếu bản bàn giao tại hiện trường',
      risk: 'Cần xác nhận lại ranh giới khu vực',
      mitigation: 'Điều phối viên đối chiếu biên bản trước khi thi công',
    });
    expect(exception.response.status).toBe(200);
    expect((await cmd(setup.manager, 'EXCEPTION_DECIDE', {
      exceptionId: exception.body.id,
      approve: true,
      note: 'Đã đối chiếu biên bản bàn giao tại hiện trường',
    })).response.status).toBe(200);

    const [blockers, readyDetail, readyCards] = await Promise.all([
      q<Blocker[]>(setup.leader, 'TASK_START_BLOCKERS', { taskId }),
      q<TaskDetailDto>(setup.leader, 'TASK', { taskId }),
      q<TaskCardDto[]>(setup.leader, 'MY_CREW_TASKS', { projectId: setup.projectId }),
    ]);
    expect(blockers.body).toEqual([]);
    expect(readyDetail.body.allowedActions).toEqual(expect.arrayContaining([
      expect.objectContaining({ action: 'START', enabled: true, disabledReason: null, blockers: [] }),
    ]));
    expect(readyCards.body.find((task) => task.id === taskId)?.actions).toEqual(expect.arrayContaining([
      expect.objectContaining({ action: 'START', enabled: true, disabledReason: null, blockers: [] }),
    ]));

    const started = await cmd<{ ok: true; id: number }>(setup.leader, 'TASK_START', { taskId });
    expect(started.response.status).toBe(200);
    expect(started.body).toEqual({ ok: true, id: taskId });
    const [task, history, notices] = await Promise.all([
      db.selectFrom('task').select('status').where('id', '=', String(taskId)).executeTakeFirstOrThrow(),
      db.selectFrom('task_status_history')
        .select(['from_status as fromStatus', 'to_status as toStatus', 'action', 'changed_by as changedBy', 'changed_at as changedAt'])
        .where('task_id', '=', String(taskId)).where('action', '=', 'START').executeTakeFirstOrThrow(),
      db.selectFrom('notification')
        .select(['recipient_id as recipientId', 'event_code as eventCode', 'object_type as objectType', 'object_id as objectId', 'content', 'needs_push as needsPush'])
        .where('event_code', '=', 'TASK_STARTED').where('object_id', '=', String(taskId)).execute(),
    ]);
    expect(task.status).toBe('IN_PROGRESS');
    expect(history).toMatchObject({
      fromStatus: 'ACCEPTED',
      toStatus: 'IN_PROGRESS',
      action: 'START',
      changedBy: String(setup.leader.accountId),
    });
    expect(history.changedAt).not.toBeNull();
    expect(notices).toEqual(expect.arrayContaining([
      expect.objectContaining({
        recipientId: String(setup.coordinator.accountId),
        eventCode: 'TASK_STARTED',
        objectType: 'task',
        objectId: String(taskId),
        needsPush: false,
      }),
    ]));
    expect(notices[0]?.content).toContain('đã bắt đầu Công việc');
  });

  it('bỏ hiệu lực ngoại lệ việc tiền nhiệm khi việc đó chuyển sang Yêu cầu làm lại', async () => {
    const predecessorId = await createTask(setup, setup.workTypeWithoutBeforeId, 'Việc tiền nhiệm TC-25.3', []);
    const taskId = await createTask(setup, setup.workTypeWithoutBeforeId, 'Công việc phụ thuộc TC-25.3', [predecessorId]);
    await assignAndAccept(setup, predecessorId);
    await saveMandatoryChecklist(setup.leader, predecessorId);
    expect((await cmd(setup.leader, 'TASK_START', { taskId: predecessorId })).response.status).toBe(200);
    await withAction({ accountId: setup.leader.accountId, actingRole: 'CREW_LEADER' }, 'REPORT_DONE', async (trx) => {
      await trx.updateTable('task').set({ status: 'CONSTRUCTION_DONE' }).where('id', '=', String(predecessorId)).execute();
    });

    await assignAndAccept(setup, taskId);
    await saveMandatoryChecklist(setup.leader, taskId);
    const exception = await cmd<Created>(setup.leader, 'EXCEPTION_REQUEST', {
      taskId,
      predecessorTaskIds: [predecessorId],
      reason: 'Cho phép làm gối đầu khi việc trước đã thi công xong',
      risk: 'Có thể phải sửa lại phần tiếp giáp',
      mitigation: 'Kiểm tra lại phần tiếp giáp trước khi tiếp tục',
    });
    expect(exception.response.status).toBe(200);
    expect((await cmd(setup.manager, 'EXCEPTION_DECIDE', {
      exceptionId: exception.body.id,
      approve: true,
      note: 'Đồng ý có điều kiện, kiểm tra lại phần tiếp giáp',
    })).response.status).toBe(200);
    expect((await q<Blocker[]>(setup.leader, 'TASK_START_BLOCKERS', { taskId })).body).toEqual([]);

    await withAction({ accountId: setup.qc.accountId, actingRole: 'QC' }, 'INSPECT_FAIL', async (trx) => {
      await trx.updateTable('task').set({ status: 'REWORK_REQUIRED' }).where('id', '=', String(predecessorId)).execute();
    });
    const blockers = await q<Blocker[]>(setup.leader, 'TASK_START_BLOCKERS', { taskId });
    expect(blockers.body).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'PREDECESSOR', refId: predecessorId }),
    ]));
    const blockedStart = await cmd<ErrorBody>(setup.leader, 'TASK_START', { taskId });
    expect(blockedStart.response.status).toBe(422);
    expect(blockedStart.body.error).toMatchObject({ code: 'BLOCKED', rule: 'FR-25' });
    expect(blockedStart.body.error.blockers).toEqual(blockers.body);
  });

  it('chặn trạng thái chưa tiếp nhận và quyền ngoài Tổ trưởng trên Mobile', async () => {
    const taskId = await createTask(setup, setup.workTypeWithoutBeforeId, 'Công việc chưa tiếp nhận TC-25.4', []);
    await assign(setup, taskId);
    await expectError(cmd({ ...setup.leader, channel: 'WEB' }, 'TASK_START', { taskId }), 'WRONG_CHANNEL');

    const invalidState = await cmd<ErrorBody>(setup.leader, 'TASK_START', { taskId });
    expect(invalidState.response.status).toBe(422);
    expect(invalidState.body.error.code).toBe('RULE');
  });
});

async function prepare(suffix: string): Promise<Setup> {
  const projectId = 1;
  const manager = await login('0900000002');
  const coordinatorWeb = await login('0900000003');
  const coordinator = await login('0900000003', 'Vinacon2026', 'MOBILE');
  const qc = await login('0900000005');
  const leader = await login('0900000011', 'Vinacon2026', 'MOBILE');
  const area = await db.selectFrom('area')
    .select('id')
    .where('project_id', '=', String(projectId))
    .where('code', '=', 'K1')
    .executeTakeFirstOrThrow();
  const members = await q<ProjectMember[]>(manager, 'PROJECT_MEMBERS', { projectId });
  const coordinatorMember = members.body.find((member) => member.accountId === coordinator.accountId && member.role === 'COORDINATOR');
  expect(coordinatorMember).toBeDefined();
  expect((await cmd(manager, 'MEMBER_SET_AREAS', {
    memberId: coordinatorMember!.memberId,
    areaIds: [Number(area.id)],
  })).response.status).toBe(200);

  const workTypeWithBeforeId = await createWorkType(qc, manager, projectId, `TC25B-${suffix}`, 'Loại công việc kiểm chứng mốc trước thi công FR-25', true);
  const workTypeWithoutBeforeId = await createWorkType(qc, manager, projectId, `TC25N-${suffix}`, 'Loại công việc kiểm chứng bắt đầu FR-25', false);
  const crew = await db.selectFrom('project_crew as projectCrew')
    .innerJoin('crew', 'crew.id', 'projectCrew.crew_id')
    .innerJoin('crew_member as crewMember', (join) => join
      .onRef('crewMember.crew_id', '=', 'crew.id')
      .on('crewMember.role', '=', 'LEADER')
      .on('crewMember.valid_to', 'is', null))
    .select(['crew.id as id', 'crew.name as name'])
    .where('projectCrew.project_id', '=', String(projectId))
    .where('projectCrew.left_on', 'is', null)
    .where('crew.status', '=', 'ACTIVE')
    .where('crewMember.account_id', '=', String(leader.accountId))
    .executeTakeFirstOrThrow();

  return {
    projectId,
    areaId: Number(area.id),
    crewId: Number(crew.id),
    crewName: crew.name,
    manager,
    coordinatorWeb,
    coordinator,
    qc,
    leader,
    workTypeWithBeforeId,
    workTypeWithoutBeforeId,
  };
}

async function createWorkType(qc: Session, manager: Session, projectId: number, code: string, name: string, includeBefore: boolean): Promise<number> {
  const workType = await cmd<Created>(qc, 'WORK_TYPE_CREATE', { projectId, code, name });
  expect(workType.response.status).toBe(200);
  const draft = await cmd<Created>(qc, 'CATALOG_DRAFT_CREATE', { workTypeId: workType.body.id });
  expect(draft.response.status).toBe(200);
  const catalog = await cmd(qc, 'CATALOG_DRAFT_SAVE', {
    versionId: draft.body.id,
    changeNote: 'Chuẩn bị điều kiện bắt đầu có mục đích cho TC-25',
    checklistItems: [
      { group: 'SITE', content: 'Mặt bằng đã bàn giao sạch', isMandatory: true },
      { group: 'MATERIAL', content: 'Cấp phối đúng mác đã được chấp thuận', isMandatory: true },
      { group: 'LABOR', content: 'Đủ nhân lực Tổ thi công', isMandatory: true },
      { group: 'PREDECESSOR', content: 'Đã kiểm tra tim cốt từ việc trước', isMandatory: true },
      { group: 'DOCUMENT', content: 'Có bản vẽ thi công tại chỗ', isMandatory: true },
      { group: 'DOCUMENT', content: 'Sổ tay hướng dẫn phụ trợ', isMandatory: false },
      { group: 'SAFETY', content: 'Hố đào có rào chắn và biển báo', isMandatory: true },
    ],
    inspectionPoints: [
      ...(includeBefore ? [{ name: 'Kiểm cốt thép trước khi đổ bê tông', timing: 'BEFORE' as const, criteria: [{ content: 'Đúng khoảng cách thép', methodTolerance: '±5 mm' }] }] : []),
      { name: 'Kiểm tra bề mặt sau thi công', timing: 'AFTER' as const, criteria: [{ content: 'Bề mặt phẳng, không rỗ', methodTolerance: 'Thước 2m' }] },
    ],
  });
  expect(catalog.response.status).toBe(200);
  expect((await cmd(qc, 'CATALOG_SUBMIT', { versionId: draft.body.id })).response.status).toBe(200);
  expect((await cmd(manager, 'CATALOG_ISSUE', { versionId: draft.body.id })).response.status).toBe(200);
  return workType.body.id;
}

async function createTask(value: Setup, workTypeId: number, name: string, predecessorIds: number[]): Promise<number> {
  const result = await cmd<Created>(value.coordinatorWeb, 'TASK_CREATE', {
    projectId: value.projectId,
    areaId: value.areaId,
    workTypeId,
    name,
    plannedStartDate: '2026-11-02',
    dueDate: '2026-11-06',
    plannedQuantity: 4.2,
    unit: 'tấn',
    predecessorIds,
  });
  expect(result.response.status).toBe(200);
  return result.body.id;
}

async function assign(value: Setup, taskId: number): Promise<void> {
  expect((await cmd(value.coordinatorWeb, 'TASK_ASSIGN', { taskIds: [taskId], crewId: value.crewId })).response.status).toBe(200);
}

async function assignAndAccept(value: Setup, taskId: number): Promise<void> {
  await assign(value, taskId);
  expect((await cmd(value.leader, 'TASK_ACCEPT', { taskId })).response.status).toBe(200);
}

async function saveMandatoryChecklist(actor: Session, taskId: number, leaveNotPassItemId?: number): Promise<void> {
  const detail = await q<TaskDetailDto>(actor, 'TASK', { taskId });
  const saved = await cmd(actor, 'CHECKLIST_SAVE', {
    taskId,
    items: detail.body.checklist.filter((item) => item.isMandatory).map((item) => ({
      checklistItemId: item.itemId,
      result: item.itemId === leaveNotPassItemId ? 'NOT_PASS' as const : 'PASS' as const,
      ...(item.itemId === leaveNotPassItemId ? { note: 'Cần đối chiếu biên bản tại hiện trường' } : {}),
    })),
  });
  expect(saved.response.status).toBe(200);
}

