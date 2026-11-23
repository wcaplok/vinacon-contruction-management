import { readFile } from 'node:fs/promises';
import { URL } from 'node:url';
import { createElement, type ReactElement } from 'react';
import { expect, it, vi } from 'vitest';
import { DataTable } from './DataTable';

vi.mock('react-native', () => vi.importActual('react-native-web'));

it('TC-08: bảng Tổ trên Web có thanh kéo ngang khi các cột vượt chiều rộng khung', async () => {
  const { renderToStaticMarkup } = await vi.importActual<{
    renderToStaticMarkup(element: ReactElement): string;
  }>('react-dom/server');
  const html = renderToStaticMarkup(createElement(DataTable, {
    columns: [{ key: 'name', label: 'Tên Tổ', width: 200, render: () => null }],
    rows: [],
    tableWidth: 1140,
  }));

  expect(html).toContain('class="vinacon-table-scroll"');
  expect(html).toContain('role="table"');
  const css = await readFile(new URL('./table-scroll.css', import.meta.url), 'utf8');
  expect(css).toMatch(/overflow-x:\s*auto/);
  expect(css).not.toMatch(/scrollbar-width:\s*none/);
});
