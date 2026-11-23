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

export function getMobileDropdownHeight(optionCount: number, hasSearch: boolean, screenHeight: number): number {
  const optionHeight = 48;
  const searchHeight = hasSearch ? 65 : 0;
  const contentHeight = Math.max(64, Math.max(1, optionCount) * optionHeight + searchHeight + 8);
  const screenLimit = Math.max(1, screenHeight * 0.7);
  return Math.min(contentHeight, screenLimit);
}
