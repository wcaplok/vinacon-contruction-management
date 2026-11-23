import { useCallback, useEffect, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { Platform } from 'react-native';
import type { ListView } from '@vinacon/shared';

type Selection = { key: string; view: ListView };

function readView(key: string): ListView {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return 'OPEN';
  try {
    const stored = window.localStorage.getItem(key);
    return stored === 'PROCESSED' || stored === 'ALL' ? stored : 'OPEN';
  } catch {
    return 'OPEN';
  }
}

export function useRetainedListView(storageKey: string): [ListView, (view: ListView) => void] {
  const [selection, setSelection] = useState<Selection>(() => ({ key: storageKey, view: readView(storageKey) }));
  const view = selection.key === storageKey ? selection.view : readView(storageKey);

  useEffect(() => {
    setSelection({ key: storageKey, view: readView(storageKey) });
  }, [storageKey]);

  useFocusEffect(useCallback(() => {
    if (Platform.OS !== 'web') setSelection({ key: storageKey, view: 'OPEN' });
  }, [storageKey]));

  const changeView = useCallback((next: ListView) => {
    setSelection({ key: storageKey, view: next });
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(storageKey, next);
      } catch {
        // Bộ nhớ trình duyệt có thể bị tắt; lựa chọn vẫn dùng được trong màn hình hiện tại.
      }
    }
  }, [storageKey]);

  return [view, changeView];
}
