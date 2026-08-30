'use client';

import React, {
  createContext,
  useContext,
  useEffect,
  useState,
  useCallback,
  useMemo,
  useRef,
  type ReactNode,
} from 'react';
import { usePathname } from 'next/navigation';
import { useTelegram } from './provider';
import { apiClient, ApiError } from './api';
import { useTokenExpiry, getTokenTimeRemaining } from './session';
import type { AuthState, AuthUser, LoginResponse } from './types';

interface AuthContextValue extends AuthState {
  login: () => Promise<void>;
  logout: () => Promise<void>;
  refreshToken: () => Promise<string | null>;
  /** Re-fetch the current user from /auth/verify and update context. */
  refreshUser: () => Promise<void>;
  tokenTimeRemaining: number | null;
}

const defaultAuthContext: AuthContextValue = {
  isAuthenticated: false,
  isLoading: true,
  accessToken: null,
  user: null,
  error: null,
  login: async () => {},
  logout: async () => {},
  refreshToken: async () => null,
  refreshUser: async () => {},
  tokenTimeRemaining: null,
};

const AuthContext = createContext<AuthContextValue>(defaultAuthContext);

export function useAuth(): AuthContextValue {
  return useContext(AuthContext);
}

interface AuthProviderProps {
  children: ReactNode;
  autoLogin?: boolean;
}

const ACCESS_TOKEN_KEY = 'al_access_token';

