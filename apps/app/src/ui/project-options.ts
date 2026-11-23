import type { MeDto } from '@vinacon/shared';
import { normalizeSearchText } from './select-options';

type Project = Pick<MeDto['projects'][number], 'id' | 'code' | 'name' | 'status'>;

export function projectOptions(projects: readonly Project[], search: string) {
  const query = normalizeSearchText(search);
  return query ? projects.filter(p => normalizeSearchText(p.code + ' ' + p.name).includes(query)) : projects;
}

export function availableProjectId(projects: readonly Project[], preferredId: number | null) {
  if (projects.some(p => p.id === preferredId)) return preferredId;
  return projects[0]?.id ?? null;
}
