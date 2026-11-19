import { createRequire } from 'node:module';
import { createElement, type ReactElement } from 'react';
import { expect, it, vi } from 'vitest';
import AuditLogScreen from '../../app/web/audit-log';

const { renderToStaticMarkup }: { renderToStaticMarkup(element: ReactElement): string } =
  createRequire(import.meta.url)('react-dom/server');

vi.mock('react-native', () => vi.importActual('react-native-web'));
vi.mock('./DateField', () => ({ DateField: () => null }));
vi.mock('./SelectField', () => ({ SelectField: () => null }));
vi.mock('../session', () => ({
  useSession: () => ({ me: { isAdmin: true, projects: [] }, selectedProjectId: null }),
}));
vi.mock('../api/hooks', () => ({
  useQ: () => ({
    data: {
      items: ['2026-11-18T17:05:00Z', '2026-11-19T08:42:00Z'].map((occurredAt, index) => ({
        id: index + 1,
        occurredAt,
        deviceTime: null,
        actorId: 1,
        actorName: 'Quản trị viên',
        actorRole: 'ADMIN',
        actorRoleLabel: 'Quản trị viên',
        action: 'UPDATE',
        actionLabel: 'Sửa',
        objectType: 'account',
        objectTypeLabel: 'Tài khoản',
        objectId: '2',
        objectName: null,
        projectId: null,
        changes: [],
        reason: null,
      })),
      total: 2,
      page: 1,
      pageSize: 10,
      filterOptions: { actors: [], actions: [], objectTypes: [] },
    },
  }),
}));

it('TC-49: hiện giờ và phút theo giờ Việt Nam trong từng dòng Lịch sử thay đổi', () => {
  const html = renderToStaticMarkup(createElement(AuditLogScreen));

  expect(html).toContain('>00:05 19/11/2026<');
  expect(html).toContain('>15:42 19/11/2026<');
});
