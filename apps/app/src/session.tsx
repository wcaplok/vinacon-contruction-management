import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type PropsWithChildren } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { MESSAGES, meSchema, type MeDto } from '@vinacon/shared';
import { endSessionToken, restoreRememberedAccount, signInWithPassword } from './api/auth';
import { ApiClientError, registerSessionInvalidHandler, runQuery } from './api/client';
import { assignLegacyInspectionDrafts } from './offline/inspection-draft';
import {
  clearRememberedToken, clearStoredToken, getRememberedToken, getStoredToken,
  isLegacyNativeSession, readLastProject, rememberActiveAccount, saveLastProject, storeToken,
} from './session-storage';
import { availableProjectId } from './ui/project-options';

interface SessionValue {
  token: string | null;
  me: MeDto | null;
  selectedProjectId: number | null;
  isReady: boolean;
  sessionNotice: string | null;
  acceptSession(token: string, me: MeDto, remember: boolean): Promise<void>;
  signInToAccount(phone: string, password: string): Promise<void>;
  resumeAccount(phone: string): Promise<boolean>;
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
  const accountChange = useRef<{ previousToken: string | null } | null>(null);

  const refreshMe = useCallback(async () => {
    const requestToken = activeToken.current;
    if (!requestToken) throw new Error(MESSAGES.SESSION_ENDED);
    const result = meSchema.parse(await runQuery('ME', {}, undefined, requestToken));
    if (requestToken && activeToken.current === requestToken) {
      setMe(result);
      setSelectedProjectId((current) => availableProjectId(result.projects, current));
    }
    return result;
  }, []);

  const acceptSession = useCallback(async (newToken: string, newMe: MeDto, remember: boolean) => {
    await storeToken(newToken, remember, newMe);
    const preferred = await readLastProject(newMe.accountId).catch(() => null);
    activeToken.current = newToken;
    queryClient.clear();
    setToken(newToken);
    setMe(newMe);
    setSelectedProjectId(availableProjectId(newMe.projects, preferred));
    setSessionNotice(null);
  }, [queryClient]);

  const selectProject = useCallback((projectId: number) => {
    if (!me?.projects.some(project => project.id === projectId)) return;
    setSelectedProjectId(projectId);
    void saveLastProject(me.accountId, projectId).catch(() => undefined);
  }, [me]);

  const resetSession = useCallback((notice: string | null) => {
    activeToken.current = null;
    queryClient.clear();
    setToken(null);
    setMe(null);
    setSelectedProjectId(null);
    setSessionNotice(notice);
  }, [queryClient]);

  const clearSession = useCallback((code: 'SESSION_EXPIRED' | 'UNAUTHENTICATED', requestToken: string) => {
    if (activeToken.current !== requestToken || accountChange.current?.previousToken === requestToken) return;
    void clearStoredToken(requestToken).catch(() => undefined);
    resetSession(code === 'SESSION_EXPIRED' ? MESSAGES.SESSION_EXPIRED : MESSAGES.SESSION_ENDED);
  }, [resetSession]);

  const clearSessionNotice = useCallback(() => setSessionNotice(null), []);

  const changeAccount = useCallback(async (authenticate: () => Promise<{ token: string; me: MeDto } | null>) => {
    const previousToken = activeToken.current;
    if (accountChange.current) throw new Error(MESSAGES.SESSION_ENDED);
    accountChange.current = { previousToken };
    try {
      const previousSaved = me && await getRememberedToken(me.phone) === previousToken;
      const next = await authenticate();
      if (!next) return false;
      if (activeToken.current !== previousToken) throw new Error(MESSAGES.SESSION_ENDED);
      await acceptSession(next.token, next.me, true);
      if (previousToken && !previousSaved) {
        void endSessionToken(previousToken).catch(() => undefined);
      }
      return true;
    } finally {
      accountChange.current = null;
    }
  }, [acceptSession, me]);

  const signInToAccount = useCallback(async (phone: string, password: string) => {
    let issuedToken: string | undefined;
    try {
      await changeAccount(async () => {
        const next = await signInWithPassword(phone, password);
        issuedToken = next.token;
        return next;
      });
    } catch (error) {
      if (issuedToken) {
        void endSessionToken(issuedToken).catch(() => undefined);
        void clearRememberedToken(phone, issuedToken).catch(() => undefined);
      }
      throw error;
    }
  }, [changeAccount]);

  const resumeAccount = useCallback((phone: string) => (
    changeAccount(() => restoreRememberedAccount(phone))
  ), [changeAccount]);

  const signOut = useCallback(async () => {
    const current = activeToken.current;
    if (!current || accountChange.current) return;
    accountChange.current = { previousToken: current };
    try {
      await endSessionToken(current);
      await clearStoredToken(current, me?.phone).catch(() => undefined);
      if (activeToken.current === current) resetSession(null);
    } finally {
      accountChange.current = null;
    }
  }, [me?.phone, resetSession]);

  useEffect(() => registerSessionInvalidHandler(clearSession), [clearSession]);

  useEffect(() => {
    let active = true;
    void (async () => {
      let stored: string | null = null;
      try {
        stored = await getStoredToken();
        if (!stored || !active) return;
        activeToken.current = stored;
        const current = meSchema.parse(await runQuery('ME', {}, undefined, stored));
        if (!active || activeToken.current !== stored) return;
        if (isLegacyNativeSession(stored)) {
          const legacyToken = stored;
          await assignLegacyInspectionDrafts(current.accountId)
            .then(() => storeToken(legacyToken, true)).catch(() => undefined);
        }
        await rememberActiveAccount(current, stored).catch(() => undefined);
        const preferred = await readLastProject(current.accountId).catch(() => null);
        if (!active || activeToken.current !== stored) return;
        setToken(stored);
        setMe(current);
        setSelectedProjectId(availableProjectId(current.projects, preferred));
      } catch (error) {
        if (!active) return;
        if (stored && error instanceof ApiClientError && error.status === 401) {
          clearSession(error.body.error.code === 'SESSION_EXPIRED' ? 'SESSION_EXPIRED' : 'UNAUTHENTICATED', stored);
        } else {
          resetSession('Chưa kiểm tra được phiên đã lưu. Vui lòng kiểm tra kết nối rồi thử lại.');
        }
      } finally {
        if (active) setIsReady(true);
      }
    })();
    return () => {
      active = false;
    };
  }, [clearSession, resetSession]);

  const value = useMemo(
    () => ({ token, me, selectedProjectId, isReady, sessionNotice, acceptSession, signInToAccount, resumeAccount, selectProject, refreshMe, clearSessionNotice, signOut }),
    [token, me, selectedProjectId, isReady, sessionNotice, acceptSession, signInToAccount, resumeAccount, selectProject, refreshMe, clearSessionNotice, signOut],
  );
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionValue {
  const value = useContext(SessionContext);
  if (!value) throw new Error('SessionProvider chưa được khởi tạo');
  return value;
}
