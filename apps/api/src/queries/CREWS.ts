import { sql } from 'kysely';
import { CREW_STATUSES, LIST_VIEWS } from '@vinacon/shared';
import type { QueryHandler } from './types';
import { db } from '../db/kysely';

export const CREWS: QueryHandler<'CREWS'> = async (_ctx, params) => {
  const q = params.q?.trim();
  const projectFilterId = params.projectId === undefined ? null : String(params.projectId);

  const baseQuery = db
    .selectFrom('crew as crew')
    .innerJoin('trade as trade', 'trade.id', 'crew.trade_id')
    .leftJoin('crew_member as leader', (join) =>
      join.onRef('leader.crew_id', '=', 'crew.id').on('leader.role', '=', 'LEADER').on('leader.valid_to', 'is', null),
    )
    .$if(Boolean(q), (query) =>
      query.where((eb) =>
        eb.or([
          eb('crew.code', 'ilike', `%${q ?? ''}%`),
          eb('crew.name', 'ilike', `%${q ?? ''}%`),
          eb('leader.full_name', 'ilike', `%${q ?? ''}%`),
        ]),
      ),
    )
    .$if(params.tradeId !== undefined, (query) => query.where('crew.trade_id', '=', params.tradeId!))
    .$if(projectFilterId !== null, (query) =>
      query.where((eb) =>
        eb.exists(
          eb.selectFrom('project_crew as membership')
            .select('membership.id')
            .whereRef('membership.crew_id', '=', 'crew.id')
            .where('membership.project_id', '=', projectFilterId!)
            .where('membership.left_on', 'is', null),
        ),
      ),
    );

  const rowsQuery = baseQuery.select([
      'crew.id',
      'crew.code',
      'crew.name',
      'crew.trade_id',
      'trade.name as trade_name',
      'crew.status',
      'crew.note',
      'leader.account_id as leader_account_id',
      'leader.full_name as leader_name',
      sql<number>`(SELECT count(*)::int FROM vinacon.crew_member member WHERE member.crew_id = crew.id AND member.valid_to IS NULL)`.as('member_count'),
      sql<string[]>`COALESCE((
        SELECT array_agg(project.code ORDER BY project.code)
        FROM vinacon.project_crew project_crew
        INNER JOIN vinacon.project project ON project.id = project_crew.project_id
        WHERE project_crew.crew_id = crew.id AND project_crew.left_on IS NULL
      ), ARRAY[]::text[])`.as('project_codes'),
    ])
    .$if(params.status !== undefined, (query) => query.where('crew.status', '=', params.status!))
    .$if(params.view === LIST_VIEWS[0], (query) => query.where('crew.status', '=', CREW_STATUSES[0]))
    .$if(params.view === LIST_VIEWS[1], (query) => query.where('crew.status', '=', CREW_STATUSES[1]));

  const countQuery = baseQuery
    .select((eb) => eb.fn.countAll<number>().as('total'))
    .$if(params.status !== undefined, (query) => query.where('crew.status', '=', params.status!))
    .$if(params.view === LIST_VIEWS[0], (query) => query.where('crew.status', '=', CREW_STATUSES[0]))
    .$if(params.view === LIST_VIEWS[1], (query) => query.where('crew.status', '=', CREW_STATUSES[1]));
  const statusCountsQuery = baseQuery.select(['crew.status'])
    .select((eb) => eb.fn.countAll<number>().as('count'))
    .groupBy('crew.status');

  const [rows, count, statusCounts] = await Promise.all([
    rowsQuery
      .$if(params.view === LIST_VIEWS[2], (query) => query.orderBy(sql<number>`case when ${sql.ref('crew.status')} = ${sql.val(CREW_STATUSES[0])} then 0 else 1 end`, 'asc'))
      .$if(params.view !== undefined, (query) => query.orderBy('crew.code', 'asc').orderBy('crew.id', 'asc'))
      .$if(params.view === undefined, (query) => query.orderBy('crew.created_at', 'desc').orderBy('crew.id', 'desc'))
      .limit(params.pageSize).offset((params.page - 1) * params.pageSize).execute(),
    countQuery.executeTakeFirstOrThrow(),
    statusCountsQuery.execute(),
  ]);
  const statusCount = (status: string) => Number(statusCounts.find((row) => row.status === status)?.count ?? 0);
  const open = statusCount(CREW_STATUSES[0]);
  const processed = statusCount(CREW_STATUSES[1]);

  return {
    items: rows.map((row) => ({
      id: Number(row.id),
      code: row.code,
      name: row.name,
      tradeId: Number(row.trade_id),
      tradeName: row.trade_name,
      status: row.status,
      note: row.note,
      leaderAccountId: row.leader_account_id === null ? null : Number(row.leader_account_id),
      leaderName: row.leader_name,
      memberCount: row.member_count,
      projectCodes: row.project_codes,
    })),
    total: Number(count.total),
    viewCounts: { open, processed, total: open + processed },
  };
};
