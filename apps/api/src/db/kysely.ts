import { AsyncLocalStorage } from 'node:async_hooks';
import { Kysely, PostgresDialect, sql } from 'kysely';
import { Pool } from 'pg';
import { config } from '../config';
import type { DB } from './types';
import { vinaconSchemaPlugin } from './vinacon-schema-plugin';

const requestDatabase = new AsyncLocalStorage<Kysely<DB>>();
const isCloudflareWorker = process.env.VINACON_CLOUDFLARE_WORKER === 'true';
let defaultDb: Kysely<DB> | undefined;

/**
 * Worker calls use a fresh Kysely/pg pool per invocation. Hyperdrive owns the reusable upstream
 * PostgreSQL pool; a pg pool held globally by a Worker can retain clients across request contexts.
 */
export const db = new Proxy({} as Kysely<DB>, {
  get(_target, property) {
    const requestDb = requestDatabase.getStore();
    if (!requestDb && isCloudflareWorker) {
      throw new Error('Truy vấn CSDL trên Cloudflare phải nằm trong phạm vi request');
    }
    const activeDb = requestDb ?? getDefaultDatabase();
    const value: unknown = Reflect.get(activeDb, property, activeDb);
    return typeof value === 'function' ? value.bind(activeDb) : value;
  },
});

export async function closeDatabase(): Promise<void> {
  await defaultDb?.destroy();
}

/**
 * Run a query handler with the application schema active for the complete
 * Hyperdrive transaction. Stored SQL functions and views use unqualified
 * relations, while Hyperdrive resets session state between transactions.
 */
export async function withVinaconSearchPath<T>(run: () => Promise<T>): Promise<T> {
  const activeDb = requestDatabase.getStore() ?? getDefaultDatabase();
  return activeDb.transaction().execute(async (transaction) => {
    await sql`SET LOCAL search_path TO vinacon`.execute(transaction);
    return requestDatabase.run(transaction, run);
  });
}

export async function withRequestDatabase<T>(connectionString: string, run: () => Promise<T>): Promise<T> {
  const requestPool = new Pool({
    connectionString,
    max: 5,
    connectionTimeoutMillis: 10_000,
  });
  const requestDb = createDatabase(requestPool);

  let keepOpenForResponse = false;
  let destroyed = false;
  const close = async () => {
    if (destroyed) return;
    destroyed = true;
    await requestDb.destroy();
  };

  try {
    const result = await requestDatabase.run(requestDb, run);
    if (result instanceof Response && result.body && result.headers.get('content-type') === 'text/event-stream') {
      keepOpenForResponse = true;
      return retainDatabaseUntilResponseEnds(result, requestDb, close) as T;
    }
    return result;
  } finally {
    if (!keepOpenForResponse) await close();
  }
}

function retainDatabaseUntilResponseEnds(
  response: Response,
  requestDb: Kysely<DB>,
  close: () => Promise<void>,
): Response {
  const reader = response.body?.getReader();
  if (!reader) {
    void close();
    return response;
  }

  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const result = await requestDatabase.run(requestDb, () => reader.read());
        if (result.done) {
          controller.close();
          await close();
        } else {
          controller.enqueue(result.value);
        }
      } catch (error) {
        controller.error(error);
        await close();
      }
    },
    async cancel(reason) {
      try {
        await reader.cancel(reason);
      } finally {
        await close();
      }
    },
  });

  return new Response(body, {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
  });
}

function createDatabase(databasePool: Pool): Kysely<DB> {
  return new Kysely<DB>({
    dialect: new PostgresDialect({ pool: databasePool }),
    plugins: [vinaconSchemaPlugin],
  });
}

function getDefaultDatabase(): Kysely<DB> {
  defaultDb ??= createDatabase(new Pool({ connectionString: config.DATABASE_URL }));
  return defaultDb;
}
