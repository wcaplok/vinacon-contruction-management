import AsyncStorage from '@react-native-async-storage/async-storage';

export interface InspectionPhotoDraft {
  clientUuid: string;
  localUri: string;
  criterionId?: number;
  takenAt: string;
}

export interface InspectionDraft {
  requestId: number;
  criteria: Record<number, { result?: 'PASS' | 'FAIL'; defectDescription: string }>;
  remark: string;
  photos: InspectionPhotoDraft[];
  updatedAt: string;
  cachedDetail?: unknown;
}

const legacyOwnerKey = 'inspection-draft:legacy-owner';

function legacyKey(requestId: number): string {
  return `inspection-draft:${requestId}`;
}

function key(accountId: number, requestId: number): string {
  return `inspection-draft:${accountId}:${requestId}`;
}

export async function assignLegacyInspectionDrafts(accountId: number): Promise<void> {
  if (await AsyncStorage.getItem(legacyOwnerKey) === null) {
    await AsyncStorage.setItem(legacyOwnerKey, String(accountId));
  }
}

export async function readInspectionDraft(accountId: number, requestId: number): Promise<InspectionDraft | null> {
  const scoped = await AsyncStorage.getItem(key(accountId, requestId));
  const raw = scoped ?? (await AsyncStorage.getItem(legacyOwnerKey) === String(accountId)
    ? await AsyncStorage.getItem(legacyKey(requestId)) : null);
  if (!raw) return null;
  try {
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== 'object' || !('requestId' in value) || !('criteria' in value)
      || !('photos' in value) || !Array.isArray(value.photos)) return null;
    return value as InspectionDraft;
  } catch {
    return null;
  }
}

export async function saveInspectionDraft(accountId: number, draft: InspectionDraft): Promise<void> {
  await AsyncStorage.setItem(key(accountId, draft.requestId), JSON.stringify({ ...draft, updatedAt: new Date().toISOString() }));
}

export async function removeInspectionDraft(accountId: number, requestId: number): Promise<void> {
  if (await AsyncStorage.getItem(legacyOwnerKey) === String(accountId)) {
    await AsyncStorage.removeItem(legacyKey(requestId));
  }
  await AsyncStorage.removeItem(key(accountId, requestId));
}
