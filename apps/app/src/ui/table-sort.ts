export type TableSort = { key: string; direction: 'ascending' | 'descending' };
export type TableSortValue = string | number | boolean | null | undefined;

const collator = new Intl.Collator('vi', { numeric: true, sensitivity: 'accent' });

export function getNextTableSort(current: TableSort | null, key: string): TableSort {
  return { key, direction: current?.key === key && current.direction === 'ascending' ? 'descending' : 'ascending' };
}

export function sortTableRows<T>(
  rows: readonly T[], getValue: (row: T) => TableSortValue, direction: TableSort['direction'],
): T[] {
  return rows.map((row) => ({ row, value: sortValue(getValue(row)) })).sort((left, right) => {
    if (left.value === null) return right.value === null ? 0 : 1;
    if (right.value === null) return -1;
    const comparison = typeof left.value === 'number' && typeof right.value === 'number'
      ? left.value - right.value
      : collator.compare(String(left.value), String(right.value));
    return direction === 'ascending' ? comparison : -comparison;
  }).map(({ row }) => row);
}

function sortValue(value: TableSortValue): string | number | null {
  if (typeof value === 'boolean') return Number(value);
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  return value?.trim() || null;
}
