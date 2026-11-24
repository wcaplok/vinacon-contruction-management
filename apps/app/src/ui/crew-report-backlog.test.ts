import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const screenPath = 'apps/app/app/m/tasks/[taskId]/crew-report.tsx';

describe('MH-M08: trường nhập nội dung tồn đọng', () => {
  it('không còn nút Nói hoặc lời nhắc gợi ý dùng nút đó', async () => {
    const source = await readFile(join(repositoryRoot, screenPath), 'utf8');
    expect(source).toContain('label="Nội dung tồn đọng"');
    expect(source).toContain('placeholder="Nhập nội dung tồn đọng"');
    expect(source).not.toContain('label="Nói"');
    expect(source).not.toContain('startVoiceInput');
  });
});
