import { realpath, readFile } from 'node:fs/promises';
import { isAbsolute, resolve, sep } from 'node:path';
import { ApiError } from '../db/errors';
import { db } from '../db/kysely';
import { config } from '../config';
import { isCloudinaryPhotoKey, readCloudinaryPhoto } from '../services/cloudinary-photos';
import type { QueryHandler } from './types';

export interface PhotoContent {
  bytes: Buffer;
  mimeType: string;
}

export const PHOTO: QueryHandler<'PHOTO'> = async (_ctx, params): Promise<PhotoContent> => {
  const photo = await db.selectFrom('inspection_photo')
    .select(['file_key as fileKey', 'mime_type as mimeType'])
    .where('file_key', '=', params.fileKey)
    .executeTakeFirst();
  if (!photo) throw new ApiError('NOT_FOUND', 'Không tìm thấy tệp ảnh kiểm');

  if (isCloudinaryPhotoKey(photo.fileKey)) {
    const bytes = await readCloudinaryPhoto(photo.fileKey);
    if (!bytes) throw new ApiError('NOT_FOUND', 'Không tìm thấy tệp ảnh kiểm');
    return { bytes, mimeType: photo.mimeType };
  }

  try {
    const storageRoot = await realpath(resolve(config.STORAGE_DIR));
    const filePath = await realpath(resolve(storageRoot, photo.fileKey));
    if (!filePath.startsWith(`${storageRoot}${sep}`) || isAbsolute(photo.fileKey)) {
      throw new ApiError('NOT_FOUND', 'Không tìm thấy tệp ảnh kiểm');
    }
    return { bytes: await readFile(filePath), mimeType: photo.mimeType };
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError('NOT_FOUND', 'Không tìm thấy tệp ảnh kiểm');
  }
};
