import { expect, it, vi } from 'vitest';
import type { OutboxItem } from './queue';
import { flushOutbox } from './sync';

const mock = vi.hoisted(() => ({
  getStoredToken: vi.fn<() => Promise<string | null>>(),
  runCommand: vi.fn(),
  uploadInspectionPhoto: vi.fn(),
  readOutbox: vi.fn<() => Promise<OutboxItem[]>>(),
  removeOutboxItem: vi.fn(),
  updateOutboxItem: vi.fn(),
}));
vi.mock('../session-storage', () => ({ getStoredToken: mock.getStoredToken }));
vi.mock('../api/client', () => ({ ApiClientError: Error, runCommand: mock.runCommand, uploadInspectionPhoto: mock.uploadInspectionPhoto }));
vi.mock('./queue', () => ({
  readOutbox: mock.readOutbox, removeOutboxItem: mock.removeOutboxItem, updateOutboxItem: mock.updateOutboxItem,
}));
vi.mock('expo-file-system', () => ({ File: class { exists = false; } }));
vi.mock('./inspection-draft', () => ({ removeInspectionDraft: async () => undefined }));

it('ảnh và kết quả đang gửi dùng phiên của tài khoản đã xếp hàng khi tài khoản khác đăng nhập', async () => {
  const item = {
    id: 'lan-kiem-41', accountId: 7, command: 'INSPECTION_RECORD', input: { requestId: 41 },
    photos: [{ clientUuid: 'anh-41', localUri: 'file:///kiem/41.jpg', takenAt: '2026-11-20T04:00:00Z' }],
    createdAt: '2026-11-20T04:00:00Z', status: 'PENDING', attempts: 0, label: 'Ghi kết quả lần kiểm',
  } satisfies OutboxItem;
  mock.getStoredToken.mockResolvedValue('phien-qc-7');
  mock.readOutbox.mockResolvedValue([item]);
  mock.uploadInspectionPhoto.mockImplementation(async () => {
    mock.getStoredToken.mockResolvedValue('phien-qc-8');
    return { data: { fileKey: 'anh-da-tai.jpg' } };
  });

  await flushOutbox(7, 'phien-qc-7');
  expect(mock.uploadInspectionPhoto).toHaveBeenCalledWith(expect.objectContaining({ requestId: 41 }), 'phien-qc-7');
  expect(mock.runCommand).toHaveBeenCalledOnce();
  expect(mock.runCommand).toHaveBeenCalledWith('INSPECTION_RECORD', expect.objectContaining({ requestId: 41 }), 'phien-qc-7');
  expect(mock.readOutbox).toHaveBeenCalledOnce();
});
