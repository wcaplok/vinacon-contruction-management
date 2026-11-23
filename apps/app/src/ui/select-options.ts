import type { SelectOption } from './SelectField';

export function getSelectOptions(options: SelectOption[], search: string, allOptionValue: string | undefined) {
  const pinned = allOptionValue === undefined ? undefined : options.find((option) => option.value === allOptionValue);
  const query = normalizeSearchText(search);
  const items = options.filter((option) => option !== pinned && (!query || normalizeSearchText(option.label).includes(query)));
  return { pinned, items };
}

export function normalizeSearchText(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase().trim();
}
