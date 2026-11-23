import { useCallback, useEffect, useState } from 'react';
import { Platform } from 'react-native';
import type { TableSort } from './table-sort';

type Selection = { key: string; value: TableSort | null };

function readSort(key: string): TableSort | null {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return null;
  try {
    const value: unknown = JSON.parse(window.localStorage.getItem(key) ?? 'null');
    if (typeof value !== 'object' || value === null) return null;
    const record = value as Record<string, unknown>;
    const sortableFields = ['code', 'name', 'area', 'crew', 'status', 'startDate', 'due'];
    return sortableFields.includes(String(record.key))
      && (record.direction === 'ascending' || record.direction === 'descending')
      ? { key: String(record.key), direction: record.direction }
      : null;
  } catch {
    return null;
  }
}

export function useBrowserTaskSort(key: string): [TableSort | null, (sort: TableSort | null) => void] {
  const [selection, setSelection] = useState<Selection>(() => ({ key, value: readSort(key) }));
  const sort = selection.key === key ? selection.value : readSort(key);

  useEffect(() => {
    setSelection({ key, value: readSort(key) });
  }, [key]);

  const changeSort = useCallback((value: TableSort | null) => {
    setSelection({ key, value });
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      try {
        if (value) window.localStorage.setItem(key, JSON.stringify(value));
        else window.localStorage.removeItem(key);
      } catch {
        // Bộ nhớ trình duyệt có thể bị tắt; sắp xếp vẫn áp dụng trong màn hình hiện tại.
      }
    }
  }, [key]);

  return [sort, changeSort];
}
