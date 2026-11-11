import { useEffect } from 'react';
import { AppState, Platform } from 'react-native';
import NetInfo from '@react-native-community/netinfo';
import { focusManager, onlineManager } from '@tanstack/react-query';

export function QueryActivityService() {
  useEffect(() => {
    // Web đã có sự kiện visibilitychange và online/offline của TanStack Query.
    if (Platform.OS === 'web') return;
    focusManager.setFocused(AppState.currentState === 'active');
    const state = AppState.addEventListener('change', value => focusManager.setFocused(value === 'active'));
    const unsubscribe = NetInfo.addEventListener(value => {
      onlineManager.setOnline(value.isConnected !== false && value.isInternetReachable !== false);
    });
    return () => {
      state.remove();
      unsubscribe();
      focusManager.setFocused(undefined);
    };
  }, []);
  return null;
}
