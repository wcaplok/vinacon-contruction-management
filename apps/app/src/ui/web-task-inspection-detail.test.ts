import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const taskDetailScreen = 'apps/app/app/web/p/[projectId]/tasks/[taskId].tsx';
const inspectionQuery = 'apps/api/src/queries/INSPECTION.ts';

async function read(relativePath: string): Promise<string> {
  return await readFile(join(repositoryRoot, relativePath), 'utf8');
}

describe('Issue 63: thẻ Kiểm tra ở MH-W16 hiện đủ chi tiết mọi lần kiểm', () => {
  it('không còn cắt bớt danh sách lần kiểm', async () => {
    const source = await read(taskDetailScreen);
    expect(source).not.toContain('.slice(0, 2)');
    const summary = source.match(/const summaryInspections = task\.points\.flatMap\(([\s\S]*?)\);/);
    expect(summary, 'MH-W16 phải khai summaryInspections').toBeTruthy();
    expect(summary?.[1]).not.toContain('slice');
  });

  it('nạp chi tiết từng lần kiểm bằng INSPECTION thay vì chỉ dùng tóm tắt TASK', async () => {
    const source = await read(taskDetailScreen);
    expect(source).toContain('useQueries');
    expect(source).toContain("buildQueryOptions('INSPECTION'");
    expect(source).toContain('inspectionDetails');
  });

  it('để tóm tắt ở tab Thông tin và chi tiết đầy đủ ở tab Kiểm tra như Figma MH-W16', async () => {
    const source = await read(taskDetailScreen);
    const infoStart = source.indexOf("{activeTab === 'INFO' ? <>");
    const infoEnd = source.indexOf("</> : null}", infoStart);
    const infoTab = source.slice(infoStart, infoEnd);
    expect(infoTab).toContain('{inspectionSummary}');
    expect(infoTab).not.toContain('{inspectionHistory}');
    expect(source).toContain("{activeTab === 'INSPECTION' ? inspectionHistory : null}");
    expect(source).not.toContain('Rà điều kiện bắt đầu');
    expect(source).not.toContain('Mốc kiểm và tiêu chí');
  });

  it('phân biệt kiểm lần đầu, kiểm lại và kiểm bổ sung', async () => {
    const source = await read(taskDetailScreen);
    expect(source).toContain('Kiểm bổ sung');
    expect(source).toContain('Kiểm lại');
    expect(source).toContain(': POINT_TIMING_LABEL[point.timing]');
    expect(source).toContain('isSupplementary');
  });

  it('mỗi lần kiểm có tiêu chí, mô tả lỗi, ghi chú, ảnh và nút Xuất phiếu PDF', async () => {
    const source = await read(taskDetailScreen);
    expect(source).toContain('criterion.defectDescription');
    expect(source).toContain('detail.inspection.remark');
    expect(source).toContain('setPhotoViewerInspectionId(inspection.id)');
    expect(source).toContain('exportInspectionPdf(inspection.id)');
  });

  it('INSPECTION trả isSupplementary để phân biệt kiểm bổ sung', async () => {
    const source = await read(inspectionQuery);
    expect(source).toContain('is_supplementary as isSupplementary');
    expect(source).toContain('isSupplementary: row.isSupplementary');
  });
});
