import { createHash } from 'node:crypto';
import { z } from 'zod';
import { config } from '../config';
import { ApiError } from '../db/errors';

const keyPrefix = 'inspections/cloudinary/';
const deliveryType = 'authenticated';
const contextKey = 'vinacon_photo';

const uploadManifestSchema = z.object({
  clientUuid: z.string().uuid(),
  requestId: z.number().int().positive(),
  accountId: z.number().int().positive(),
  deviceTime: z.string(),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  sizeBytes: z.number().int().min(1).max(1_000_000),
  mimeType: z.string().regex(/^image\/(jpeg|png|webp)$/),
});

type CloudinaryConfig = NonNullable<typeof config.CLOUDINARY_URL>;
export type UploadManifest = z.infer<typeof uploadManifestSchema>;

const uploadResponseSchema = z.object({ public_id: z.string(), type: z.literal(deliveryType), existing: z.boolean().optional() });
const resourceSchema = z.object({ context: z.object({ custom: z.record(z.string()) }) });

export function isCloudinaryPhotoKey(fileKey: string): boolean {
  return fileKey.startsWith(keyPrefix);
}

export async function uploadCloudinaryPhoto(
  bytes: Buffer, extension: string, manifest: UploadManifest,
): Promise<{ fileKey: string; duplicate: boolean }> {
  const credentials = requireCredentials();
  const fileKey = `${keyPrefix}${manifest.clientUuid}${extension}`;
  const { publicId } = parsePhotoKey(fileKey);
  const form = new FormData();
  form.set('file', new Blob([Uint8Array.from(bytes)], { type: manifest.mimeType }), `anh-kiem${extension}`);
  form.set('type', deliveryType);
  form.set('public_id', publicId);
  form.set('overwrite', 'false');
  const encoded = Buffer.from(JSON.stringify(manifest)).toString('base64url');
  form.set('context', `${contextKey}=${encoded}`);

  const response = await requestCloudinary(`${apiRoot(credentials)}/image/upload`, {
    method: 'POST', headers: basicAuth(credentials), body: form,
  }, 'upload');
  const uploaded = uploadResponseSchema.safeParse(await readJson(response));
  if (!uploaded.success || uploaded.data.public_id !== publicId) {
    throw new ApiError('INTERNAL', 'Cloudinary trả về thông tin ảnh kiểm không hợp lệ');
  }
  if (!uploaded.data.existing) return { fileKey, duplicate: false };

  const stored = await readCloudinaryManifest(fileKey);
  if (!stored) throw new ApiError('INTERNAL', 'Không đọc được thông tin ảnh đã tải lên Cloudinary');
  if (stored.sha256 !== manifest.sha256) throw new ApiError('CONFLICT', 'Mã ảnh này đã được dùng cho tệp khác');
  if (stored.clientUuid !== manifest.clientUuid || stored.requestId !== manifest.requestId
    || stored.accountId !== manifest.accountId || stored.deviceTime !== manifest.deviceTime
    || stored.sizeBytes !== manifest.sizeBytes || stored.mimeType !== manifest.mimeType) {
    throw new ApiError('FORBIDDEN', 'Ảnh đã được gắn với một yêu cầu kiểm khác');
  }
  return { fileKey, duplicate: true };
}

export async function readCloudinaryManifest(fileKey: string): Promise<UploadManifest | null> {
  const credentials = requireCredentials();
  const { publicId } = parsePhotoKey(fileKey);
  const url = `${apiRoot(credentials)}/resources/image/${deliveryType}/${publicId}?context=true`;
  const response = await requestCloudinary(url, { headers: basicAuth(credentials) }, 'manifest');
  if (response.status === 404) return null;
  const resource = resourceSchema.safeParse(await readJson(response));
  const encoded = resource.success ? resource.data.context.custom[contextKey] : undefined;
  try {
    if (!encoded) throw new Error('Thiếu thông tin ràng buộc của ảnh kiểm');
    const decoded: unknown = JSON.parse(Buffer.from(encoded, 'base64url').toString());
    return uploadManifestSchema.parse(decoded);
  } catch {
    throw new ApiError('INTERNAL', 'Thông tin ảnh kiểm trên Cloudinary không hợp lệ');
  }
}

export async function readCloudinaryPhoto(fileKey: string): Promise<Buffer | null> {
  const credentials = requireCredentials();
  const { publicId, extension } = parsePhotoKey(fileKey);
  const name = `${publicId}${extension}`;
  // Chữ ký URL phân phối theo Cloudinary. URL chỉ được dùng từ máy chủ API.
  const signature = createHash('sha1').update(name + credentials.apiSecret).digest('base64url').slice(0, 8);
  const url = `https://res.cloudinary.com/${credentials.cloudName}/image/${deliveryType}/s--${signature}--/${name}`;
  const response = await requestCloudinary(url, {}, 'photo');
  if (response.status === 404) return null;
  if (!response.ok) throw new ApiError('INTERNAL', `Không đọc được ảnh từ Cloudinary (HTTP ${response.status})`);
  try {
    return Buffer.from(await response.arrayBuffer());
  } catch {
    throw new ApiError('INTERNAL', 'Kết nối bị gián đoạn khi đọc ảnh từ Cloudinary');
  }
}

function parsePhotoKey(fileKey: string): { publicId: string; extension: string } {
  const match = /^inspections\/cloudinary\/([0-9a-f-]{36})(\.(?:jpg|png|webp))$/i.exec(fileKey);
  if (!match || !uploadManifestSchema.shape.clientUuid.safeParse(match[1]).success) {
    throw new ApiError('VALIDATION', 'Khóa ảnh kiểm trên Cloudinary không hợp lệ');
  }
  return { publicId: `vinacon-anh-kiem-${match[1]}`, extension: match[2]! };
}

function requireCredentials(): CloudinaryConfig {
  if (!config.CLOUDINARY_URL) throw new ApiError('INTERNAL', 'Máy chủ chưa cấu hình Cloudinary để đọc ảnh kiểm');
  return config.CLOUDINARY_URL;
}

function apiRoot(credentials: CloudinaryConfig): string {
  return `https://api.cloudinary.com/v1_1/${credentials.cloudName}`;
}

function basicAuth({ apiKey, apiSecret }: CloudinaryConfig): Record<string, string> {
  return { Authorization: `Basic ${Buffer.from(`${apiKey}:${apiSecret}`).toString('base64')}` };
}

async function requestCloudinary(
  url: string,
  options: RequestInit = {},
  operation: 'upload' | 'manifest' | 'photo',
): Promise<Response> {
  try {
    return await fetch(url, { ...options, redirect: 'error', signal: AbortSignal.timeout(15_000) });
  } catch (error) {
    const errorMessage = error instanceof Error ? `${error.name}: ${error.message}` : 'Lỗi không xác định';
    console.error('[Cloudinary] Request failed', {
      operation,
      hostname: new URL(url).hostname,
      error: errorMessage,
    });
    throw new ApiError('INTERNAL', 'Không kết nối được dịch vụ lưu ảnh Cloudinary');
  }
}

async function readJson(response: Response): Promise<unknown> {
  if (!response.ok) throw new ApiError('INTERNAL', `Dịch vụ lưu ảnh Cloudinary báo lỗi HTTP ${response.status}`);
  try {
    return await response.json();
  } catch {
    throw new ApiError('INTERNAL', 'Cloudinary trả về thông tin ảnh kiểm không hợp lệ');
  }
}
