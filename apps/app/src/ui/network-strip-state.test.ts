import { expect, it } from 'vitest';
import { getVisibleAttentionItems } from './network-strip-state';

it('ẩn các lỗi đã được người dùng xem nhưng vẫn báo lỗi mới', () => {
  const items = [
    { id: 'loi-da-xem-1', status: 'FAILED' },
    { id: 'loi-da-xem-2', status: 'NOT_APPLIED' },
    { id: 'loi-moi', status: 'FAILED' },
    { id: 'dang-cho', status: 'PENDING' },
  ] as const;

  expect(getVisibleAttentionItems(items, new Set(['loi-da-xem-1', 'loi-da-xem-2']))).toEqual([
    { id: 'loi-moi', status: 'FAILED' },
  ]);
});

it('không hiện dải cảnh báo khi tất cả lỗi hiện tại đã được xem', () => {
  const items = [
    { id: 'loi-da-xem-1', status: 'FAILED' },
    { id: 'loi-da-xem-2', status: 'FAILED' },
  ] as const;

  expect(getVisibleAttentionItems(items, new Set(['loi-da-xem-1', 'loi-da-xem-2']))).toEqual([]);
});
