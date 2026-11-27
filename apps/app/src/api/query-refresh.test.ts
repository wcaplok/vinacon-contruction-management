import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { queryRefreshOptions } from './query-refresh';
import { invalidateChangedQueries, QueryStreamParser } from './query-stream';

vi.mock('./client', () => ({ runCommand: vi.fn(), runQuery: vi.fn() }));

let query: typeof import('@tanstack/react-query');
let appQueries: typeof import('./hooks');
const cleanups: Array<() => void> = [];

beforeAll(async () => {
  // Mô phỏng trình duyệt để chạy bộ hẹn giờ thật của TanStack Query trong Node.
  vi.stubGlobal('window', {});
  query = await import('@tanstack/react-query');
  appQueries = await import('./hooks');
});
beforeEach(() => {
  vi.useFakeTimers();
  query.focusManager.setFocused(true);
  query.onlineManager.setOnline(true);
});
afterAll(() => {
  query.focusManager.setFocused(undefined);
  vi.unstubAllGlobals();
});
afterEach(() => {
  cleanups.splice(0).forEach(cleanup => cleanup());
  vi.useRealTimers();
});

function observe(code: Parameters<typeof queryRefreshOptions>[0], fetch: () => Promise<unknown>, enabled = true, projectId = 1) {
  const client = new query.QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.mount();
  const observer = new query.QueryObserver(client, {
    ...appQueries.buildQueryOptions(code, { projectId }), queryFn: fetch, enabled,
  });
  const unsubscribe = observer.subscribe(() => undefined);
  cleanups.push(() => { unsubscribe(); client.unmount(); client.clear(); });
  return { observer, client };
}

describe('TC-33: tự làm mới trạng thái giữa các thiết bị', () => {
  it('không tải theo đồng hồ; tín hiệu lưu thành công mới làm Web và Mobile nhận trạng thái mới', async () => {
    let status = 'ACCEPTED';
    const webFetch = vi.fn(async () => ({ code: 'K1-003', status }));
    const web = observe('TASK_TRACKING', webFetch);
    const mobile = observe('MY_CREW_TASKS', async () => ({ code: 'K1-003', status }));
    await vi.advanceTimersByTimeAsync(0);
    expect(web.observer.getCurrentResult().data).toEqual({ code: 'K1-003', status: 'ACCEPTED' });
    status = 'IN_PROGRESS';
    await vi.advanceTimersByTimeAsync(30_000);
    expect(webFetch).toHaveBeenCalledTimes(1);
    const parser = new QueryStreamParser();
    expect(parser.push('data: {"queries":["TASK_TRACK')).toEqual([]);
    const [change] = parser.push('ING","MY_CREW_TASKS"],"projectIds":[1]}\n\n');
    await Promise.all([invalidateChangedQueries(web.client, change!), invalidateChangedQueries(mobile.client, change!)]);
    expect(web.observer.getCurrentResult().data).toEqual({ code: 'K1-003', status: 'IN_PROGRESS' });
    expect(mobile.observer.getCurrentResult().data).toEqual({ code: 'K1-003', status: 'IN_PROGRESS' });
  });

  it('heartbeat không tải dữ liệu; tín hiệu dự án khác không làm mới bộ lọc đang xem', async () => {
    const fetch = vi.fn(async () => ({}));
    const web = observe('TASK_TRACKING', fetch);
    await vi.advanceTimersByTimeAsync(0);
    const parser = new QueryStreamParser();
    expect(parser.push(': keepalive\r\n\r\n')).toEqual([]);
    await invalidateChangedQueries(web.client, { queries: ['TASK_TRACKING'], projectIds: [2] });
    expect(fetch).toHaveBeenCalledTimes(1);
    await invalidateChangedQueries(web.client, { queries: ['TASK_TRACKING'], projectIds: [] });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('gộp tín hiệu khi yêu cầu đang chạy và vẫn đọc được thay đổi mới sau yêu cầu cũ', async () => {
    let finish = () => undefined as void;
    const gate = new Promise<void>(resolve => { finish = resolve; });
    let calls = 0;
    let status = 'ACCEPTED';
    const fetch = vi.fn(async () => {
      const snapshot = status;
      if (++calls === 1) await gate;
      return { status: snapshot };
    });
    const web = observe('TASK_TRACKING', fetch);
    status = 'IN_PROGRESS';
    const first = invalidateChangedQueries(web.client, { queries: ['TASK_TRACKING'], projectIds: [1] });
    const second = invalidateChangedQueries(web.client, { queries: ['TASK_TRACKING'], projectIds: [1] });
    expect(fetch).toHaveBeenCalledTimes(1);
    finish();
    await Promise.all([first, second]);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(web.observer.getCurrentResult().data).toEqual({ status: 'IN_PROGRESS' });
  });

  it('dừng khi ở nền hoặc mất mạng và làm mới ngay khi quay lại hoặc kết nối lại', async () => {
    const fetch = vi.fn(async () => ({ progress: 50 }));
    observe('TASK', fetch);
    await vi.advanceTimersByTimeAsync(0);
    expect(fetch).toHaveBeenCalledTimes(1);
    query.focusManager.setFocused(false);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(fetch).toHaveBeenCalledTimes(1);
    query.focusManager.setFocused(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(fetch).toHaveBeenCalledTimes(2);
    query.onlineManager.setOnline(false);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(fetch).toHaveBeenCalledTimes(2);
    query.onlineManager.setOnline(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it('tự làm mới hộp thư thông báo khi ứng dụng đang mở', async () => {
    const fetch = vi.fn(async () => ({ items: [], total: 0, unreadCount: 0 }));
    observe('NOTIFICATIONS', fetch);
    await vi.advanceTimersByTimeAsync(0);
    expect(fetch).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(29_999);
    expect(fetch).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(fetch).toHaveBeenCalledTimes(2);

    query.focusManager.setFocused(false);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('không tự gọi truy vấn đang khóa hoặc lặp tải các file xuất và danh mục', async () => {
    const disabled = vi.fn(async () => ({}));
    const catalog = vi.fn(async () => ({}));
    observe('TASK_TRACKING', disabled, false);
    observe('WORK_TYPES', catalog);
    await vi.advanceTimersByTimeAsync(15_000);
    expect(disabled).not.toHaveBeenCalled();
    expect(catalog).toHaveBeenCalledTimes(1);
    expect(queryRefreshOptions('EXPORT_EXCEL').refetchInterval).toBe(false);
  });
});
