import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');

describe('TC- catalog proposal dialog', () => {
  it('only provides the return-reason label for the Project Manager return action', async () => {
    const source = await readFile(join(
      repositoryRoot,
      'apps/app/app/web/p/[projectId]/work-types/[workTypeId].tsx',
    ), 'utf8');

    expect(source).toContain("noteLabel={confirmAction === 'return' ? 'Lý do trả về *' : undefined}");
  });
});
