import { Kysely, PostgresDialect } from 'kysely';
import { Pool } from 'pg';
import { config } from '../config';
import type { DB } from './types';
import { vinaconSchemaPlugin } from './vinacon-schema-plugin';

export const pool = new Pool({ connectionString: config.DATABASE_URL });

export const db = new Kysely<DB>({
  dialect: new PostgresDialect({ pool }),
  plugins: [vinaconSchemaPlugin],
});

export async function closeDatabase(): Promise<void> {
  await db.destroy();
}
