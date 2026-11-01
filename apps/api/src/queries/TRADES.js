import { db } from '../db/kysely';
export const TRADES = async () => {
    const rows = await db.selectFrom('trade').select(['id', 'name']).orderBy('name').execute();
    return rows.map((row) => ({ id: Number(row.id), name: row.name }));
};
