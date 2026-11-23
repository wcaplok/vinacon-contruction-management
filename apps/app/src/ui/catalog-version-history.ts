import type { CatalogStatus, ListView, ListViewCounts } from '@vinacon/shared';

export interface CatalogVersionSummary {
  id: number;
  versionNo: number;
  status: CatalogStatus;
}

const internalReferencePattern = /\b(?:TC|FR|RL|NFR|GD|TP|PH|MH|QT|DM|DP)\s*[-–]?\s*\d+\b/i;

export function catalogNoteForDisplay(note: string | null): string | null {
  const trimmed = note?.trim();
  if (!trimmed || internalReferencePattern.test(trimmed)) return null;
  return trimmed;
}

export function catalogVersionCounts(versions: readonly CatalogVersionSummary[]): ListViewCounts {
  const processed = versions.filter((version) => version.status === 'SUPERSEDED').length;
  return { open: versions.length - processed, processed, total: versions.length };
}

export function catalogVersionsForView<T extends CatalogVersionSummary>(versions: readonly T[], view: ListView): T[] {
  return versions
    .filter((version) => view === 'ALL' || (view === 'PROCESSED'
      ? version.status === 'SUPERSEDED'
      : version.status !== 'SUPERSEDED'))
    .slice()
    .sort((left, right) => right.versionNo - left.versionNo || right.id - left.id);
}
