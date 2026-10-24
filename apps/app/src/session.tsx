import { createContext, useCallback, useContext, useEffect, useMemo, useState, type PropsWithChildren } from 'react';
import { meSchema, type MeDto } from '@vinacon/shared';
import { runCommand, runQuery } from './api/client';
import { clearStoredToken, getStoredToken, storeToken } from './session-storage';

interface SessionValue {
  token: string | null;
  me: MeDto | null;
  selectedProjectId: number | null;
  isReady: boolean;
  acceptSession(token: string, me: MeDto): Promise<void>;
  selectProject(projectId: number): void;
  refreshMe(): Promise<MeDto>;
  signOut(): Promise<void>;
}

const SessionContext = createContext<SessionValue | null>(null);

export function SessionProvider({ children }: PropsWithChildren) {
  const [token, setToken] = useState<string | null>(null);
  const [me, setMe] = useState<MeDto | null>(null);
  const [selectedProjectId, setSelectedProjectId] = useState<number | null>(null);
  const [isReady, setIsReady] = useState(false);

  const refreshMe = useCallback(async () => {
    const result = meSchema.parse(await runQuery('ME', {}));
    setMe(result);
    setSelectedProjectId((current) => result.projects.some((project) => project.id === current) ? current : result.projects[0]?.id ?? null);
    return result;
  }, []);

  const acceptSession = useCallback(async (newToken: string, newMe: MeDto) => {
    await storeToken(newToken);
    setToken(newToken);
    setMe(newMe);
    setSelectedProjectId(newMe.projects[0]?.id ?? null);
  }, []);

  const selectProject = useCallback((projectId: number) => setSelectedProjectId(projectId), []);

  const signOut = useCallback(async () => {
    await runCommand('AUTH_LOGOUT', {});
    await clearStoredToken();
    setToken(null);
    setMe(null);
  }, []);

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

  const value = useMemo(() => ({ token, me, selectedProjectId, isReady, acceptSession, selectProject, refreshMe, signOut }), [token, me, selectedProjectId, isReady, acceptSession, selectProject, refreshMe, signOut]);
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionValue {
  const value = useContext(SessionContext);
  if (!value) throw new Error('SessionProvider chưa được khởi tạo');
  return value;
}
