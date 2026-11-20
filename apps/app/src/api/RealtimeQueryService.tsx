import { useEffect } from 'react';
import { fetch } from 'expo/fetch';
import { focusManager, onlineManager, useQueryClient } from '@tanstack/react-query';
import { QUERIES } from '@vinacon/shared';
import { useSession } from '../session';
import { getApiUrl, notifySessionInvalid } from './client';
import { invalidateChangedQueries, QueryStreamParser } from './query-stream';

export function RealtimeQueryService() {
  const { token, me, refreshMe } = useSession();
  const client = useQueryClient();
  const channel = me?.channel;
  const mustChangePassword = me?.mustChangePassword;
  const projectKey = me?.projects.map(project => project.id).sort((a, b) => a - b).join(',');

  useEffect(() => {
    if (!token || !channel || mustChangePassword) return;
    let connection: AbortController | undefined;
    let stopped = false;
    const connect = async (signal: AbortSignal) => {
      let failures = 0;
      while (!signal.aborted) {
        try {
          const response = await fetch(getApiUrl(QUERIES.NOTIFICATIONS.path), {
            headers: { Authorization: `Bearer ${token}`, 'X-Channel': channel, Accept: 'text/event-stream' }, signal,
          });
          if (response.status === 401) {
            if (!signal.aborted) notifySessionInvalid('UNAUTHENTICATED', token);
            return;
          }
          if (response.status === 403) return;
          if (!response.ok || !response.body || !response.headers.get('content-type')?.includes('text/event-stream')) {
            throw new Error('Không mở được kết nối cập nhật');
          }
          failures = 0;
          const reader = response.body.getReader();
          const decoder = new TextDecoder();
          const parser = new QueryStreamParser();
          try {
            while (!signal.aborted) {
              const part = await reader.read();
              if (part.done) break;
              for (const changes of parser.push(decoder.decode(part.value, { stream: true }))) {
                if (signal.aborted) break;
                if (changes.queries.includes('ME')) void refreshMe().catch(() => undefined);
                void invalidateChangedQueries(client, changes).catch(() => undefined);
              }
            }
          } finally {
            await reader.cancel().catch(() => undefined);
          }
        } catch {
          // Dữ liệu đang có vẫn được giữ; kết nối lại có lùi thời gian khi mạng lỗi.
        }
        if (signal.aborted) return;
        const delay = Math.min(30_000, 1_000 * 2 ** Math.min(failures++, 5)) + Math.random() * 500;
        await new Promise<void>(resolve => {
          const finish = () => { clearTimeout(timer); signal.removeEventListener('abort', finish); resolve(); };
          const timer = setTimeout(finish, delay);
          signal.addEventListener('abort', finish, { once: true });
          if (signal.aborted) finish();
        });
      }
    };
    const update = () => {
      const active = !stopped && focusManager.isFocused() && onlineManager.isOnline();
      if (!active) { connection?.abort(); connection = undefined; }
      else if (!connection) {
        connection = new AbortController();
        void connect(connection.signal);
      }
    };
    const unfocus = focusManager.subscribe(update);
    const offline = onlineManager.subscribe(update);
    update();
    return () => { stopped = true; connection?.abort(); unfocus(); offline(); };
  }, [token, channel, projectKey, mustChangePassword, client, refreshMe]);
  return null;
}
