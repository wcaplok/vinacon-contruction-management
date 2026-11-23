import { describe, expect, it } from 'vitest';
import { getNextTableSort, sortTableRows } from './table-sort';
import { getSelectOptions } from './select-options';

describe('Sắp xếp bảng trên Web', () => {
  it('nhấn cùng tiêu đề để đảo chiều, chọn tiêu đề khác bắt đầu từ tăng dần', () => {
    const ascending = getNextTableSort(null, 'due');
    expect(ascending).toEqual({ key: 'due', direction: 'ascending' });
    const descending = getNextTableSort(ascending, 'due');
    expect(descending).toEqual({ key: 'due', direction: 'descending' });
    expect(getNextTableSort(descending, 'due')).toBeNull();
    expect(getNextTableSort(descending, 'code')).toEqual({ key: 'code', direction: 'ascending' });
  });

  it('sắp xếp mã theo phần số, giữ thứ tự dòng bằng nhau và để ô trống ở cuối', () => {
    const rows = [
      { id: 1, value: 'K1-10' }, { id: 2, value: 'K1-2' },
      { id: 3, value: null }, { id: 4, value: 'K1-2' },
    ];
    expect(sortTableRows(rows, (row) => row.value, 'ascending').map((row) => row.id)).toEqual([2, 4, 1, 3]);
    expect(sortTableRows(rows, (row) => row.value, 'descending').map((row) => row.id)).toEqual([1, 2, 4, 3]);
    expect(rows.map((row) => row.id)).toEqual([1, 2, 3, 4]);
  });

  it('so sánh số và ngày theo giá trị trước khi cắt trang', () => {
    const rows = [{ days: 11 }, { days: 2 }, { days: 1 }];
    expect(sortTableRows(rows, (row) => row.days, 'ascending').slice(0, 2)).toEqual([{ days: 1 }, { days: 2 }]);
    const dates = ['2026-12-01', '2026-11-29'];
    expect(sortTableRows(dates, (date) => date, 'ascending')).toEqual(['2026-11-29', '2026-12-01']);
  });
});

describe('Bộ lọc dạng danh sách', () => {
  it('luôn giữ lựa chọn tất cả ngay cả khi chữ tìm chỉ khớp một mục', () => {
    const all = { value: '', label: 'Tất cả khu vực' };
    const area = { value: '1', label: 'Nhà xưởng' };
    expect(getSelectOptions([all, area], 'nha xuong', '')).toEqual({ pinned: all, items: [area] });
  });

  it('giữ mã ALL của bảng đã dùng giá trị này và không thêm lựa chọn vào biểu mẫu', () => {
    const all = { value: 'ALL', label: 'Tất cả' };
    const option = { value: '1', label: 'Cốt thép' };
    expect(getSelectOptions([all, option], 'không khớp', 'ALL')).toEqual({ pinned: all, items: [] });
    expect(getSelectOptions([option], '', undefined)).toEqual({ pinned: undefined, items: [option] });
  });
});
