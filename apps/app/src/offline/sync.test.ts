import { expect, it, vi } from 'vitest';
import type { OutboxItem } from './queue';
import { flushOutbox } from './sync';

const mock = vi.hoisted(() => ({
  getStoredToken: vi.fn<() => Promise<string | null>>(),
  runCommand: vi.fn(),
  uploadInspectionPhoto: vi.fn(),
  updateStates: [] as OutboxItem[],
  readOutbox: vi.fn<() => Promise<OutboxItem[]>>(),
  removeOutboxItem: vi.fn(),
  updateOutboxItem: vi.fn<(accountId: number, id: string, update: (item: OutboxItem) => OutboxItem) => Promise<void>>(),
}));
vi.mock('../session-storage', () => ({ getStoredToken: mock.getStoredToken }));
vi.mock('../api/client', () => ({
  ApiClientError: class ApiClientError extends Error {
    constructor(readonly status: number, readonly body: { error: { code: string; message: string } }) {
      super(body.error.message);
    }
  },
  LocalPhotoUnavailableError: class LocalPhotoUnavailableError extends Error {
    constructor() {
      super('Ảnh kiểm không còn trên thiết bị. Vui lòng chụp lại ảnh trước khi gửi kết quả.');
    }
  },
  runCommand: mock.runCommand,
  uploadInspectionPhoto: mock.uploadInspectionPhoto,
}));
vi.mock('./queue', () => ({
  readOutbox: mock.readOutbox, removeOutboxItem: mock.removeOutboxItem, updateOutboxItem: mock.updateOutboxItem,
}));
vi.mock('expo-file-system', () => ({ File: class { exists = false; } }));
vi.mock('./inspection-draft', () => ({ removeInspectionDraft: async () => undefined }));

it('ảnh và kết quả đang gửi dùng phiên của tài khoản đã xếp hàng khi tài khoản khác đăng nhập', async () => {
  mock.updateStates.length = 0;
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
  mock.updateOutboxItem.mockImplementation(async (_accountId, _id, update) => {
    mock.updateStates.push(update(item));
  });

  await flushOutbox(7, 'phien-qc-7');
  expect(mock.uploadInspectionPhoto).toHaveBeenCalledWith(expect.objectContaining({ requestId: 41 }), 'phien-qc-7');
  expect(mock.runCommand).toHaveBeenCalledOnce();
  expect(mock.runCommand).toHaveBeenCalledWith('INSPECTION_RECORD', expect.objectContaining({ requestId: 41 }), 'phien-qc-7');
  expect(mock.updateStates.some((state) => state.photos?.[0]?.fileKey === 'anh-da-tai.jpg')).toBe(true);
  expect(mock.readOutbox).toHaveBeenCalledOnce();
});

it('dùng lại fileKey đã lưu thay vì đọc lại ảnh sau khi ứng dụng khởi động lại', async () => {
  vi.resetAllMocks();
  const item = {
    id: 'lan-kiem-45', accountId: 7, command: 'INSPECTION_RECORD', input: { requestId: 45 },
    photos: [{ clientUuid: 'anh-45', localUri: 'file:///kiem/45.jpg', fileKey: 'inspections/cloudinary/45.jpg', takenAt: '2026-11-20T04:00:00Z' }],
    createdAt: '2026-11-20T04:00:00Z', status: 'PENDING', attempts: 1,
    label: 'Ghi kết quả lần kiểm',
  } satisfies OutboxItem;
  mock.getStoredToken.mockResolvedValue('phien-qc-7');
  mock.readOutbox.mockResolvedValueOnce([item]).mockResolvedValueOnce([]);
  mock.runCommand.mockResolvedValue({ ok: true, id: 45 });

  await flushOutbox(7, 'phien-qc-7');

  expect(mock.uploadInspectionPhoto).not.toHaveBeenCalled();
  expect(mock.runCommand).toHaveBeenCalledWith('INSPECTION_RECORD', expect.objectContaining({
    requestId: 45,
    photos: [expect.objectContaining({ fileKey: 'inspections/cloudinary/45.jpg' })],
  }), 'phien-qc-7');
});

