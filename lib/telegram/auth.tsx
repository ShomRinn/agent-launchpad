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
import { useTelegram } from './provider';
import { apiClient, ApiError } from './api';
import { useTokenExpiry, getTokenTimeRemaining } from './session';
import type { AuthState, AuthUser, LoginResponse } from './types';

interface AuthContextValue extends AuthState {
  login: () => Promise<void>;
  logout: () => Promise<void>;
  refreshToken: () => Promise<string | null>;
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

  const [state, setState] = useState<AuthState>({
    isAuthenticated: false,
    isLoading: true,
    accessToken: null,
    user: null,
    error: null,
  });

  // Check for stored token on mount
  useEffect(() => {
    const storedToken = localStorage.getItem(ACCESS_TOKEN_KEY);
    if (storedToken) {
      apiClient.setAccessToken(storedToken);
      verifyToken(storedToken);
    } else {
      setState((prev) => ({ ...prev, isLoading: false }));
    }
  }, []);

  // Auto-login when Telegram is ready (or immediately in dev mode)
  useEffect(() => {
    if (!isReady || !autoLogin || state.isAuthenticated || state.isLoading) return;

    const isDevMode = process.env.NODE_ENV === 'development';
    if (initData || isDevMode) {
      login();
    }
  }, [isReady, initData, autoLogin]); // eslint-disable-line react-hooks/exhaustive-deps

  const verifyToken = async (token: string) => {
    try {
      apiClient.setAccessToken(token);
      const response = await apiClient.post<{ valid: boolean; user: AuthUser }>('/auth/verify');

      if (response.data?.valid) {
        setState({
          isAuthenticated: true,
          isLoading: false,
          accessToken: token,
          user: response.data.user,
          error: null,
        });
      } else {
        // Token invalid, clear it
        localStorage.removeItem(ACCESS_TOKEN_KEY);
        apiClient.setAccessToken(null);
        setState({
          isAuthenticated: false,
          isLoading: false,
          accessToken: null,
          user: null,
          error: null,
        });
      }
    } catch (error) {
      // Token verification failed
      localStorage.removeItem(ACCESS_TOKEN_KEY);
      apiClient.setAccessToken(null);
      setState({
        isAuthenticated: false,
        isLoading: false,
        accessToken: null,
        user: null,
        error: null,
      });
    }
  };

  const login = useCallback(async () => {
    setState((prev) => ({ ...prev, isLoading: true, error: null }));

    try {
      let response: { data?: LoginResponse };

      if (initData) {
        // Normal Telegram login
        response = await apiClient.post<LoginResponse>('/auth/login', {
          initData,
        });
      } else if (process.env.NODE_ENV === 'development') {
        // Dev mode: use dev-login endpoint (no Telegram required)
        response = await apiClient.post<LoginResponse>('/auth/dev-login');
      } else {
        setState((prev) => ({
          ...prev,
          isLoading: false,
          error: 'No Telegram init data available',
        }));
        return;
      }

      if (response.data) {
        const { accessToken, user } = response.data;

        // Store token
        localStorage.setItem(ACCESS_TOKEN_KEY, accessToken);
        apiClient.setAccessToken(accessToken);

        setState({
          isAuthenticated: true,
          isLoading: false,
          accessToken,
          user,
          error: null,
        });
      }
    } catch (error) {
      const message =
        error instanceof ApiError
          ? error.message
          : 'Login failed. Please try again.';

      setState((prev) => ({
        ...prev,
        isLoading: false,
        error: message,
      }));
    }
  }, [initData]);

  const logout = useCallback(async () => {
    try {
      await apiClient.post('/auth/logout');
    } catch (error) {
      // Ignore logout errors
    }

    localStorage.removeItem(ACCESS_TOKEN_KEY);
    apiClient.setAccessToken(null);

    setState({
      isAuthenticated: false,
      isLoading: false,
      accessToken: null,
      user: null,
      error: null,
    });
  }, []);

  const refreshToken = useCallback(async (): Promise<string | null> => {
    try {
      const response = await apiClient.post<{ accessToken: string }>('/auth/refresh');

      if (response.data?.accessToken) {
        const { accessToken } = response.data;

        localStorage.setItem(ACCESS_TOKEN_KEY, accessToken);
        apiClient.setAccessToken(accessToken);

        setState((prev) => ({
          ...prev,
          accessToken,
        }));

        return accessToken;
      }
      return null;
    } catch (error) {
      // Refresh failed, log out
      await logout();
      return null;
    }
  }, [logout]);

  // Set up API client callbacks
  useEffect(() => {
    apiClient.setRefreshCallback(refreshToken);
    apiClient.setLogoutCallback(logout);

    return () => {
      apiClient.setRefreshCallback(async () => null);
      apiClient.setLogoutCallback(() => {});
    };
  }, [refreshToken, logout]);

  // Auto-refresh token before expiry
  useTokenExpiry(state.accessToken, refreshToken, {
    refreshBeforeExpiry: 60, // Refresh 60 seconds before expiry
    onRefresh: (newToken) => {
      console.debug('[AuthProvider] Token auto-refreshed');
    },
    onRefreshFailed: () => {
      console.warn('[AuthProvider] Auto-refresh failed, logging out');
      logout();
    },
  });

  // Calculate token time remaining
  const tokenTimeRemaining = useMemo(
    () => getTokenTimeRemaining(state.accessToken),
    [state.accessToken]
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      ...state,
      login,
      logout,
      refreshToken,
      tokenTimeRemaining,
    }),
    [state, login, logout, refreshToken, tokenTimeRemaining]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
