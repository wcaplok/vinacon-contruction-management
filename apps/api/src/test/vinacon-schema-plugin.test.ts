import { Kysely, PostgresDialect, sql } from 'kysely';
import { Pool } from 'pg';
import { describe, expect, it } from 'vitest';
import type { DB } from '../db/types';
import { createPoolConfig } from '../db/kysely';
import { vinaconSchemaPlugin } from '../db/vinacon-schema-plugin';

const testDatabaseUrl = 'postgres://vinacon_api:dev@127.0.0.1:5432/vinacon_test';

describe('plugin schema vinacon cho truy vấn raw', () => {
  it('đặt search_path vinacon cho các hàm SQL chạy bên trong PostgreSQL', () => {
    expect(createPoolConfig(testDatabaseUrl).options).toBe('-c search_path=vinacon');
  });

  it('đặt schema cho view sức khỏe trong raw join của Theo dõi Công việc', async () => {
    const database = createDatabase();
    try {
      const query = database
        .selectFrom('task')
        .innerJoin(
          sql<{ task_id: string }>`v_task_health`.as('health'),
          'health.task_id',
          'task.id',
        )
        .select('task.id')
        .compile();

      expect(query.sql).toContain('vinacon.v_task_health');
    } finally {
      await database.destroy();
    }
  });

  it('đặt schema cho view sức khỏe trong mệnh đề FROM của Tổng quan', async () => {
    const database = createDatabase();
    try {
      const query = database
        .selectFrom('task')
        .where(sql<boolean>`exists (select 1 from v_task_health health where health.task_id = task.id)`)
        .select('task.id')
        .compile();

      expect(query.sql).toContain('from vinacon.v_task_health');
    } finally {
      await database.destroy();
    }
  });

  it('đặt schema cho bảng kiểm trong truy vấn Tổng quan có tham số nội suy', async () => {
    const database = createDatabase();
    try {
      const query = database
        .selectFrom('task')
        .where(sql<boolean>`exists (
          select 1 from inspection result
          where result.task_id = task.id and result.conclusion = ${'Đạt'}
        )`)
        .select('task.id')
        .compile();

      expect(query.sql).toContain('from vinacon.inspection');
    } finally {
      await database.destroy();
    }
  });

  it('đặt schema khi chạy trực tiếp RawBuilder như các truy vấn Tổng quan', async () => {
    const database = createDatabase();
    try {
      const query = sql`select inspection.id from inspection where inspection.conclusion = ${'Đạt'}`
        .compile(database);

      expect(query.sql).toContain('from vinacon.inspection');
    } finally {
      await database.destroy();
    }
  });
});

function createDatabase(): Kysely<DB> {
  return new Kysely<DB>({
    dialect: new PostgresDialect({ pool: new Pool({ connectionString: testDatabaseUrl }) }),
    plugins: [vinaconSchemaPlugin],
  });
}
