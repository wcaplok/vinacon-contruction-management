import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const taskDetailScreens = [
  'apps/app/app/m/tasks/[taskId]/index.tsx',
  'apps/app/app/web/p/[projectId]/tasks/[taskId].tsx',
];

describe('Issue 177: hiện đủ vướng mắc trong Thông tin Công việc', () => {
  it.each(taskDetailScreens)('%s tải mọi trang và hiển thị từng vướng mắc trong tab Thông tin', async (relativePath) => {
    const source = await readFile(join(repositoryRoot, relativePath), 'utf8');
    const infoStart = source.indexOf("activeTab === 'INFO'");
    const inspectionTab = source.indexOf("activeTab === 'INSPECTION'", infoStart);
    const infoSection = source.slice(infoStart, inspectionTab === -1 ? undefined : inspectionTab);

    expect(source).toMatch(/useQ\('ISSUES',[\s\S]*?allPages: true/);
    expect(infoSection).toContain('issueRows.map(');
    expect(infoSection).toContain('ISSUE_STATUS_LABEL[issue.status]');
    expect(infoSection).toContain('ISSUE_CATEGORY_LABEL[issue.category]');
    expect(infoSection).toContain('issue.content');
    expect(infoSection).not.toContain('latestIssue');
  });
});
