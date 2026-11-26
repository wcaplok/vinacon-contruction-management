import AsyncStorage from '@react-native-async-storage/async-storage';

export type OverviewCacheEntry = {
  overview: unknown;
  structure: unknown;
};

function getKey(accountId: number, projectId: number, scopeKey: string): string {
  return `vinacon:overview-cache:v1:${accountId}:${projectId}:${scopeKey}`;
}

export async function readOverviewCache(
  accountId: number,
  projectId: number,
  scopeKey: string,
): Promise<OverviewCacheEntry | null> {
  try {
    const raw = await AsyncStorage.getItem(getKey(accountId, projectId, scopeKey));
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return null;
    const entry = parsed as Record<string, unknown>;
    if (!('overview' in entry) || !('structure' in entry)) return null;
    return { overview: entry.overview, structure: entry.structure };
  } catch {
    return null;
  }
}

export async function writeOverviewCache(
  accountId: number,
  projectId: number,
  scopeKey: string,
  entry: OverviewCacheEntry,
): Promise<void> {
  try {
    await AsyncStorage.setItem(getKey(accountId, projectId, scopeKey), JSON.stringify(entry));
  } catch {
    // Bộ nhớ đệm ngoại tuyến không được chặn việc xem số liệu vừa tải.
  }
}
