import { describe, expect, it } from 'vitest';
import { fmtDate, fmtDateTime, fmtDue } from './format';

describe('Định dạng ngày trong chi tiết Công việc và báo cáo cấp tổ', () => {
  it('giữ nguyên ngày nghiệp vụ không có giờ', () => {
    expect(fmtDate('2026-11-02')).toBe('02/11/2026');
  });

  it('hiển thị ngày của lần kiểm và báo cáo từ thời điểm ISO theo giờ Việt Nam', () => {
    expect(fmtDate('2026-11-02T12:16:00.000Z')).toBe('02/11/2026');
    expect(fmtDate('2026-11-02T18:30:00.000Z')).toBe('03/11/2026');
    expect(fmtDate('2026-11-03T01:30:00+07:00')).toBe('03/11/2026');
  });

  it('hiển thị Chưa có khi thiếu ngày hoặc ngày không hợp lệ thay vì làm văng màn hình', () => {
    expect(fmtDate('')).toBe('Chưa có');
    expect(fmtDate('không phải ngày')).toBe('Chưa có');
    expect(fmtDateTime('')).toBe('Chưa có');
  });

  it('giữ đúng hạn hiệu lực và hạn gốc khi có ngày Tạm dừng', () => {
    expect(fmtDue({ effectiveDueDate: '2026-11-09', dueDate: '2026-11-06', suspendedDays: 3 }))
      .toBe('Hạn 09/11/2026 (gốc 06/11/2026, dừng 3 ngày)');
  });
});
