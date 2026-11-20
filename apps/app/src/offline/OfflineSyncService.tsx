import { useEffect } from 'react';
import { AppState, Platform } from 'react-native';
import NetInfo from '@react-native-community/netinfo';
import { useQueryClient } from '@tanstack/react-query';
import { useSession } from '../session';
import { readOutbox, subscribeOutbox } from './queue';
import { flushOutbox } from './sync';

export function OfflineSyncService() {
  const { me, token } = useSession();
  const queryClient = useQueryClient();

  useEffect(() => {
    if (Platform.OS === 'web' || !me) return;
    let active = true;
    const syncIfOnline = async () => {
      const state = await NetInfo.fetch();
      if (!active || state.isConnected === false || state.isInternetReachable === false) return;
      const queue = await readOutbox(me.accountId);
      if (!queue.some((item) => item.status === 'PENDING' || item.status === 'SENDING')) return;
      if (!active) return;
      await flushOutbox(me.accountId, token);
      if (active) {
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ['TASK'] }),
          queryClient.invalidateQueries({ queryKey: ['MY_CREW_TASKS'] }),
        ]);
      }
    };
    void syncIfOnline();
    const unsubscribeNetwork = NetInfo.addEventListener((state) => {
      if (state.isConnected !== false && state.isInternetReachable !== false) void syncIfOnline();
    });
    const unsubscribeQueue = subscribeOutbox((accountId) => {
      if (accountId === me.accountId) void syncIfOnline();
    });
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active') void syncIfOnline();
    });
    const timer = setInterval(() => void syncIfOnline(), 60_000);
    return () => {
      active = false;
      unsubscribeNetwork();
      unsubscribeQueue();
      appState.remove();
      clearInterval(timer);
    };
  }, [me, token, queryClient]);

  return null;
}
