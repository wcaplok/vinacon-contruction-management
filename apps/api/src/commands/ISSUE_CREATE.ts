import { TASK_STATUS_LABEL, type IssueLevel } from '@vinacon/shared';
import { requireContext, actionContext } from '../authz/authorize';
import { ApiError } from '../db/errors';
import { db } from '../db/kysely';
import { withAction, type Trx } from '../db/withAction';
import { handlerForTaskLevel } from '../services/issue-handler';
import { notify } from '../services/notify';
import { runOffline } from '../services/offline';
import type { RequestCtx } from '../authz/context';
import type { CommandHandler } from './types';

type IssueInput = Parameters<CommandHandler<'ISSUE_CREATE'>>[1];

export const ISSUE_CREATE: CommandHandler<'ISSUE_CREATE'> = async (rawCtx, input) => {
  const ctx = requireContext(rawCtx);

  const clientUuid = input.clientUuid;
  if (clientUuid !== undefined) {
    return runOffline(ctx, 'ISSUE_CREATE', {
      input,
      action: 'ISSUE_CREATE',
      duplicateConstraint: 'uq_issue_client',
      isDuplicate: (trx) => findIssue(trx, clientUuid),
      findDuplicate: () => findIssue(db, clientUuid),
      canApply: async (trx) => {
          const task = await trx.selectFrom('task')
            .select(['id', 'status'])
            .where('id', '=', String(input.taskId))
            .forUpdate()
            .executeTakeFirst();
        if (!task) throw new ApiError('NOT_FOUND', 'Không tìm thấy Công việc');
          if (task.status === 'CANCELLED') return { ok: false, reason: 'Công việc đã bị hủy' };
          if (task.status === 'COMPLETED') {
            return { ok: false, reason: `Công việc đã chuyển sang ${TASK_STATUS_LABEL.COMPLETED}` };
          }
        return { ok: true };
      },
      store: (trx, applied) => createIssue(trx, input, ctx, applied),
      apply: async () => undefined,
      notApplied: async (trx, _id, reason) => {
        await notify(trx, 'SYNC_NOT_APPLIED', {
          taskId: input.taskId,
          actorAccountId: ctx.accountId,
          kindLabel: 'Ghi vướng mắc',
          deviceTime: input.deviceTime,
          reason,
        });
      },
    });
  }

  const id = await withAction(
    actionContext(ctx),
    'ISSUE_CREATE',
    (trx) => createIssue(trx, input, ctx, true),
    { deviceTime: input.deviceTime ?? null },
  );
  return { ok: true, id };
};

