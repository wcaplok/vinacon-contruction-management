import { beforeAll, describe, expect, it } from 'vitest';
import { db } from '../db/kysely';
import { withAction } from '../db/withAction';
import { escalateIssues, remindIssueConfirm } from '../jobs/escalate-issues';
import { cmd, login, q, useTestDatabase, type Session } from './helpers';

useTestDatabase();

interface Created {
  ok: true;
  id: number;
}

interface NotificationFeed {
  items: Array<{
    id: number;
    projectId: number | null;
    projectName: string | null;
    content: string;
    objectType: string;
    objectId: number;
    createdAt: string;
    readAt: string | null;
    target: { screen: string; params: Record<string, string | number> } | null;
  }>;
  total: number;
  unreadCount: number;
  page: number;
  pageSize: number;
}

interface Setup {
  projectId: number;
  areaId: number;
  crewId: number;
  manager: Session;
  coordinator: Session;
  leader: Session;
  qc: Session;
  workTypeId: number;
}

let setup: Setup;

describe('TC-32: Nhắc và chuyển cấp vướng mắc quá hạn (FR-32)', () => {
  beforeAll(async () => {
    setup = await prepare(String(Date.now()));
  });

  it('tự chuyển cấp từng nấc, nhắc quá hạn và nhắc người ghi nhận không lặp mỗi chu kỳ', async () => {
    const taskId = await createRunningTask('TC-32 chuyển cấp');
    const created = await cmd<Created>(setup.leader, 'ISSUE_CREATE', {
      taskId,
      category: 'MATERIAL',
      level: 'CREW',
      content: 'Vật liệu chưa được cấp theo kế hoạch',
      isBlocking: true,
    });
    expect(created.response.status).toBe(200);
    const issueId = created.body.id;

    const firstNow = new Date(Date.now() + 1000);
    await backdateHandlerSince(issueId, new Date(firstNow.getTime() - 65 * 60_000));
    expect(await escalateIssues(firstNow)).toBe(1);

    let issue = await readIssue(issueId);
    expect(issue).toMatchObject({ status: 'NEW', level: 'COORDINATION', escalationCount: 1 });
    expect(Number(issue.handlerId)).toBe(setup.coordinator.accountId);
    expect(asDate(issue.handlerSince).getTime()).toBeGreaterThan(firstNow.getTime() - 65 * 60_000);
      const issueDetail = await q<{ handlerSince: string; level: string; escalationCount: number }>(setup.coordinator, 'ISSUE', { issueId });
      const issueList = await q<{ items: Array<{ id: number; handlerSince: string }> }>(setup.coordinator, 'ISSUES', {
        projectId: setup.projectId,
        page: 1,
        pageSize: 20,
      });
      expect(issueDetail.body).toMatchObject({ level: 'COORDINATION', escalationCount: 1 });
      expect(Date.parse(issueDetail.body.handlerSince)).toBe(asDate(issue.handlerSince).getTime());
      expect(Date.parse(issueList.body.items.find((item) => item.id === issueId)!.handlerSince)).toBe(asDate(issue.handlerSince).getTime());

    const audit = await db.selectFrom('audit_log')
      .select(['actor_role as actorRole', 'action', 'reason'])
      .where('object_type', '=', 'issue')
      .where('object_id', '=', String(issueId))
      .where('action', '=', 'ISSUE_AUTO_ESCALATE')
      .execute();
    expect(audit).toContainEqual(expect.objectContaining({
      actorRole: 'SYSTEM',
      action: 'ISSUE_AUTO_ESCALATE',
      reason: 'Quá thời gian xử lý',
    }));
    expect(await issueNotifications(issueId, 'ISSUE_ESCALATED')).toEqual(expect.arrayContaining([
      expect.objectContaining({ recipientId: setup.leader.accountId, content: expect.stringContaining('cấp Điều phối') }),
      expect.objectContaining({ recipientId: setup.coordinator.accountId, content: expect.stringContaining('cấp Điều phối') }),
    ]));

    const feed = await q<NotificationFeed>(setup.leader, 'NOTIFICATIONS', { page: 1, pageSize: 20 });
    const escalationNotification = feed.body.items.find((item) => item.objectId === issueId
      && item.content.includes('chuyển sang cấp Điều phối'));
    if (!escalationNotification) throw new Error('Thiếu thông báo chuyển cấp trong danh sách của người xử lý cũ');
    expect(escalationNotification).toMatchObject({
      projectId: setup.projectId,
      objectType: 'issue',
      target: { screen: 'MH-M10', params: { projectId: setup.projectId, issueId } },
    });
    expect(escalationNotification?.projectName).toBeTruthy();
    const otherUserRead = await cmd(setup.coordinator, 'NOTIFICATION_MARK_READ', {
      notificationId: escalationNotification.id,
    });
    expect(otherUserRead.response.status).toBe(404);
    expect((await cmd(setup.leader, 'NOTIFICATION_MARK_READ', {
      notificationId: escalationNotification.id,
    })).response.status).toBe(200);
    const feedAfterRead = await q<NotificationFeed>(setup.leader, 'NOTIFICATIONS', { page: 1, pageSize: 20 });
    expect(feedAfterRead.body.items.find((item) => item.id === escalationNotification.id)?.readAt).not.toBeNull();
    expect(feedAfterRead.body.unreadCount).toBe(feed.body.unreadCount - 1);

    expect(await escalateIssues(firstNow)).toBe(0);
    expect((await readIssue(issueId)).level).toBe('COORDINATION');
    expect(await issueNotifications(issueId, 'ISSUE_ESCALATED')).toHaveLength(2);

    expect((await cmd(setup.coordinator, 'ISSUE_ACCEPT', { issueId })).response.status).toBe(200);
    const secondNow = new Date(firstNow.getTime() + 5 * 60_000);
    await backdateHandlerSince(issueId, new Date(secondNow.getTime() - 65 * 60_000));
    expect(await escalateIssues(secondNow)).toBe(1);
    issue = await readIssue(issueId);
    expect(issue).toMatchObject({ status: 'IN_PROGRESS', level: 'PROJECT', escalationCount: 2 });
    expect(Number(issue.handlerId)).toBe(setup.manager.accountId);
    expect(await issueNotifications(issueId, 'ISSUE_ESCALATED')).toHaveLength(4);

    const overdueNow = new Date(secondNow.getTime() + 5 * 60_000);
    await backdateHandlerSince(issueId, new Date(overdueNow.getTime() - 65 * 60_000));
    expect(await escalateIssues(overdueNow)).toBe(1);
    expect(await issueNotifications(issueId, 'ISSUE_OVERDUE')).toEqual([
      expect.objectContaining({ recipientId: setup.manager.accountId, createdAt: overdueNow }),
    ]);
    expect(await escalateIssues(overdueNow)).toBe(0);
    expect(await issueNotifications(issueId, 'ISSUE_OVERDUE')).toHaveLength(1);
    expect(await escalateIssues(new Date(overdueNow.getTime() + 60 * 60_000 + 1))).toBe(1);
    expect(await issueNotifications(issueId, 'ISSUE_OVERDUE')).toHaveLength(2);

    const resolvedTaskId = await createRunningTask('TC-32 chờ xác nhận');
    const resolvedIssue = await cmd<Created>(setup.leader, 'ISSUE_CREATE', {
      taskId: resolvedTaskId,
      category: 'SITE',
      level: 'COORDINATION',
      content: 'Lối đi cần được sắp xếp lại',
      isBlocking: false,
    });
    expect(resolvedIssue.response.status).toBe(200);
    expect((await cmd(setup.coordinator, 'ISSUE_ACCEPT', { issueId: resolvedIssue.body.id })).response.status).toBe(200);
    expect((await cmd(setup.coordinator, 'ISSUE_RESOLVE', {
      issueId: resolvedIssue.body.id,
      resolution: 'Đã sắp xếp lại lối đi.',
    })).response.status).toBe(200);

    const reminderNow = new Date(Date.now() + 1000);
    const resolvedAt = new Date(reminderNow.getTime() - 65 * 60_000);
    await backdateResolvedAt(resolvedIssue.body.id, resolvedAt);
    expect(await remindIssueConfirm(reminderNow)).toBe(1);
    expect(await issueNotifications(resolvedIssue.body.id, 'ISSUE_CONFIRM_OVERDUE')).toEqual([
      expect.objectContaining({ recipientId: setup.leader.accountId, createdAt: reminderNow }),
    ]);
    expect(await remindIssueConfirm(reminderNow)).toBe(0);
    expect(await issueNotifications(resolvedIssue.body.id, 'ISSUE_CONFIRM_OVERDUE')).toHaveLength(1);
    expect(await remindIssueConfirm(new Date(reminderNow.getTime() + 60 * 60_000 + 1))).toBe(1);
    expect(await issueNotifications(resolvedIssue.body.id, 'ISSUE_CONFIRM_OVERDUE')).toHaveLength(2);
  });
});

