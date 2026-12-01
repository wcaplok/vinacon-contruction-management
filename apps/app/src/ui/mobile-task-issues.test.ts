import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const mobileTaskDetailScreen = 'apps/app/app/m/tasks/[taskId]/index.tsx';

describe('Issue 176: danh sách vướng mắc trên MH-M02', () => {
  it('hiện thông tin từng vướng mắc thay vì các sự kiện thay đổi trong dòng thời gian', async () => {
    const source = await readFile(join(repositoryRoot, mobileTaskDetailScreen), 'utf8');
    const issueSection = source.match(/\{activeTab === 'ISSUES' \? <DetailSection title="Vướng mắc">([\s\S]*?)<\/DetailSection> : null\}/);

    expect(issueSection, 'MH-M02 phải có phần vướng mắc').toBeTruthy();
    expect(issueSection?.[1]).toContain('issuesQuery.isLoading');
    expect(issueSection?.[1]).toContain('issueRows.map((issue)');
    expect(issueSection?.[1]).toContain('ISSUE_STATUS_LABEL[issue.status]');
    expect(issueSection?.[1]).toContain('ISSUE_CATEGORY_LABEL[issue.category]');
    expect(issueSection?.[1]).toContain('ISSUE_LEVEL_LABEL[issue.level]');
    expect(issueSection?.[1]).toContain('issue.isBlocking');
    expect(issueSection?.[1]).toContain('issue.reporterName');
    expect(issueSection?.[1]).not.toContain('issueEvents');
    expect(issueSection?.[1]).not.toContain('timelineItems');
  });
});
