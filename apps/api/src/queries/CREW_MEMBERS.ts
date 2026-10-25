import { sql } from 'kysely';
import { ApiError } from '../db/errors';
import { db } from '../db/kysely';
import type { QueryHandler } from './types';

export const CREW_MEMBERS: QueryHandler<'CREW_MEMBERS'> = async (_ctx, params) => {
  const crew = await db.selectFrom('crew')
    .select(['id', 'code', 'name'])
    .where('id', '=', String(params.crewId))
    .executeTakeFirst();
  if (!crew) throw new ApiError('NOT_FOUND', 'Không tìm thấy Tổ');

  const rows = await db.selectFrom('crew_member')
    .select([
      'id',
      'full_name',
      'role',
      'note',
      sql<string>`valid_from::text`.as('valid_from'),
      sql<string | null>`valid_to::text`.as('valid_to'),
    ])
    .where('crew_id', '=', crew.id)
    .$if(params.atDate !== undefined, (query) => query
      .where(sql.ref('valid_from'), '<=', sql<Date>`${params.atDate!}::date`)
      .where((eb) => eb.or([
        eb('valid_to', 'is', null),
        eb(sql.ref('valid_to'), '>=', sql<Date>`${params.atDate!}::date`),
      ])))
    .orderBy(sql`CASE WHEN role = 'LEADER' THEN 0 ELSE 1 END`)
    .orderBy(sql`CASE WHEN valid_to IS NULL THEN 0 ELSE 1 END`)
    .orderBy('id')
    .execute();

  return rows.map((row) => ({
    id: Number(row.id),
    fullName: row.full_name,
    role: row.role,
    note: row.note,
    validFrom: row.valid_from,
    validTo: row.valid_to,
    crewCode: crew.code,
    crewName: crew.name,
  }));
};
