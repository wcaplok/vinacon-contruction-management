import type { QueryHandler } from './types';
import { db } from '../db/kysely';

export const ACCOUNTS: QueryHandler<'ACCOUNTS'> = async (_ctx, params) => {
  const pattern = params.q?.trim();
  const rowsQuery = db
    .selectFrom('account')
    .select(['id', 'full_name', 'phone', 'email', 'job_title', 'is_admin', 'status', 'lock_reason'])
    .$if(Boolean(pattern), (query) =>
      query.where((eb) =>
        eb.or([
          eb('full_name', 'ilike', `%${pattern ?? ''}%`),
          eb('phone', 'ilike', `%${pattern ?? ''}%`),
          eb('email', 'ilike', `%${pattern ?? ''}%`),
        ]),
      ),
    )
    .$if(Boolean(params.status), (query) => query.where('status', '=', params.status!))
    .orderBy('created_at', 'desc')
    .orderBy('id', 'desc')
    .limit(params.pageSize)
    .offset((params.page - 1) * params.pageSize);
  const countQuery = db
    .selectFrom('account')
    .select((eb) => eb.fn.countAll<number>().as('total'))
    .$if(Boolean(pattern), (query) =>
      query.where((eb) =>
        eb.or([
          eb('full_name', 'ilike', `%${pattern ?? ''}%`),
          eb('phone', 'ilike', `%${pattern ?? ''}%`),
          eb('email', 'ilike', `%${pattern ?? ''}%`),
        ]),
      ),
    )
    .$if(Boolean(params.status), (query) => query.where('status', '=', params.status!));

  const [rows, count] = await Promise.all([rowsQuery.execute(), countQuery.executeTakeFirstOrThrow()]);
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
  };
};
