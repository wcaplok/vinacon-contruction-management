import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { matchesNavigationRoute } from './navigation-route';

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');

describe('Issue 66: giữ dấu thanh bên và đóng chi tiết Công việc trên Web', () => {
  it('giữ mục Theo dõi được chọn trên đường dẫn chi tiết Công việc', () => {
    expect(matchesNavigationRoute('/web/p/31/tasks/18', '/web/p/31/tasks')).toBe(true);
  });

  it('không khớp nhầm đường dẫn chỉ có chung tiền tố', () => {
    expect(matchesNavigationRoute('/web/p/31/tasks-extra', '/web/p/31/tasks')).toBe(false);
  });

  it('có nút đóng chi tiết và quay về danh sách khi không có lịch sử điều hướng', async () => {
    const source = await readFile(join(repositoryRoot, 'apps/app/app/web/p/[projectId]/tasks/[taskId].tsx'), 'utf8');
    expect(source).toContain('label="Đóng"');
    expect(source).toContain('onPress={closeTaskDetail}');
    expect(source).toContain('router.canGoBack()');
    expect(source).toContain('router.replace(`/web/p/${projectId}/tasks`');
  });
});

describe('Issue 79: giữ mục Báo cáo được chọn ở các trang báo cáo', () => {
  it('khớp tiến độ, chất lượng và vướng mắc mà không nhận đường dẫn gần giống', () => {
    const reportRoute = '/web/p/31/reports/progress';
    const relatedReportRoutes = ['/web/p/31/reports/quality', '/web/p/31/reports/issues'];

    expect(matchesNavigationRoute(reportRoute, reportRoute, relatedReportRoutes)).toBe(true);
    expect(matchesNavigationRoute('/web/p/31/reports/quality', reportRoute, relatedReportRoutes)).toBe(true);
    expect(matchesNavigationRoute('/web/p/31/reports/issues', reportRoute, relatedReportRoutes)).toBe(true);
    expect(matchesNavigationRoute('/web/p/31/reports/issues-extra', reportRoute, relatedReportRoutes)).toBe(false);
  });
});
