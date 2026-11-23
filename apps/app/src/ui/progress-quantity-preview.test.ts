import { describe, expect, it } from 'vitest';
import {
  calculateProgressQuantityPreview,
  parseProgressQuantityInput,
  sumPendingProgressQuantity,
} from './progress-quantity-preview';

describe('TC-26: Preview khối lượng cộng dồn trên MH-M05', () => {
  it('cộng các lượt cập nhật cùng Công việc đang chờ đồng bộ', () => {
    const queue = [
      { command: 'PROGRESS_UPDATE', status: 'PENDING', input: { taskId: 42, quantityToday: 1.25 } },
      { command: 'PROGRESS_UPDATE', status: 'SENDING', input: { taskId: 42, quantityToday: 0.75 } },
      { command: 'PROGRESS_UPDATE', status: 'FAILED', input: { taskId: 42, quantityToday: 8 } },
      { command: 'PROGRESS_UPDATE', status: 'PENDING', input: { taskId: 43, quantityToday: 4 } },
      { command: 'TASK_REPORT_DONE', status: 'PENDING', input: { taskId: 42, quantityToday: 9 } },
      { command: 'PROGRESS_UPDATE', status: 'PENDING', input: { taskId: 42, quantityToday: '3' } },
    ] as const;

    expect(sumPendingProgressQuantity(queue, 42)).toBe(2);
  });

  it('tính đúng khối lượng làm thêm dùng dấu phẩy và chặn giá trị không hợp lệ', () => {
    expect(parseProgressQuantityInput('2,50')).toEqual({ validFormat: true, quantityToday: 2.5 });
    expect(parseProgressQuantityInput('')).toEqual({ validFormat: true, quantityToday: undefined });
    expect(parseProgressQuantityInput('2,500')).toEqual({ validFormat: false });
    expect(parseProgressQuantityInput('0')).toEqual({ validFormat: true, quantityToday: 0 });
  });

  it('hiển thị 9/10 còn 1 tấn sau khi nhập thêm 2 tấn', () => {
    expect(calculateProgressQuantityPreview(7, 0, 2, 10)).toEqual({
      cumulativeAfter: 9,
      remaining: 1,
      excess: 0,
      excessPercent: 0,
    });
  });

  it('hiển thị 11/10 vượt 1 tấn (10%) và dùng cùng kết quả cho xác nhận', () => {
    const preview = calculateProgressQuantityPreview(7, 0, 4, 10);
    expect(preview).toEqual({ cumulativeAfter: 11, remaining: 0, excess: 1, excessPercent: 10 });
    expect(calculateProgressQuantityPreview(7, 2, 2, 10)).toEqual(preview);
  });
});
