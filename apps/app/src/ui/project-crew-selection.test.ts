import { describe, expect, it } from 'vitest';
import { filterProjectCrewCandidates, getEligibleProjectCrews } from './project-crew-selection';

const crews = [
  { id: 1, code: 'KHB-01', name: 'Tổ bê tông một', tradeId: 7, tradeName: 'Bê tông', status: 'ACTIVE', projectCodes: ['MPL'] },
  { id: 2, code: 'KHB-02', name: 'Tổ bê tông hai', tradeId: 7, tradeName: 'Bê tông', status: 'ACTIVE', projectCodes: [] },
  { id: 3, code: 'KHC-01', name: 'Tổ cốt thép', tradeId: 8, tradeName: 'Cốt thép', status: 'ACTIVE', projectCodes: ['OTHER'] },
  { id: 4, code: 'KHB-03', name: 'Tổ bê tông đã ngừng', tradeId: 7, tradeName: 'Bê tông', status: 'INACTIVE', projectCodes: [] },
];

describe('Chọn nhiều Tổ vào dự án', () => {
  it('loại Tổ đã tham gia dự án hiện tại và Tổ ngừng hoạt động, vẫn cho chọn Tổ ở dự án khác', () => {
    const eligible = getEligibleProjectCrews(crews, new Set([2]));

    expect(eligible.map((crew) => crew.id)).toEqual([1, 3]);
    expect(eligible.find((crew) => crew.id === 1)?.projectCodes).toContain('MPL');
    expect(eligible.find((crew) => crew.id === 3)?.projectCodes).toContain('OTHER');
  });

  it('lọc danh sách theo mã hoặc tên Tổ và nghề đã chọn', () => {
    const eligible = getEligibleProjectCrews(crews, new Set([2]));

    expect(filterProjectCrewCandidates(eligible, 'KHB', '7').map((crew) => crew.id)).toEqual([1]);
    expect(filterProjectCrewCandidates(eligible, 'cốt thép', '8').map((crew) => crew.id)).toEqual([3]);
    expect(filterProjectCrewCandidates(eligible, '', '7').map((crew) => crew.id)).toEqual([1]);
  });
});
