import { beforeEach, expect, it, vi } from 'vitest';
import { assignLegacyInspectionDrafts, readInspectionDraft, removeInspectionDraft, saveInspectionDraft } from './inspection-draft';

const storage = vi.hoisted(() => new Map<string, string>());
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: async (key: string) => storage.get(key) ?? null,
    setItem: async (key: string, value: string) => { storage.set(key, value); },
    removeItem: async (key: string) => { storage.delete(key); },
  },
}));

beforeEach(() => storage.clear());

it('giữ nháp theo tài khoản khi hai QC mở cùng một yêu cầu kiểm', async () => {
  const draft = { requestId: 41, criteria: {}, photos: [], remark: 'Vị trí cần kiểm tra lại', updatedAt: '2026-11-20T04:00:00Z' };
  storage.set('inspection-draft:41', JSON.stringify(draft));
  expect(await readInspectionDraft(7, 41)).toBeNull();
  await assignLegacyInspectionDrafts(7);
  expect(await readInspectionDraft(7, 41)).toEqual(draft);
  await assignLegacyInspectionDrafts(8);
  expect(await readInspectionDraft(8, 41)).toBeNull();

  await saveInspectionDraft(8, { ...draft, remark: 'Đã kiểm tra mặt bằng' });
  await removeInspectionDraft(7, 41);
  expect(await readInspectionDraft(7, 41)).toBeNull();
  expect(await readInspectionDraft(8, 41)).toMatchObject({ remark: 'Đã kiểm tra mặt bằng' });
});
