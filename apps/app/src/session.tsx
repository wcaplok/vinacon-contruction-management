import { createContext, useCallback, useContext, useEffect, useMemo, useState, type PropsWithChildren } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { MESSAGES, meSchema, type MeDto } from '@vinacon/shared';
import { registerSessionInvalidHandler, runCommand, runQuery } from './api/client';
import { clearStoredToken, getStoredToken, storeToken } from './session-storage';

interface SessionValue {
  token: string | null;
  me: MeDto | null;
  selectedProjectId: number | null;
  isReady: boolean;
  sessionNotice: string | null;
  acceptSession(token: string, me: MeDto): Promise<void>;
  selectProject(projectId: number): void;
  refreshMe(): Promise<MeDto>;
  clearSessionNotice(): void;
  signOut(): Promise<void>;
}

const SessionContext = createContext<SessionValue | null>(null);

export function SessionProvider({ children }: PropsWithChildren) {
  const queryClient = useQueryClient();
  const [token, setToken] = useState<string | null>(null);
  const [me, setMe] = useState<MeDto | null>(null);
  const [selectedProjectId, setSelectedProjectId] = useState<number | null>(null);
  const [isReady, setIsReady] = useState(false);
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);

  const refreshMe = useCallback(async () => {
    const result = meSchema.parse(await runQuery('ME', {}));
    setMe(result);
    setSelectedProjectId((current) => result.projects.some((project) => project.id === current) ? current : result.projects[0]?.id ?? null);
    return result;
  }, []);

  const acceptSession = useCallback(async (newToken: string, newMe: MeDto) => {
    await storeToken(newToken);
    queryClient.clear();
    setToken(newToken);
    setMe(newMe);
    setSelectedProjectId(newMe.projects[0]?.id ?? null);
    setSessionNotice(null);
  }, [queryClient]);

  const selectProject = useCallback((projectId: number) => setSelectedProjectId(projectId), []);

  const clearSession = useCallback((code: 'SESSION_EXPIRED' | 'UNAUTHENTICATED') => {
    void clearStoredToken().catch(() => undefined);
    queryClient.clear();
    setToken(null);
    setMe(null);
    setSelectedProjectId(null);
    setSessionNotice(code === 'SESSION_EXPIRED' ? MESSAGES.SESSION_EXPIRED : MESSAGES.SESSION_ENDED);
  }, [queryClient]);

  const clearSessionNotice = useCallback(() => setSessionNotice(null), []);

  const signOut = useCallback(async () => {
    await runCommand('AUTH_LOGOUT', {});
    await clearStoredToken();
    queryClient.clear();
    setToken(null);
    setMe(null);
    setSelectedProjectId(null);
    setSessionNotice(null);
  }, [queryClient]);

  useEffect(() => registerSessionInvalidHandler(clearSession), [clearSession]);

  useEffect(() => {
    let active = true;
    void (async () => {
      const stored = await getStoredToken();
      if (stored) {
        setToken(stored);
        try {
          const current = meSchema.parse(await runQuery('ME', {}));
          if (active) {
            setMe(current);
            setSelectedProjectId(current.projects[0]?.id ?? null);
          }
        } catch {
          await clearStoredToken();
          if (active) setToken(null);
        }
      }
      if (active) setIsReady(true);
    })();
    return () => {
      active = false;
    };
  }, []);

  const value = useMemo(() => ({ token, me, selectedProjectId, isReady, sessionNotice, acceptSession, selectProject, refreshMe, clearSessionNotice, signOut }), [token, me, selectedProjectId, isReady, sessionNotice, acceptSession, selectProject, refreshMe, clearSessionNotice, signOut]);
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionValue {
  const value = useContext(SessionContext);
  if (!value) throw new Error('SessionProvider chưa được khởi tạo');
  return value;
}
