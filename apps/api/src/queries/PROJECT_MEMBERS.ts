import type { QueryHandler } from './types';
import { ApiError } from '../db/errors';
import { db } from '../db/kysely';

export const PROJECT_MEMBERS: QueryHandler<'PROJECT_MEMBERS'> = async (ctx, params) => {
  const project = await db.selectFrom('project').select('id').where('id', '=', String(params.projectId)).executeTakeFirst();
  if (!project) throw new ApiError('NOT_FOUND', 'Không tìm thấy dự án');

  const members = await db
    .selectFrom('project_member as member')
    .innerJoin('account as account', 'account.id', 'member.account_id')
    .select([
      'member.id as memberId',
      'member.account_id as accountId',
      'account.full_name as fullName',
      'account.phone as phone',
      'member.role as role',
      'member.valid_from as validFrom',
      'member.valid_to as validTo',
    ])
    .where('member.project_id', '=', project.id)
    .$if(!params.includeEnded, (query) => query.where('member.valid_to', 'is', null))
    .orderBy('member.valid_from')
    .orderBy('member.id')
    .execute();
  if (members.length === 0) return [];

  const assignments = await db
    .selectFrom('area_assignment')
    .select(['member_id as memberId', 'area_id as areaId'])
    .where('project_id', '=', project.id)
    .where('valid_to', 'is', null)
    .where('member_id', 'in', members.map((member) => member.memberId))
    .orderBy('area_id')
    .execute();
  const areasByMember = new Map<string, number[]>();
  for (const assignment of assignments) {
    const memberId = String(assignment.memberId);
    const areaIds = areasByMember.get(memberId) ?? [];
    areaIds.push(Number(assignment.areaId));
    areasByMember.set(memberId, areaIds);
  }

  return members.map((member) => ({
    memberId: Number(member.memberId),
    accountId: Number(member.accountId),
    fullName: member.fullName,
    phone: ctx.isAdmin || member.validTo === null ? member.phone : null,
    role: member.role,
    areaIds: areasByMember.get(String(member.memberId)) ?? [],
    validFrom: member.validFrom.toISOString(),
    validTo: member.validTo?.toISOString() ?? null,
  }));
};
