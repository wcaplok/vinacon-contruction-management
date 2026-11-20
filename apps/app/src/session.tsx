import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type PropsWithChildren } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { MESSAGES, meSchema, type MeDto } from '@vinacon/shared';
import { ApiClientError, registerSessionInvalidHandler, runCommand, runQuery } from './api/client';
import { assignLegacyInspectionDrafts } from './offline/inspection-draft';
import { clearStoredToken, getStoredToken, isLegacyNativeSession, saveRememberedAccount, storeToken } from './session-storage';

interface SessionValue {
  token: string | null;
  me: MeDto | null;
  selectedProjectId: number | null;
  isReady: boolean;
  sessionNotice: string | null;
  acceptSession(token: string, me: MeDto, remember: boolean): Promise<void>;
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
  const activeToken = useRef<string | null>(null);

  const refreshMe = useCallback(async () => {
    const requestToken = activeToken.current;
    const result = meSchema.parse(await runQuery('ME', {}));
    if (requestToken && activeToken.current === requestToken) {
      setMe(result);
      setSelectedProjectId((current) => result.projects.some((project) => project.id === current) ? current : result.projects[0]?.id ?? null);
    }
    return result;
  }, []);

  const acceptSession = useCallback(async (newToken: string, newMe: MeDto, remember: boolean) => {
    await storeToken(newToken, remember);
    activeToken.current = newToken;
    await saveRememberedAccount(newMe, remember).catch(() => undefined);
    queryClient.clear();
    setToken(newToken);
    setMe(newMe);
    setSelectedProjectId(newMe.projects[0]?.id ?? null);
    setSessionNotice(null);
  }, [queryClient]);

  const selectProject = useCallback((projectId: number) => setSelectedProjectId(projectId), []);

  const resetSession = useCallback((notice: string | null) => {
    activeToken.current = null;
    queryClient.clear();
    setToken(null);
    setMe(null);
    setSelectedProjectId(null);
    setSessionNotice(notice);
  }, [queryClient]);

  const clearSession = useCallback((code: 'SESSION_EXPIRED' | 'UNAUTHENTICATED', requestToken: string) => {
    if (activeToken.current !== requestToken) return;
    void clearStoredToken(requestToken).catch(() => undefined);
    resetSession(code === 'SESSION_EXPIRED' ? MESSAGES.SESSION_EXPIRED : MESSAGES.SESSION_ENDED);
  }, [resetSession]);

  const clearSessionNotice = useCallback(() => setSessionNotice(null), []);

  const signOut = useCallback(async () => {
    const current = activeToken.current;
    if (!current) return;
    try {
      await runCommand('AUTH_LOGOUT', {}, current);
    } catch (error) {
      if (!(error instanceof ApiClientError) || error.status !== 401) throw error;
    }
    await clearStoredToken(current).catch(() => undefined);
    if (activeToken.current === current) resetSession(null);
  }, [resetSession]);

  useEffect(() => registerSessionInvalidHandler(clearSession), [clearSession]);

  useEffect(() => {
    let active = true;
    void (async () => {
      let stored: string | null = null;
      try {
        stored = await getStoredToken();
        if (!stored || !active) return;
        activeToken.current = stored;
        const current = meSchema.parse(await runQuery('ME', {}));
        if (!active || activeToken.current !== stored) return;
        if (isLegacyNativeSession(stored)) {
          const legacyToken = stored;
          await assignLegacyInspectionDrafts(current.accountId)
            .then(() => storeToken(legacyToken, true)).catch(() => undefined);
        }
        if (!active || activeToken.current !== stored) return;
        setToken(stored);
        setMe(current);
        setSelectedProjectId(current.projects[0]?.id ?? null);
      } catch (error) {
        if (!active) return;
        if (stored && error instanceof ApiClientError && error.status === 401) {
          clearSession(error.body.error.code === 'SESSION_EXPIRED' ? 'SESSION_EXPIRED' : 'UNAUTHENTICATED', stored);
        } else {
          resetSession('Chưa kiểm tra được phiên đã ghi nhớ. Vui lòng kiểm tra kết nối và mở lại ứng dụng.');
        }
      } finally {
        if (active) setIsReady(true);
      }
    })();
    return () => {
      active = false;
    };
  }, [clearSession, resetSession]);

  const value = useMemo(() => ({ token, me, selectedProjectId, isReady, sessionNotice, acceptSession, selectProject, refreshMe, clearSessionNotice, signOut }), [token, me, selectedProjectId, isReady, sessionNotice, acceptSession, selectProject, refreshMe, clearSessionNotice, signOut]);
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionValue {
  const value = useContext(SessionContext);
  if (!value) throw new Error('SessionProvider chưa được khởi tạo');
  return value;
}
