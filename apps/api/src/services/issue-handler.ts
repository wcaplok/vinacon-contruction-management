import { setAction, type Trx } from '../db/withAction';
import { notify } from './notify';

const noHandlerPermissionReason = 'Người xử lý không còn quyền trên Công việc';

export async function reassignForAccount(trx: Trx, accountId: number): Promise<number> {
  const issues = await trx
    .selectFrom('issue as issue')
    .innerJoin('task as task', 'task.id', 'issue.task_id')
    .leftJoin('crew_assignment as assignment', (join) => join.onRef('assignment.task_id', '=', 'task.id').on('assignment.revoked_at', 'is', null))
    .select([
      'issue.id as issueId',
      'issue.level as level',
      'issue.handler_id as handlerId',
      'task.project_id as projectId',
      'task.area_id as areaId',
      'task.id as taskId',
      'assignment.crew_id as crewId',
    ])
    .where('issue.handler_id', '=', String(accountId))
    .where('issue.status', '<>', 'CLOSED')
      .forUpdate('issue')
    .execute();

  let transferred = 0;
  for (const issue of issues) {
      const nextHandlerId = await handlerFor(trx, issue.level, Number(issue.projectId), Number(issue.areaId), issue.crewId === null ? null : Number(issue.crewId), accountId);
    if (nextHandlerId === null || nextHandlerId === Number(issue.handlerId)) continue;
    await setAction(trx, 'ISSUE_TRANSFER', noHandlerPermissionReason);
    await trx.updateTable('issue').set({ handler_id: nextHandlerId, handler_since: new Date() }).where('id', '=', issue.issueId).execute();
    await notify(trx, 'ISSUE_TRANSFERRED', { issueId: Number(issue.issueId) });
    transferred += 1;
  }
  return transferred;
}

async function handlerFor(
  trx: Trx,
  level: string,
  projectId: number,
  areaId: number,
  crewId: number | null,
  excludedAccountId: number,
): Promise<number | null> {
  if (level === 'CREW' && crewId !== null) {
    const leader = await trx
      .selectFrom('crew_member as member')
      .innerJoin('crew as crew', 'crew.id', 'member.crew_id')
      .innerJoin('project_crew as projectCrew', 'projectCrew.crew_id', 'crew.id')
      .innerJoin('account as account', 'account.id', 'member.account_id')
      .select('member.account_id as accountId')
      .where('member.crew_id', '=', String(crewId))
      .where('member.role', '=', 'LEADER')
      .where('member.valid_to', 'is', null)
      .where('crew.status', '=', 'ACTIVE')
      .where('projectCrew.project_id', '=', String(projectId))
      .where('projectCrew.left_on', 'is', null)
      .where('account.status', '=', 'ACTIVE')
      .where('account.id', '<>', String(excludedAccountId))
      .executeTakeFirst();
    if (leader) return Number(leader.accountId);
  }

  if (level !== 'PROJECT') {
    const coordinator = await trx
      .selectFrom('area_assignment as assignment')
      .innerJoin('project_member as member', 'member.id', 'assignment.member_id')
      .innerJoin('account as account', 'account.id', 'member.account_id')
      .select('member.account_id as accountId')
      .where('assignment.area_id', '=', String(areaId))
      .where('assignment.project_id', '=', String(projectId))
      .where('assignment.valid_to', 'is', null)
      .where('member.role', '=', 'COORDINATOR')
      .where('member.valid_to', 'is', null)
      .where('account.status', '=', 'ACTIVE')
      .where('account.id', '<>', String(excludedAccountId))
      .orderBy('assignment.valid_from')
      .orderBy('assignment.id')
      .executeTakeFirst();
    if (coordinator) return Number(coordinator.accountId);
  }

  const manager = await trx
    .selectFrom('project_member as member')
    .innerJoin('account as account', 'account.id', 'member.account_id')
    .select('member.account_id as accountId')
    .where('member.project_id', '=', String(projectId))
    .where('member.role', '=', 'PROJECT_MANAGER')
    .where('member.valid_to', 'is', null)
    .where('account.status', '=', 'ACTIVE')
    .where('account.id', '<>', String(excludedAccountId))
    .orderBy('member.valid_from')
    .orderBy('member.id')
    .executeTakeFirst();
  if (manager) return Number(manager.accountId);

  return null;
}
