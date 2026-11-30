import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';

const image = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aN7sAAAAASUVORK5CYII=', 'base64');
const manifest = {
  clientUuid: '38000000-0000-4000-8000-000000000001', requestId: 1, accountId: 5,
  deviceTime: '2026-11-20T02:00:00Z', sha256: createHash('sha256').update(image).digest('hex'),
  sizeBytes: image.length, mimeType: 'image/png',
};
const fileKey = `inspections/cloudinary/${manifest.clientUuid}.png`;
const publicId = `vinacon-anh-kiem-${manifest.clientUuid}`;
const storedContext = (value: typeof manifest) => ({ context: { custom: {
  vinacon_photo: Buffer.from(JSON.stringify(value)).toString('base64url'),
} } });

describe('TC-38: lưu ảnh kiểm riêng tư trên Cloudinary', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv('CLOUDINARY_URL', 'cloudinary://khoa:mat-khau-kiem-thu@vinacon-test');
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('tải ảnh với quyền xác thực và lưu thông tin ràng buộc cùng tệp', async () => {
    const request = vi.fn<(url: string, options: RequestInit) => Promise<Response>>()
      .mockResolvedValue(Response.json({ public_id: publicId, type: 'authenticated' }));
    vi.stubGlobal('fetch', request);
    const { uploadCloudinaryPhoto } = await import('../services/cloudinary-photos');

    await expect(uploadCloudinaryPhoto(image, '.png', manifest)).resolves.toEqual({ fileKey, duplicate: false });
    const [url, options] = request.mock.calls[0]!;
    expect(url).toBe('https://api.cloudinary.com/v1_1/vinacon-test/image/upload');
    expect(options.redirect).toBe('error');
    expect(new Headers(options.headers).get('Authorization')).toMatch(/^Basic /);
    const form = options.body as FormData;
    expect(form.get('type')).toBe('authenticated');
    expect(form.get('public_id')).toBe(publicId);
    expect(form.get('overwrite')).toBe('false');
    const encodedManifest = String(form.get('context')).split('=')[1]!;
    expect(JSON.parse(Buffer.from(encodedManifest, 'base64url').toString())).toEqual(manifest);
  });

  it('sau khi nạp lại backend, nhận diện lượt gửi lại và chặn ảnh thuộc yêu cầu khác', async () => {
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(Response.json({ public_id: publicId, type: 'authenticated', existing: true }))
      .mockResolvedValueOnce(Response.json(storedContext(manifest)))
      .mockResolvedValueOnce(Response.json({ public_id: publicId, type: 'authenticated', existing: true }))
      .mockResolvedValueOnce(Response.json(storedContext(manifest))));
    const { uploadCloudinaryPhoto } = await import('../services/cloudinary-photos');

    await expect(uploadCloudinaryPhoto(image, '.png', manifest)).resolves.toEqual({ fileKey, duplicate: true });
    await expect(uploadCloudinaryPhoto(image, '.png', { ...manifest, requestId: 2 }))
      .rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('đọc byte từ URL có chữ ký ở backend và phân biệt tệp mất với lỗi dịch vụ', async () => {
    const request = vi.fn()
      .mockResolvedValueOnce(new Response(Uint8Array.from(image)))
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(new Response(null, { status: 503 }));
    vi.stubGlobal('fetch', request);
    const { readCloudinaryPhoto } = await import('../services/cloudinary-photos');

    await expect(readCloudinaryPhoto(fileKey)).resolves.toEqual(image);
    expect(request.mock.calls[0]?.[0]).toMatch(new RegExp(`/image/authenticated/s--[\\w-]{8}--/${publicId}\\.png$`));
    await expect(readCloudinaryPhoto(fileKey)).resolves.toBeNull();
    await expect(readCloudinaryPhoto(fileKey)).rejects.toMatchObject({ code: 'INTERNAL' });
  });

  it('ghi log an toàn bước Cloudinary bị lỗi mạng mà không lộ thông tin xác thực', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('fetch failed')));
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { uploadCloudinaryPhoto } = await import('../services/cloudinary-photos');

    try {
      await expect(uploadCloudinaryPhoto(image, '.png', manifest)).rejects.toMatchObject({ code: 'INTERNAL' });
      expect(log).toHaveBeenCalledWith('[Cloudinary] Request failed', {
        operation: 'upload', hostname: 'api.cloudinary.com', error: 'TypeError: fetch failed',
      });
      expect(log.mock.calls.flat()).not.toContain('khoa');
      expect(log.mock.calls.flat()).not.toContain('mat-khau-kiem-thu');
    } finally {
      log.mockRestore();
    }
  });

  it('bật cờ tương thích Cloudflare cho chế độ từ chối redirect', async () => {
    const raw = await readFile(new URL('../../wrangler.jsonc', import.meta.url), 'utf8');
    const config = JSON.parse(raw) as { compatibility_flags?: string[] };

    expect(config.compatibility_flags).toContain('fetch_redirect_error');
  });
});
