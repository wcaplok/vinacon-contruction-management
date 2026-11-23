import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const screenPath = 'apps/app/app/web/p/[projectId]/work-types/[workTypeId].tsx';

async function readScreen(): Promise<string> {
  return await readFile(join(repositoryRoot, screenPath), 'utf8');
}

describe('MH-W12: bố cục Danh mục chất lượng thích ứng với màn hình hẹp', () => {
  it('xếp biểu mẫu và lịch sử dọc trước khi thanh điều hướng desktop làm hẹp nội dung', async () => {
    const source = await readScreen();
    expect(source).toContain('const isNarrow = width < 1024;');
    expect(source).toContain("mainLayoutNarrow: { flexDirection: 'column' }");
    expect(source).toContain("historyColumnNarrow: { width: '100%', minWidth: 0 }");
    expect(source).toContain("versionToolbarNarrow: { alignItems: 'stretch', flexDirection: 'column' }");
  });

  it('giới hạn trang và ô nhập trong chiều rộng khả dụng', async () => {
    const source = await readScreen();
    expect(source).toContain("page: { flexGrow: 1, minWidth: 0, width: '100%'");
    expect(source).toContain("textArea: { width: '100%', minWidth: 0, maxWidth: '100%'");
    expect(source).toContain("webInput: { width: '100%', minWidth: 0, maxWidth: '100%'");
  });

  it('cho phép tiêu chí và nhóm nút tự xuống hàng khi không đủ chỗ', async () => {
    const source = await readScreen();
    expect(source).toContain("criterionRow: { flexDirection: 'row', alignItems: 'flex-end', flexWrap: 'wrap'");
    expect(source).toContain("actionButtons: { minWidth: 0, maxWidth: '100%', flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', flexWrap: 'wrap'");
    expect(source).toContain('variant="wrap"');
  });

  it('hiển thị bộ lọc lịch sử thành ba nút gọn, không cần cuộn ngang', async () => {
    const source = await readFile(join(repositoryRoot, 'apps/app/src/ui/RetainedListTabs.tsx'), 'utf8');
    expect(source).toContain("variant?: 'scroll' | 'wrap'");
    expect(source).toContain("wrappedRow: { width: '100%', minWidth: 0, flexDirection: 'row'");
    expect(source).toContain("wrappedTab: { flex: 1, minWidth: 0");
  });

  it('giữ nguyên phiên bản đang xem khi nhóm lịch sử được chọn không có mục nào', async () => {
    const source = await readScreen();
    expect(source).toContain('const selectedVersion = versions.find');
    expect(source).toContain('const versionOptions = versions.map');
    expect(source).toContain('if (versions.length === 0)');
    expect(source).toContain('visibleVersions.length === 0 ? <Text style={styles.muted}>Không có phiên bản trong nhóm này.</Text>');
  });
});
