import { ApiError } from '../db/errors';

export function parseIdList(value: string | undefined): string[] | null {
  if (value === undefined) return null;
  if (value.trim() === '') return [];

  const ids = value.split(',').map((item) => item.trim());
  if (ids.some((id) => !/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id)))) {
    throw new ApiError('VALIDATION', 'Danh sách mã không hợp lệ');
  }
  return [...new Set(ids)];
}