it('ghi log lỗi đồng bộ ở môi trường phát triển mà không log dữ liệu yêu cầu', async () => {
  vi.resetAllMocks();
  const item = {
    id: 'lan-kiem-42', accountId: 7, command: 'INSPECTION_RECORD', input: { requestId: 42 },
    photos: [], createdAt: '2026-11-20T04:00:00Z', status: 'PENDING', attempts: 0,
    label: 'Ghi kết quả lần kiểm',
  } satisfies OutboxItem;
  const { ApiClientError } = await import('../api/client');
  mock.getStoredToken.mockResolvedValue('phien-qc-7');
  mock.readOutbox.mockResolvedValue([item]);
  mock.runCommand.mockRejectedValue(new ApiClientError(500, {
    error: { code: 'INTERNAL', message: 'Lỗi máy chủ' },
  }));
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

  try {
    await flushOutbox(7, 'phien-qc-7');
    expect(warn).toHaveBeenCalledWith(
      '[VINACON đồng bộ]', 'INSPECTION_RECORD', 'HTTP 500 INTERNAL: Lỗi máy chủ',
    );
    expect(warn.mock.calls.flat()).not.toContain('phien-qc-7');
    expect(warn.mock.calls.flat()).not.toContain(item.input);
  } finally {
    warn.mockRestore();
  }
});

it('ghi rõ ảnh kiểm bị lỗi ở bước tải ảnh', async () => {
  vi.resetAllMocks();
  const item = {
    id: 'lan-kiem-43', accountId: 7, command: 'INSPECTION_RECORD', input: { requestId: 43 },
    photos: [{ clientUuid: 'anh-43', localUri: 'file:///kiem/43.jpg', takenAt: '2026-11-20T04:00:00Z' }],
    createdAt: '2026-11-20T04:00:00Z', status: 'PENDING', attempts: 0,
    label: 'Ghi kết quả lần kiểm',
  } satisfies OutboxItem;
  mock.getStoredToken.mockResolvedValue('phien-qc-7');
  mock.readOutbox.mockResolvedValue([item]);
  mock.uploadInspectionPhoto.mockRejectedValue(new Error('Máy chủ không phản hồi'));
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

  try {
    await flushOutbox(7, 'phien-qc-7');
    expect(warn).toHaveBeenCalledWith('[VINACON đồng bộ]', 'PHOTO_UPLOAD', 'Máy chủ không phản hồi');
    expect(mock.runCommand).not.toHaveBeenCalled();
  } finally {
    warn.mockRestore();
  }
});

it('không thử gửi lại vô hạn khi ảnh trong hàng chờ đã mất khỏi thiết bị', async () => {
  vi.resetAllMocks();
  mock.updateStates.length = 0;
  const item = {
    id: 'lan-kiem-44', accountId: 7, command: 'INSPECTION_RECORD', input: { requestId: 44 },
    photos: [{ clientUuid: 'anh-44', localUri: 'file:///kiem/44.jpg', takenAt: '2026-11-20T04:00:00Z' }],
    createdAt: '2026-11-20T04:00:00Z', status: 'PENDING', attempts: 0,
    label: 'Ghi kết quả lần kiểm',
  } satisfies OutboxItem;
  mock.getStoredToken.mockResolvedValue('phien-qc-7');
  mock.readOutbox.mockResolvedValueOnce([item]).mockResolvedValueOnce([]);
  const { LocalPhotoUnavailableError } = await import('../api/client');
  mock.uploadInspectionPhoto.mockRejectedValue(new LocalPhotoUnavailableError());
  mock.updateOutboxItem.mockImplementation(async (_accountId, _id, update) => {
    mock.updateStates.push(update(item));
  });
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

  try {
    await flushOutbox(7, 'phien-qc-7');

    expect(mock.updateStates.map((state) => state.status)).toEqual(['SENDING', 'FAILED']);
    expect(mock.updateStates[1]?.lastError).toBe('Ảnh kiểm không còn trên thiết bị. Vui lòng chụp lại ảnh trước khi gửi kết quả.');
    expect(mock.updateStates[1]?.nextAttemptAt).toBeUndefined();
    expect(mock.runCommand).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledWith('[VINACON đồng bộ]', 'PHOTO_UPLOAD', 'Ảnh kiểm không còn trên thiết bị. Vui lòng chụp lại ảnh trước khi gửi kết quả.');
  } finally {
    warn.mockRestore();
  }
});
