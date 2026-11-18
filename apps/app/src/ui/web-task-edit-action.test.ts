import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { TASK_ACTION_RULES } from '@vinacon/shared';

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const taskDetailScreen = 'apps/app/app/web/p/[projectId]/tasks/[taskId].tsx';

async function readScreen(): Promise<string> {
  return await readFile(join(repositoryRoot, taskDetailScreen), 'utf8');
}

describe('Issue 67: nút Sửa Công việc chưa từng giao trên MH-W16', () => {
  it('luật bảng 4.1 khai nút Sửa cho Điều phối viên khi Công việc Chưa phân tổ và chưa từng giao', () => {
    const rule = TASK_ACTION_RULES.find((entry) => entry.action === 'EDIT_DRAFT');
    expect(rule, 'TASK_ACTION_RULES phải có nút Sửa').toBeTruthy();
    expect(rule?.label).toBe('Sửa');
    expect(rule?.roles).toEqual(['COORDINATOR']);
    expect(rule?.channels).toEqual(['WEB']);
    expect(rule?.statuses).toEqual(['UNASSIGNED']);
    expect(rule?.command).toBe('TASK_UPDATE_DRAFT');
    expect(rule?.screen).toBe('MH-W14');
    expect(rule?.visibleIf).toEqual(['NEVER_ASSIGNED']);
  });

  it('MH-W16 đọc EDIT_DRAFT từ allowedActions thay vì tự suy luận', async () => {
    const source = await readScreen();
    expect(source).toContain("action.action === 'EDIT_DRAFT'");
    expect(source).toContain('editDraftAction');
  });

  it('MH-W16 vẽ nút Sửa và điều hướng sang MH-W14 với đúng taskId', async () => {
    const source = await readScreen();
    expect(source).toContain('label={editDraftAction.label}');
    expect(source).toContain('/tasks/edit?taskId=${task.id}');
    expect(source).toContain('disabled={!editDraftAction.enabled}');
  });

  it('nút Sửa được tính vào nhóm thao tác bổ sung để không bị ẩn', async () => {
    const source = await readScreen();
    const hasOtherActions = source.match(/const hasOtherActions = Boolean\(([^;]*)\);/);
    expect(hasOtherActions, 'MH-W16 phải khai hasOtherActions').toBeTruthy();
    expect(hasOtherActions?.[1]).toContain('editDraftAction');
  });
});
