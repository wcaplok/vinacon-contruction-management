import { ACCOUNT_STATUSES, LIST_VIEWS } from '@vinacon/shared';
import type { QueryHandler } from './types';
import { db } from '../db/kysely';
import { sql } from 'kysely';

export const ACCOUNTS: QueryHandler<'ACCOUNTS'> = async (_ctx, params) => {
  const pattern = params.q?.trim();
  const baseQuery = db.selectFrom('account')
    .$if(Boolean(pattern), (query) => query.where((eb) => eb.or([
      eb('full_name', 'ilike', `%${pattern ?? ''}%`),
      eb('phone', 'ilike', `%${pattern ?? ''}%`),
      eb('email', 'ilike', `%${pattern ?? ''}%`),
    ])))
    .$if(params.projectId !== undefined, (query) => query.where((eb) => eb.exists(
      eb.selectFrom('project_member as member')
        .select('member.id')
        .whereRef('member.account_id', '=', 'account.id')
        .where('member.project_id', '=', String(params.projectId)),
    )))
    .$if(params.isAdmin !== undefined, (query) => query.where('is_admin', '=', params.isAdmin!));

  const rowsQuery = baseQuery
    .select(['id', 'full_name', 'phone', 'email', 'job_title', 'is_admin', 'status', 'lock_reason'])
    .$if(Boolean(params.status), (query) => query.where('status', '=', params.status!))
    .$if(params.view === LIST_VIEWS[0], (query) => query.where('status', '=', ACCOUNT_STATUSES[0]))
    .$if(params.view === LIST_VIEWS[1], (query) => query.where('status', '=', ACCOUNT_STATUSES[1]))
    .$if(params.view === LIST_VIEWS[2], (query) => query.orderBy(sql<number>`case when status = ${sql.val(ACCOUNT_STATUSES[0])} then 0 else 1 end`, 'asc'))
    .$if(params.view !== undefined, (query) => query.orderBy('id', 'asc'))
    .$if(params.view === undefined, (query) => query.orderBy('created_at', 'desc').orderBy('id', 'desc'))
    .limit(params.pageSize)
    .offset((params.page - 1) * params.pageSize);
  const countQuery = baseQuery
    .select((eb) => eb.fn.countAll<number>().as('total'))
    .$if(Boolean(params.status), (query) => query.where('status', '=', params.status!))
    .$if(params.view === LIST_VIEWS[0], (query) => query.where('status', '=', ACCOUNT_STATUSES[0]))
    .$if(params.view === LIST_VIEWS[1], (query) => query.where('status', '=', ACCOUNT_STATUSES[1]));
  const statusCountsQuery = baseQuery
    .select(['status'])
    .select((eb) => eb.fn.countAll<number>().as('count'))
    .groupBy('status');

  const [rows, count, statusCounts] = await Promise.all([
    rowsQuery.execute(),
    countQuery.executeTakeFirstOrThrow(),
    statusCountsQuery.execute(),
  ]);
  const statusCount = (status: string) => Number(statusCounts.find((row) => row.status === status)?.count ?? 0);
  const open = statusCount(ACCOUNT_STATUSES[0]);
  const processed = statusCount(ACCOUNT_STATUSES[1]);

  return {
    items: rows.map((row) => ({
      id: Number(row.id),
      fullName: row.full_name,
      phone: row.phone,
      email: row.email,
      jobTitle: row.job_title,
      isAdmin: row.is_admin,
      status: row.status,
      lockReason: row.lock_reason,
    })),
    total: Number(count.total),
    viewCounts: { open, processed, total: open + processed },
  };
};
