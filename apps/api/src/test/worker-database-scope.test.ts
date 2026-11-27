import { describe, expect, it } from 'vitest';
import { db, withRequestDatabase } from '../db/kysely';

const testDatabaseUrl = 'postgres://vinacon_api:dev@127.0.0.1:5432/vinacon_test';

describe('phạm vi kết nối CSDL của Cloudflare Worker', () => {
  it('tạo Kysely executor riêng cho từng invocation đồng thời', async () => {
    const [firstExecutor, secondExecutor] = await Promise.all([
      withRequestDatabase(testDatabaseUrl, async () => db.getExecutor()),
      withRequestDatabase(testDatabaseUrl, async () => db.getExecutor()),
    ]);

    expect(firstExecutor).not.toBe(secondExecutor);
  });

  it('giữ phạm vi CSDL cho tới khi luồng phản hồi được đọc xong', async () => {
    let requestExecutor: ReturnType<typeof db.getExecutor> | undefined;
    const response = await withRequestDatabase(testDatabaseUrl, async () => {
      requestExecutor = db.getExecutor();
      return new Response(new ReadableStream<Uint8Array>({
        pull(controller) {
          expect(db.getExecutor()).toBe(requestExecutor);
          controller.enqueue(new TextEncoder().encode('ok'));
          controller.close();
        },
      }), { headers: { 'content-type': 'text/event-stream' } });
    });

    await expect(response.text()).resolves.toBe('ok');
  });
});
