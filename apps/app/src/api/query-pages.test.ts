import { expect, it, vi } from 'vitest';
import { loadQueryPages } from './query-pages';

it('lấy đủ các trang theo thứ tự và giữ tùy chọn lọc từ trang đầu', async () => {
  const fetchPage = vi.fn(async (page: number) => ({
    items: [page], total: 6, page, filterOptions: { actions: ['CREATE'] },
  }));
  await expect(loadQueryPages(fetchPage, 1, new AbortController().signal)).resolves.toEqual({
    items: [1, 2, 3, 4, 5, 6], total: 6, page: 1, filterOptions: { actions: ['CREATE'] },
  });
  expect(fetchPage.mock.calls).toEqual([[1], [2], [3], [4], [5], [6]]);
});

it('không tiếp tục lấy các trang cũ sau khi người dùng đổi bộ lọc', async () => {
  const controller = new AbortController();
  const fetchPage = vi.fn(async () => {
    controller.abort();
    return { items: [1], total: 2 };
  });
  await expect(loadQueryPages(fetchPage, 1, controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
  expect(fetchPage).toHaveBeenCalledTimes(1);
});
