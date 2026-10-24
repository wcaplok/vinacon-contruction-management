import { describe, expect, it } from 'vitest';
import { countPendingOutboxItems, hasPendingOutboxItems } from './queue-state';

describe('TC-01: Cảnh báo hàng chờ khi đăng xuất', () => {
  it('cảnh báo khi còn mục PENDING và không tính các trạng thái khác', () => {
    const outbox = [{ status: 'PENDING' as const }];
    expect(hasPendingOutboxItems(outbox)).toBe(true);
    expect(countPendingOutboxItems(outbox)).toBe(1);
    expect(hasPendingOutboxItems([{ status: 'SENDING' }, { status: 'NOT_APPLIED' }, { status: 'FAILED' }])).toBe(false);
    expect(hasPendingOutboxItems([])).toBe(false);
  });
});
