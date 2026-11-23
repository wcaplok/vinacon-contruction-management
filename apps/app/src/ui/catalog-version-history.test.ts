import { describe, expect, it } from 'vitest';
import { catalogVersionCounts, catalogVersionsForView } from './catalog-version-history';

describe('MH-W12: lọc và sắp xếp lịch sử phiên bản danh mục', () => {
  const versions = [
    { id: 1, versionNo: 1, status: 'SUPERSEDED' as const },
    { id: 4, versionNo: 4, status: 'PENDING' as const },
    { id: 2, versionNo: 2, status: 'SUPERSEDED' as const },
    { id: 3, versionNo: 3, status: 'EFFECTIVE' as const },
    { id: 5, versionNo: 5, status: 'DRAFT' as const },
  ];

  it('nhóm Nháp, Chờ ban hành, Hiệu lực vào Cần xử lý và xếp phiên bản mới trước', () => {
    expect(catalogVersionsForView(versions, 'OPEN').map(({ versionNo }) => versionNo)).toEqual([5, 4, 3]);
  });

  it('đưa Hết hiệu lực vào Đã xử lý, mới nhất trước', () => {
    expect(catalogVersionsForView(versions, 'PROCESSED').map(({ versionNo }) => versionNo)).toEqual([2, 1]);
  });

  it('Tất cả gồm đủ phiên bản và đếm đúng hai nhóm', () => {
    expect(catalogVersionsForView(versions, 'ALL').map(({ versionNo }) => versionNo)).toEqual([5, 4, 3, 2, 1]);
    expect(catalogVersionCounts(versions)).toEqual({ open: 3, processed: 2, total: 5 });
  });
});