async function prepare(suffix: string): Promise<Setup> {
  const projectId = 1;
  const manager = await login('0900000002');
  const coordinator = await login('0900000003');
  const qc = await login('0900000005');
  const leader = await login('0900000011', 'Vinacon2026', 'MOBILE');
  const area = await db.selectFrom('area').select('id')
    .where('project_id', '=', String(projectId)).where('code', '=', 'K1').executeTakeFirstOrThrow();
  const thresholdUpdate = await cmd(manager, 'THRESHOLD_UPDATE', {
    projectId,
    acceptanceWaitHours: 24,
    dueSoonDays: 2,
    issueResolveHours: 1,
    reviewWaitHours: 24,
    inspectionWaitHours: 24,
    consecutiveFailLimit: 3,
    staleProgressDays: 2,
  });
  expect(thresholdUpdate.response.status).toBe(200);

  const workType = await cmd<Created>(qc, 'WORK_TYPE_CREATE', {
    projectId,
    code: `TC32-${suffix}`,
    name: 'Loại công việc kiểm chứng chuyển cấp vướng mắc',
  });
  expect(workType.response.status).toBe(200);
  const draft = await cmd<Created>(qc, 'CATALOG_DRAFT_CREATE', { workTypeId: workType.body.id });
  expect(draft.response.status).toBe(200);
  expect((await cmd(qc, 'CATALOG_DRAFT_SAVE', {
    versionId: draft.body.id,
    changeNote: 'Chuẩn bị dữ liệu có mục đích cho TC-32',
    checklistItems: [{ group: 'MATERIAL', content: 'Vật liệu đúng quy cách', isMandatory: true }],
    inspectionPoints: [{ name: 'Kiểm tra sau thi công', timing: 'AFTER', criteria: [{ content: 'Đúng kích thước' }] }],
  })).response.status).toBe(200);
  expect((await cmd(qc, 'CATALOG_SUBMIT', { versionId: draft.body.id })).response.status).toBe(200);
  expect((await cmd(manager, 'CATALOG_ISSUE', { versionId: draft.body.id })).response.status).toBe(200);

  const crew = await db.selectFrom('project_crew as projectCrew')
    .innerJoin('crew', 'crew.id', 'projectCrew.crew_id')
    .innerJoin('crew_member as member', (join) => join.onRef('member.crew_id', '=', 'crew.id')
      .on('member.role', '=', 'LEADER').on('member.valid_to', 'is', null))
    .select('crew.id as id')
    .where('projectCrew.project_id', '=', String(projectId))
    .where('projectCrew.left_on', 'is', null)
    .where('crew.status', '=', 'ACTIVE')
    .where('member.account_id', '=', String(leader.accountId))
    .executeTakeFirstOrThrow();

  return {
    projectId,
    areaId: Number(area.id),
    crewId: Number(crew.id),
    manager,
    coordinator,
    leader,
    qc,
    workTypeId: workType.body.id,
  };
}

