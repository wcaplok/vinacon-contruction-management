import type { QueryHandler } from './types';
import { db } from '../db/kysely';
import { ApiError } from '../db/errors';

export const ACCOUNT_HOLDINGS: QueryHandler<'ACCOUNT_HOLDINGS'> = async (_ctx, params) => {
  const account = await db.selectFrom('account').select('id').where('id', '=', String(params.accountId)).executeTakeFirst();
  if (!account) throw new ApiError('NOT_FOUND', 'Không tìm thấy tài khoản');

  const [leaders, memberships, projectHistory, openIssues] = await Promise.all([
    db
      .selectFrom('crew_member as member')
      .innerJoin('crew as crew', 'crew.id', 'member.crew_id')
      .select(['crew.id as crewId', 'crew.code as code', 'crew.name as name'])
      .where('member.account_id', '=', String(params.accountId))
      .where('member.role', '=', 'LEADER')
      .where('member.valid_to', 'is', null)
      .execute(),
    db
      .selectFrom('project_member as member')
      .innerJoin('project as project', 'project.id', 'member.project_id')
      .select(['project.id as projectId', 'project.code as projectCode', 'project.name as projectName', 'member.role as role'])
      .where('member.account_id', '=', String(params.accountId))
      .where('member.valid_to', 'is', null)
      .execute(),
    db
      .selectFrom('project_member as member')
      .innerJoin('project as project', 'project.id', 'member.project_id')
      .select([
        'member.id as memberId',
        'project.id as projectId',
        'project.code as projectCode',
        'project.name as projectName',
        'member.role as role',
        'member.valid_from as validFrom',
        'member.valid_to as validTo',
      ])
      .where('member.account_id', '=', String(params.accountId))
      .orderBy('project.code')
      .orderBy('member.valid_from')
      .orderBy('member.id')
      .execute(),
    db
      .selectFrom('issue as issue')
      .innerJoin('task as task', 'task.id', 'issue.task_id')
      .innerJoin('project as project', 'project.id', 'task.project_id')
      .select([
        'project.id as projectId',
        'project.code as projectCode',
        'project.name as projectName',
        (eb) => eb.fn.countAll<number>().as('count'),
      ])
      .where('issue.handler_id', '=', String(params.accountId))
      .where('issue.status', '<>', 'CLOSED')
      .groupBy(['project.id', 'project.code', 'project.name'])
      .execute(),
  ]);

  return {
    leaderOf: leaders.map((row) => ({ crewId: Number(row.crewId), code: row.code, name: row.name })),
    memberships: memberships.map((row) => ({
      projectId: Number(row.projectId),
      projectCode: row.projectCode,
      projectName: row.projectName,
      role: row.role,
    })),
    projectHistory: projectHistory.map((row) => ({
      memberId: Number(row.memberId),
      projectId: Number(row.projectId),
      projectCode: row.projectCode,
      projectName: row.projectName,
      role: row.role,
      validFrom: formatDate(row.validFrom),
      validTo: row.validTo === null ? null : formatDate(row.validTo),
    })),
    openIssues: openIssues.map((row) => ({
      projectId: Number(row.projectId),
      projectCode: row.projectCode,
      projectName: row.projectName,
      count: Number(row.count),
    })),
  };
};

function formatDate(value: Date | string): string {
  return value instanceof Date ? value.toISOString().slice(0, 10) : value.slice(0, 10);
}
