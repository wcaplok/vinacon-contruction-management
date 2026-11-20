import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { basename, extname, resolve, sep } from 'node:path';
import { requireContext } from '../authz/authorize';
import { ApiError } from '../db/errors';
import { config } from '../config';
import { uploadCloudinaryPhoto, type UploadManifest } from '../services/cloudinary-photos';
import type { CommandHandler } from './types';

const maxPhotoBytes = 1_000_000;
const extensions = new Map([
  ['image/jpeg', '.jpg'],
  ['image/png', '.png'],
  ['image/webp', '.webp'],
]);

export const PHOTO_UPLOAD: CommandHandler<'PHOTO_UPLOAD'> = async (rawCtx, input) => {
  const ctx = requireContext(rawCtx);
  const requestId = input.requestId;
  const deviceTime = input.deviceTime;
  if (typeof requestId !== 'number' || !Number.isSafeInteger(requestId) || requestId <= 0
    || typeof deviceTime !== 'string' || !Number.isFinite(new Date(deviceTime).getTime())) {
    throw new ApiError('VALIDATION', 'Thiếu yêu cầu kiểm hoặc thời điểm chụp của ảnh');
  }
  if (input.file.size === 0 || input.file.size > maxPhotoBytes) {
    throw new ApiError('VALIDATION', 'Ảnh phải có dung lượng không quá 1 MB');
  }
  const bytes = Buffer.from(await input.file.arrayBuffer());
  const mimeType = detectMime(bytes);
  const extension = extensions.get(mimeType);
  if (!extension) throw new ApiError('VALIDATION', 'Định dạng ảnh chỉ nhận JPEG, PNG hoặc WebP');

  const sha256 = createHash('sha256').update(bytes).digest('hex');
  const storageRoot = resolve(config.STORAGE_DIR);
  const inspectionsRoot = resolve(storageRoot, 'inspections');
  const existing = await findUploadedFile(inspectionsRoot, input.clientUuid);
  if (existing) {
    const priorBytes = await readFile(existing.absolutePath);
    const priorSha = createHash('sha256').update(priorBytes).digest('hex');
    if (priorSha !== sha256) throw new ApiError('CONFLICT', 'Mã ảnh này đã được dùng cho tệp khác');
    await assertManifest(existing.absolutePath, {
      clientUuid: input.clientUuid,
      requestId,
      accountId: ctx.accountId,
      deviceTime,
      sha256,
      sizeBytes: priorBytes.byteLength,
      mimeType: detectMime(priorBytes),
    });
    return { ok: true, duplicate: true, data: photoData(existing.fileKey, priorSha, priorBytes.byteLength, detectMime(priorBytes)) };
  }

  if (config.CLOUDINARY_URL) {
    const uploaded = await uploadCloudinaryPhoto(bytes, extension, {
      clientUuid: input.clientUuid, requestId, accountId: ctx.accountId, deviceTime,
      sha256, sizeBytes: bytes.byteLength, mimeType,
    });
    return {
      ok: true,
      ...(uploaded.duplicate ? { duplicate: true } : {}),
      data: photoData(uploaded.fileKey, sha256, bytes.byteLength, mimeType),
    };
  }

  const now = new Date();
  const fileKey = `inspections/${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, '0')}/${input.clientUuid}${extension}`;
  const absolutePath = resolve(storageRoot, fileKey);
  if (!absolutePath.startsWith(`${storageRoot}${sep}`)) throw new ApiError('VALIDATION', 'Đường dẫn ảnh không hợp lệ');
  await mkdir(resolve(absolutePath, '..'), { recursive: true });
  try {
    await writeFile(absolutePath, bytes, { flag: 'wx' });
  } catch (error) {
    const retry = await findUploadedFile(inspectionsRoot, input.clientUuid);
    if (!retry) throw error;
    const retryBytes = await readFile(retry.absolutePath);
    const retrySha = createHash('sha256').update(retryBytes).digest('hex');
    if (retrySha !== sha256) throw new ApiError('CONFLICT', 'Mã ảnh này đã được dùng cho tệp khác');
    await assertManifest(retry.absolutePath, {
      clientUuid: input.clientUuid,
      requestId,
      accountId: ctx.accountId,
      deviceTime,
      sha256,
      sizeBytes: retryBytes.byteLength,
      mimeType: detectMime(retryBytes),
    });
    return { ok: true, duplicate: true, data: photoData(retry.fileKey, retrySha, retryBytes.byteLength, detectMime(retryBytes)) };
  }
  await writeManifest(absolutePath, {
    clientUuid: input.clientUuid,
    requestId,
    accountId: ctx.accountId,
    deviceTime,
    sha256,
    sizeBytes: bytes.byteLength,
    mimeType,
  });
  return { ok: true, data: photoData(fileKey, sha256, bytes.byteLength, mimeType) };
};

