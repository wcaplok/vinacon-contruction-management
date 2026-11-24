import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');

async function readSource(path: string): Promise<string> {
  return await readFile(join(repositoryRoot, path), 'utf8');
}

describe('MH-C03: Đánh dấu riêng thông báo đã đọc', () => {
  it('có thẻ Chưa đọc và dùng bộ lọc của truy vấn để phân trang đúng', async () => {
    const source = await readSource('apps/app/app/notifications.tsx');

    expect(source).toContain('page, pageSize: PAGE_SIZE, unreadOnly');
    expect(source).toContain('Chưa đọc');
    expect(source).toContain('feed?.unreadCount');
  });

  it('có nút ✓ khi rê chuột, thao tác vuốt và menu nhấn giữ trên Mobile', async () => {
    const source = await readSource('apps/app/src/ui/NotificationFeedRow.tsx');

    expect(source).toContain('onPointerEnter');
    expect(source).toContain('title="Đánh dấu đã đọc"');
    expect(source).toContain('PanResponder.create');
    expect(source).toContain('Alert.alert');
    expect(source).toContain('Đã đọc');
  });

  it('giữ lệnh đánh dấu đã đọc tách khỏi lệnh mở thông báo', async () => {
    const source = await readSource('apps/app/src/ui/NotificationFeedRow.tsx');

    expect(source).toContain('onPress={handleOpen}');
    expect(source).toContain('onPress={() => void handleMarkRead()}');
  });
});