async function createIssue(
  trx: Trx,
  input: IssueInput,
  ctx: RequestCtx,
  applied: boolean,
): Promise<number> {
  const task = await trx.selectFrom('task')
    .select(['id', 'project_id as projectId', 'area_id as areaId', 'catalog_version_id as versionId', 'status'])
    .where('id', '=', String(input.taskId))
    .forUpdate()
    .executeTakeFirst();
  if (!task) throw new ApiError('NOT_FOUND', 'Không tìm thấy Công việc');
  if (!input.clientUuid && (task.status === 'COMPLETED' || task.status === 'CANCELLED')) {
    throw new ApiError('RULE', 'Không ghi vướng mắc cho Công việc đã Hoàn tất hoặc Đã hủy', { rule: 'FR-29' });
  }

  if (input.checklistItemId !== undefined) {
    const checklist = await trx.selectFrom('checklist_item')
      .select('id')
      .where('id', '=', String(input.checklistItemId))
      .where('version_id', '=', task.versionId)
      .executeTakeFirst();
    if (!checklist) throw new ApiError('RULE', 'Mục checklist không thuộc danh mục của Công việc', { rule: 'FR-29' });
  }
  if (input.inspectionId !== undefined) {
    const inspection = await trx.selectFrom('inspection')
      .select(['id', 'conclusion'])
      .where('id', '=', String(input.inspectionId))
      .where('task_id', '=', String(task.id))
      .executeTakeFirst();
    if (!inspection) throw new ApiError('RULE', 'Lần kiểm không thuộc Công việc này', { rule: 'FR-29' });
    if (inspection.conclusion !== 'FAIL') {
      throw new ApiError('RULE', 'Chỉ gắn vướng mắc với lần kiểm Không đạt', { rule: 'FR-29' });
    }
  }

  const assignment = await trx.selectFrom('crew_assignment as assignment')
    .innerJoin('crew as crew', 'crew.id', 'assignment.crew_id')
    .innerJoin('project_crew as projectCrew', (join) => join
      .onRef('projectCrew.crew_id', '=', 'assignment.crew_id')
      .on('projectCrew.project_id', '=', task.projectId)
      .on('projectCrew.left_on', 'is', null))
    .select('assignment.crew_id as crewId')
    .where('assignment.task_id', '=', String(task.id))
    .where('assignment.revoked_at', 'is', null)
    .where('crew.status', '=', 'ACTIVE')
    .executeTakeFirst();
  const crewId = assignment ? Number(assignment.crewId) : null;

  let level: IssueLevel = input.level ?? 'COORDINATION';
  if (input.clientUuid && (ctx.lockedSync || !await reporterStillHasTaskRights(trx, ctx.accountId, ctx.actingRole, Number(task.id), crewId))) {
    level = 'COORDINATION';
  }
  if (level === 'CREW' && crewId === null) {
    if (input.clientUuid) level = 'COORDINATION';
    else throw new ApiError('RULE', 'Công việc Chưa phân tổ không chọn được cấp Trong Tổ', { rule: 'FR-29' });
  }

  const handlerId = await handlerForTaskLevel(trx, level, Number(task.projectId), Number(task.areaId), crewId);
  if (handlerId === null) throw new ApiError('RULE', 'Dự án chưa có người xử lý hợp lệ', { rule: 'FR-29' });

  const issue = await trx.insertInto('issue').values({
    task_id: String(task.id),
    crew_id: crewId === null ? null : String(crewId),
    category: input.category,
    level,
    content: input.content.trim(),
    is_blocking: input.isBlocking,
    checklist_item_id: input.checklistItemId === undefined ? null : String(input.checklistItemId),
    inspection_id: input.inspectionId === undefined ? null : String(input.inspectionId),
    reporter_id: String(ctx.accountId),
    handler_id: String(handlerId),
    recorded_at: input.deviceTime ?? new Date(),
    client_uuid: input.clientUuid ?? null,
  }).returning('id').executeTakeFirstOrThrow();
  const issueId = Number(issue.id);

  if (applied) await notify(trx, 'ISSUE_NEW', { issueId });
  return issueId;
}

async function reporterStillHasTaskRights(
  trx: Trx,
  accountId: number,
  role: string | undefined,
  taskId: number,
  crewId: number | null,
): Promise<boolean> {
  if (role === 'CREW_LEADER') {
    if (crewId === null) return false;
    const leader = await trx.selectFrom('crew_member')
      .select('id')
      .where('crew_id', '=', String(crewId))
      .where('account_id', '=', String(accountId))
      .where('role', '=', 'LEADER')
      .where('valid_to', 'is', null)
      .executeTakeFirst();
    return Boolean(leader);
  }
    if (role === 'QC') {
      const member = await trx.selectFrom('project_member as member')
        .innerJoin('task as task', 'task.project_id', 'member.project_id')
        .select('member.id')
        .where('task.id', '=', String(taskId))
        .where('member.account_id', '=', String(accountId))
        .where('member.role', '=', 'QC')
        .where('member.valid_from', '<=', new Date())
        .where('member.valid_to', 'is', null)
        .executeTakeFirst();
      return Boolean(member);
    }
  return false;
}

async function findIssue(executor: Pick<Trx, 'selectFrom'>, clientUuid: string): Promise<number | null> {
  const row = await executor.selectFrom('issue')
    .select('id')
    .where('client_uuid', '=', clientUuid)
    .executeTakeFirst();
  return row ? Number(row.id) : null;
}

