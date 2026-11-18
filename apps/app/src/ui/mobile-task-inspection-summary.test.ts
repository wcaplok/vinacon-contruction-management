import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const mobileTaskDetailScreen = 'apps/app/app/m/tasks/[taskId]/index.tsx';
const taskQuery = 'apps/api/src/queries/TASK.ts';
const taskDto = 'packages/shared/src/dto.ts';

async function read(relativePath: string): Promise<string> {
  return await readFile(join(repositoryRoot, relativePath), 'utf8');
}

describe('Issue 63: danh sách lần kiểm ở MH-M02', () => {
  it('hiện toàn bộ lần kiểm, mới nhất trước', async () => {
    const source = await read(mobileTaskDetailScreen);
    const summary = source.match(/const summaryInspections = task\.points\.flatMap\(([\s\S]*?)\);/);
    expect(summary, 'MH-M02 phải lập danh sách lần kiểm').toBeTruthy();
    expect(summary?.[1]).not.toContain('slice');
    expect(summary?.[1]).toContain('Date.parse(right.inspection.recordedAt) - Date.parse(left.inspection.recordedAt)');
  });

  it('phân biệt kiểm bổ sung, kiểm lại và loại kiểm theo mốc', async () => {
    const source = await read(mobileTaskDetailScreen);
    expect(source).toMatch(/inspection\.isSupplementary\s*\?\s*'SUPPLEMENTARY'/);
    expect(source).toMatch(/inspection\.previousInspectionId !== null\s*\?\s*'REINSPECT'/);
    expect(source).toContain('INSPECTION_REQUEST_TYPE_LABEL[inspectionType]');
  });

  it('mỗi dòng có kết luận, người kiểm, ngày và số ảnh; chạm số ảnh mở trình xem', async () => {
    const source = await read(mobileTaskDetailScreen);
    expect(source).toContain('CONCLUSION_LABEL[inspection.conclusion]');
    expect(source).toContain('inspection.inspectorName');
    expect(source).toContain('fmtDate(inspection.recordedAt)');
    expect(source).toContain('`${inspection.photoCount} ảnh`');
    expect(source).toContain('onPress={() => openInspectionPhotos(inspection.id)}');
    expect(source).toContain('<InspectionPhotoViewer');
  });

  it('TASK trả cờ kiểm bổ sung trong tóm tắt lần kiểm', async () => {
    const query = await read(taskQuery);
    const dto = await read(taskDto);
    expect(query).toContain(".innerJoin('inspection_request as request', 'request.id', 'inspection.request_id')");
    expect(query).toContain("'request.is_supplementary as isSupplementary'");
    expect(query).toContain('isSupplementary: inspection.isSupplementary');
    expect(dto).toContain('isSupplementary: z.boolean()');
  });
});
