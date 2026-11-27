import { describe, expect, it } from 'vitest';
import { fmtDate, fmtDateTime, fmtDue, fmtNotificationDateGroup, fmtNotificationDateTime, fmtQty, fmtRelativeTime } from './format';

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
    expect(fmtNotificationDateTime('2026-11-16T14:20:00+07:00')).toBe('16/11/2026 14:20');
  });

  it('giữ đúng hạn hiệu lực và hạn gốc khi có ngày Tạm dừng', () => {
    expect(fmtDue({ effectiveDueDate: '2026-11-09', dueDate: '2026-11-06', suspendedDays: 3 }))
      .toBe('Hạn 09/11/2026 (gốc 06/11/2026, dừng 3 ngày)');
  });
});

describe('Định dạng khối lượng Công việc', () => {
  it('chuẩn hóa đơn vị diện tích và thể tích về số mũ', () => {
    expect(fmtQty(0, 3.2, 'm3')).toBe('0/3,2 m³');
    expect(fmtQty(0, 36, 'm³')).toBe('0/36 m³');
    expect(fmtQty(0, 120, 'm2')).toBe('0/120 m²');
    expect(fmtQty(2.1, 5, 'tấn')).toBe('2,1/5 tấn');
  });
});

describe('Thời điểm trong danh sách thông báo', () => {
  // Thi công xong lúc 14:20 ngày 16/11/2026 (giờ Việt Nam).
  const createdAt = '2026-11-16T14:20:00+07:00';
  const at = (value: string) => new Date(value);

  it('dưới 1 giờ hiện "x phút trước"', () => {
    expect(fmtRelativeTime(createdAt, at('2026-11-16T14:25:00+07:00'))).toBe('5 phút trước');
    expect(fmtRelativeTime(createdAt, at('2026-11-16T15:19:59+07:00'))).toBe('59 phút trước');
  });

  it('trong hôm nay từ 1 giờ trở lên hiện "x giờ trước"', () => {
    expect(fmtRelativeTime(createdAt, at('2026-11-16T15:20:00+07:00'))).toBe('1 giờ trước');
    expect(fmtRelativeTime(createdAt, at('2026-11-16T16:30:00+07:00'))).toBe('2 giờ trước');
    expect(fmtRelativeTime(createdAt, at('2026-11-16T23:59:00+07:00'))).toBe('9 giờ trước');
  });

  it('sang ngày khác hiện ngày và giờ đầy đủ theo giờ Việt Nam', () => {
    expect(fmtRelativeTime(createdAt, at('2026-11-17T09:00:00+07:00'))).toBe('16/11/2026 14:20');
    expect(fmtRelativeTime(createdAt, at('2026-11-17T00:05:00+07:00'))).toBe('16/11/2026 14:20');
    expect(fmtRelativeTime(createdAt, at('2026-11-19T09:00:00+07:00'))).toBe('16/11/2026 14:20');
  });

  it('tính "hôm nay" theo ngày Việt Nam, không theo UTC', () => {
    // 23:50 ngày 16/11 (VN) = 16:50 UTC; 00:30 ngày 17/11 (VN) vẫn dưới 1 giờ thì hiện phút.
    expect(fmtRelativeTime('2026-11-16T23:50:00+07:00', at('2026-11-17T00:30:00+07:00'))).toBe('40 phút trước');
    // 00:10 ngày 17/11 (VN) = 17:10 UTC ngày 16: đến 10:00 cùng ngày VN vẫn là "giờ trước".
    expect(fmtRelativeTime('2026-11-17T00:10:00+07:00', at('2026-11-17T10:00:00+07:00'))).toBe('9 giờ trước');
  });

  it('nhóm ngày theo mốc lịch Việt Nam', () => {
    const now = at('2026-11-17T00:30:00+07:00');
    expect(fmtNotificationDateGroup('2026-11-17T00:10:00+07:00', now)).toBe('Hôm nay');
    expect(fmtNotificationDateGroup('2026-11-16T23:50:00+07:00', now)).toBe('Hôm qua');
    expect(fmtNotificationDateGroup('2026-11-15T23:50:00+07:00', now)).toBe('Tuần trước');
    expect(fmtNotificationDateGroup('không phải ngày', now)).toBe('Trước đó');
  });

  it('thời điểm chưa tới (lệch đồng hồ) hoặc dưới 1 phút hiện "Vừa xong"; dữ liệu hỏng hiện rỗng', () => {
    expect(fmtRelativeTime(createdAt, at('2026-11-16T14:20:30+07:00'))).toBe('Vừa xong');
    expect(fmtRelativeTime(createdAt, at('2026-11-16T14:10:00+07:00'))).toBe('Vừa xong');
    expect(fmtRelativeTime('không phải ngày', at('2026-11-16T14:25:00+07:00'))).toBe('');
  });
});
