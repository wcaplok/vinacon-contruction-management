import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { clampPhotoIndex } from './photo-navigation';

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');

describe('Issue 62: điều hướng ảnh kiểm', () => {
  it('giới hạn chỉ số ảnh trong danh sách', () => {
    expect(clampPhotoIndex(-1, 3)).toBe(0);
    expect(clampPhotoIndex(1, 3)).toBe(1);
    expect(clampPhotoIndex(3, 3)).toBe(2);
    expect(clampPhotoIndex(3, 0)).toBe(0);
  });

  it('có nút ảnh trước và ảnh sau bên cạnh thao tác vuốt', async () => {
    const viewer = await readFile(join(repositoryRoot, 'apps/app/src/ui/InspectionPhotoViewer.tsx'), 'utf8');
    expect(viewer).toContain('accessibilityLabel="Ảnh trước"');
    expect(viewer).toContain('accessibilityLabel="Ảnh sau"');
    expect(viewer).toContain('disabled={activeIndex === 0}');
    expect(viewer).toContain('disabled={activeIndex >= photos.length - 1}');
    expect(viewer).toContain('navigateToPhoto(activeIndex + 1)');
    expect(viewer).toContain('scrollRef.current?.scrollTo');
    expect(viewer).toContain('pagingEnabled');
  });

  it('hỗ trợ chuyển ảnh bằng mũi tên trong hộp chi tiết lần kiểm của MH-W25', async () => {
    const traceScreen = await readFile(join(repositoryRoot, 'apps/app/app/web/p/[projectId]/trace.tsx'), 'utf8');
    expect(traceScreen).toContain('accessibilityLabel="Ảnh trước"');
    expect(traceScreen).toContain('accessibilityLabel="Ảnh sau"');
    expect(traceScreen).toContain('navigateToPhoto(activePhotoIndex + 1)');
    expect(traceScreen).toContain('onScroll={handlePhotoScroll}');
    expect(traceScreen).toContain('dùng mũi tên hoặc vuốt ngang để chuyển ảnh');
  });

  it('căn mỗi ảnh khớp chiều rộng khung và tạo khoảng cách giữa các nút hộp thoại', async () => {
    const traceScreen = await readFile(join(repositoryRoot, 'apps/app/app/web/p/[projectId]/trace.tsx'), 'utf8');
    expect(traceScreen).toContain('Math.min(712, width - 88)');
    expect(traceScreen).toContain("modalActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 12 }");
  });
});
