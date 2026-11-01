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

function key(requestId: number): string {
  return `inspection-draft:${requestId}`;
}

export async function readInspectionDraft(requestId: number): Promise<InspectionDraft | null> {
  const raw = await AsyncStorage.getItem(key(requestId));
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

export async function saveInspectionDraft(draft: InspectionDraft): Promise<void> {
  await AsyncStorage.setItem(key(draft.requestId), JSON.stringify({ ...draft, updatedAt: new Date().toISOString() }));
}

export async function removeInspectionDraft(requestId: number): Promise<void> {
  await AsyncStorage.removeItem(key(requestId));
}