async function assertManifest(absolutePath: string, expected: UploadManifest): Promise<void> {
  const sidecar = `${absolutePath}.json`;
  let stored: UploadManifest | null = null;
  try {
    stored = JSON.parse(await readFile(sidecar, 'utf8')) as UploadManifest;
  } catch {
    await writeManifest(absolutePath, expected);
    return;
  }
  if (stored.clientUuid !== expected.clientUuid || stored.requestId !== expected.requestId
    || stored.accountId !== expected.accountId || stored.sha256 !== expected.sha256
    || stored.deviceTime !== expected.deviceTime || stored.sizeBytes !== expected.sizeBytes || stored.mimeType !== expected.mimeType) {
    throw new ApiError('FORBIDDEN', 'Ảnh đã được gắn với một yêu cầu kiểm khác');
  }
}

async function writeManifest(absolutePath: string, manifest: UploadManifest): Promise<void> {
  try {
    await writeFile(`${absolutePath}.json`, JSON.stringify(manifest), { flag: 'wx' });
  } catch (error) {
    const code = (error as { code?: string }).code;
    if (code !== 'EEXIST') throw error;
    const stored = JSON.parse(await readFile(`${absolutePath}.json`, 'utf8')) as UploadManifest;
    if (stored.clientUuid !== manifest.clientUuid || stored.requestId !== manifest.requestId
      || stored.accountId !== manifest.accountId || stored.deviceTime !== manifest.deviceTime
      || stored.sha256 !== manifest.sha256 || stored.sizeBytes !== manifest.sizeBytes || stored.mimeType !== manifest.mimeType) {
      throw new ApiError('FORBIDDEN', 'Ảnh đã được gắn với một yêu cầu kiểm khác');
    }
  }
}

function photoData(fileKey: string, sha256: string, sizeBytes: number, mimeType: string) {
  return { fileKey, sha256, sizeBytes, mimeType };
}

function detectMime(bytes: Uint8Array): string {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47
    && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a) return 'image/png';
  if (bytes.length >= 12 && Buffer.from(bytes.slice(0, 4)).toString() === 'RIFF'
    && Buffer.from(bytes.slice(8, 12)).toString() === 'WEBP') return 'image/webp';
  return 'application/octet-stream';
}

async function findUploadedFile(root: string, clientUuid: string): Promise<{ fileKey: string; absolutePath: string } | null> {
  let entries;
  try {
    entries = await readdir(root, { withFileTypes: true });
  } catch {
    return null;
  }
  for (const entry of entries) {
    const absolutePath = resolve(root, entry.name);
    if (entry.isDirectory()) {
      const nested = await findUploadedFile(absolutePath, clientUuid);
      if (nested) return nested;
    } else if (entry.isFile() && basename(entry.name, extname(entry.name)) === clientUuid
      && extensions.has(mimeFromExtension(extname(entry.name)))) {
      const relativePath = absolutePath.slice(resolve(config.STORAGE_DIR).length + 1).split(sep).join('/');
      return { fileKey: relativePath, absolutePath };
    }
  }
  return null;
}

function mimeFromExtension(extension: string): string {
  for (const [mime, suffix] of extensions) if (suffix === extension) return mime;
  return '';
}
