import type { QueryHandler } from './types';
import { db } from '../db/kysely';

export const ACCOUNT_OPTIONS: QueryHandler<'ACCOUNT_OPTIONS'> = async (_ctx, params) => {
  const q = params.q?.trim();
  const rows = await db
    .selectFrom('account')
    .select(['id', 'full_name', 'job_title'])
    .where('status', '=', 'ACTIVE')
    .$if(Boolean(q), (query) =>
      query.where((eb) =>
        eb.or([
          eb('full_name', 'ilike', `%${q ?? ''}%`),
          eb('job_title', 'ilike', `%${q ?? ''}%`),
          eb('phone', 'ilike', `%${q ?? ''}%`),
        ]),
      ),
    )
    .orderBy('full_name')
    .orderBy('id')
    .execute();
  return rows.map((row) => ({
    id: Number(row.id),
    fullName: row.full_name,
    jobTitle: row.job_title,
  }));
};