async function createRunningTask(name: string): Promise<number> {
  const created = await cmd<Created>(setup.coordinator, 'TASK_CREATE', {
    projectId: setup.projectId,
    areaId: setup.areaId,
    workTypeId: setup.workTypeId,
    name,
    plannedStartDate: '2026-11-02',
    dueDate: '2026-11-06',
    predecessorIds: [],
  });
  expect(created.response.status).toBe(200);
  const taskId = created.body.id;
  expect((await cmd(setup.coordinator, 'TASK_ASSIGN', { taskIds: [taskId], crewId: setup.crewId })).response.status).toBe(200);
  expect((await cmd(setup.leader, 'TASK_ACCEPT', { taskId })).response.status).toBe(200);
  const detail = await q<{ checklist: Array<{ itemId: number; isMandatory: boolean }> }>(setup.leader, 'TASK', { taskId });
  const checklist = detail.body.checklist;
  expect((await cmd(setup.leader, 'CHECKLIST_SAVE', {
    taskId,
    items: checklist.filter((item) => item.isMandatory).map((item) => ({ checklistItemId: item.itemId, result: 'PASS' })),
  })).response.status).toBe(200);
  expect((await cmd(setup.leader, 'TASK_START', { taskId })).response.status).toBe(200);
  return taskId;
}

async function backdateHandlerSince(issueId: number, handlerSince: Date): Promise<void> {
  await withAction({ accountId: null, actingRole: 'SYSTEM' }, 'TC32_FIXTURE_TIME', async (trx) => {
    await trx.updateTable('issue').set({ handler_since: handlerSince }).where('id', '=', String(issueId)).execute();
  });
}

async function backdateResolvedAt(issueId: number, resolvedAt: Date): Promise<void> {
  await withAction({ accountId: null, actingRole: 'SYSTEM' }, 'TC32_FIXTURE_TIME', async (trx) => {
    await trx.updateTable('issue').set({ resolved_at: resolvedAt }).where('id', '=', String(issueId)).execute();
  });
}

async function readIssue(issueId: number) {
  return db.selectFrom('issue')
    .select(['status', 'level', 'handler_id as handlerId', 'handler_since as handlerSince', 'escalation_count as escalationCount'])
    .where('id', '=', String(issueId))
    .executeTakeFirstOrThrow();
}

async function issueNotifications(issueId: number, eventCode: 'ISSUE_ESCALATED' | 'ISSUE_OVERDUE' | 'ISSUE_CONFIRM_OVERDUE') {
  const rows = await db.selectFrom('notification')
    .select(['recipient_id as recipientId', 'content', 'created_at as createdAt'])
    .where('event_code', '=', eventCode)
    .where('object_type', '=', 'issue')
    .where('object_id', '=', String(issueId))
    .orderBy('created_at', 'asc')
    .execute();
  return rows.map((row) => ({ ...row, recipientId: Number(row.recipientId) }));
}

function asDate(value: Date | string): Date {
  return value instanceof Date ? value : new Date(value);
}