export function AuthProvider({
  children,
  autoLogin = true,
}: AuthProviderProps) {
  const { initData, isReady } = useTelegram();
  const didRun = useRef(false);

  const [state, setState] = useState<AuthState>({
    isAuthenticated: false,
    isLoading: true,
    accessToken: null,
    user: null,
    error: null,
  });

  // ── helpers ────────────────────────────────────────────────────────────

  const loginWithInitData = useCallback(async (data: string) => {
    setState((prev) => ({ ...prev, isLoading: true, error: null }));
    try {
      const response = await apiClient.post<LoginResponse>('/auth/login', { initData: data });
      if (response.data) {
        const { accessToken, user } = response.data;
        localStorage.setItem(ACCESS_TOKEN_KEY, accessToken);
        apiClient.setAccessToken(accessToken);
        setState({ isAuthenticated: true, isLoading: false, accessToken, user, error: null });
      }
    } catch (error) {
      // initData login failed — try cached token as fallback before showing error
      const storedToken = localStorage.getItem(ACCESS_TOKEN_KEY);
      if (storedToken) {
        apiClient.setAccessToken(storedToken);
        try {
          const verifyRes = await apiClient.post<{ valid: boolean; user: AuthUser }>('/auth/verify');
          if (verifyRes.data?.valid) {
            setState({ isAuthenticated: true, isLoading: false, accessToken: storedToken, user: verifyRes.data.user, error: null });
            return;
          }
        } catch { /* fall through to error */ }
        localStorage.removeItem(ACCESS_TOKEN_KEY);
        apiClient.setAccessToken(null);
      }
      const message = error instanceof ApiError ? error.message : 'Login failed. Please try again.';
      setState((prev) => ({ ...prev, isLoading: false, error: message }));
    }
  }, []);

  const verifyToken = useCallback(async (token: string): Promise<boolean> => {
    try {
      apiClient.setAccessToken(token);
      const response = await apiClient.post<{ valid: boolean; user: AuthUser }>('/auth/verify');
      if (response.data?.valid) {
        setState({ isAuthenticated: true, isLoading: false, accessToken: token, user: response.data.user, error: null });
        return true;
      }
    } catch { /* fall through */ }
    localStorage.removeItem(ACCESS_TOKEN_KEY);
    apiClient.setAccessToken(null);
    return false;
  }, []);

  // ── public login (used by login button) ────────────────────────────────

  const login = useCallback(async () => {
    if (initData) {
      await loginWithInitData(initData);
      return;
    }

    // No initData — try cached token
    const storedToken = localStorage.getItem(ACCESS_TOKEN_KEY);
    if (storedToken) {
      const valid = await verifyToken(storedToken);
      if (valid) return;
    }

    setState((prev) => ({
      ...prev,
      isLoading: false,
      error: 'Session expired. Please reopen the app from Telegram.',
    }));
  }, [initData, loginWithInitData, verifyToken]);

  // ── Auto-login: when initData arrives, login with Telegram identity ────

  useEffect(() => {
    if (didRun.current || !initData) return;
    didRun.current = true;

    // Don't clear token here — loginWithInitData will overwrite it on success,
    // and we need the old token as fallback if login fails
    if (autoLogin) {
      loginWithInitData(initData);
    } else {
      setState((prev) => ({ ...prev, isLoading: false }));
    }
  }, [initData, autoLogin, loginWithInitData]);

  // ── Fallback: no initData, try cached token ────────────────────────────

  useEffect(() => {
    if (!isReady || initData || didRun.current) return;
    didRun.current = true;

    const storedToken = localStorage.getItem(ACCESS_TOKEN_KEY);
    if (storedToken) {
      verifyToken(storedToken).then((valid) => {
        if (!valid) {
          setState((prev) => ({ ...prev, isLoading: false }));
        }
      });
    } else {
      setState((prev) => ({ ...prev, isLoading: false }));
    }
  }, [isReady, initData, verifyToken]);

  // ── Safety timeout — never stuck loading forever ───────────────────────

  useEffect(() => {
    const timer = setTimeout(() => {
      setState((prev) => (prev.isLoading ? { ...prev, isLoading: false } : prev));
    }, 5000);
    return () => clearTimeout(timer);
  }, []);

  // ── logout ─────────────────────────────────────────────────────────────

  const logout = useCallback(async () => {
    try { await apiClient.post('/auth/logout'); } catch { /* ignore */ }
    localStorage.removeItem(ACCESS_TOKEN_KEY);
    apiClient.setAccessToken(null);
    setState({ isAuthenticated: false, isLoading: false, accessToken: null, user: null, error: null });
  }, []);

  // ── token refresh ──────────────────────────────────────────────────────

  const refreshToken = useCallback(async (): Promise<string | null> => {
    try {
      // postRefresh, not post: a plain post() here would queue behind the
      // very refresh it is performing and never resolve.
      const response = await apiClient.postRefresh<{ accessToken: string }>('/auth/refresh');
      if (response.data?.accessToken) {
        const { accessToken } = response.data;
        localStorage.setItem(ACCESS_TOKEN_KEY, accessToken);
        apiClient.setAccessToken(accessToken);
        setState((prev) => ({ ...prev, accessToken }));
        return accessToken;
      }
      return null;
    } catch {
      await logout();
      return null;
    }
  }, [logout]);

  useEffect(() => {
    apiClient.setRefreshCallback(refreshToken);
    apiClient.setLogoutCallback(logout);
    return () => {
      apiClient.setRefreshCallback(async () => null);
      apiClient.setLogoutCallback(() => {});
    };
  }, [refreshToken, logout]);

  useTokenExpiry(state.accessToken, refreshToken, {
    refreshBeforeExpiry: 60,
    onRefresh: () => console.debug('[AuthProvider] Token auto-refreshed'),
    onRefreshFailed: () => { console.warn('[AuthProvider] Auto-refresh failed'); logout(); },
  });

  // Refresh user object (energy, plus status, etc.) from /auth/verify. The
  // verify endpoint loads the user fresh from the DB so values like
  // dailyEnergyUsed and bonusEnergy reflect current state — otherwise the
  // EnergyPill stays frozen at the login-time snapshot forever.
  const refreshUser = useCallback(async (): Promise<void> => {
    try {
      const res = await apiClient.post<{ valid: boolean; user: AuthUser }>('/auth/verify');
      if (res.data?.valid && res.data.user) {
        setState((prev) => (prev.isAuthenticated ? { ...prev, user: res.data!.user } : prev));
      }
    } catch {
      // Silent — periodic refresh failures shouldn't surface to the user.
    }
  }, []);

  // Re-fetch user data whenever the route changes. Light, latency-free way to
  // keep the energy pill / plus state in sync as the user navigates without
  // polling or a full websocket pipeline.
  const pathname = usePathname();
  useEffect(() => {
    if (state.isAuthenticated && state.accessToken) {
      refreshUser();
    }
  }, [pathname, state.isAuthenticated, state.accessToken, refreshUser]);

  const tokenTimeRemaining = useMemo(() => getTokenTimeRemaining(state.accessToken), [state.accessToken]);

  const value = useMemo<AuthContextValue>(
    () => ({ ...state, login, logout, refreshToken, refreshUser, tokenTimeRemaining }),
    [state, login, logout, refreshToken, refreshUser, tokenTimeRemaining],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
