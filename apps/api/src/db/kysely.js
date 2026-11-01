import { Kysely, PostgresDialect } from 'kysely';
import { Pool } from 'pg';
import { config } from '../config';
export const pool = new Pool({ connectionString: config.DATABASE_URL });
export const db = new Kysely({
    dialect: new PostgresDialect({ pool }),
});
export async function closeDatabase() {
    await db.destroy();
}
