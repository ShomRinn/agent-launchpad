'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { apiClient, ApiError, type ApiResponse } from './api';

/**
 * Session data from API
 */
export interface Session {
  id: string;
  deviceName: string | null;
  deviceType: string | null;
  ipAddress: string | null;
  lastActiveAt: string;
  createdAt: string;
  isCurrent: boolean;
}

/**
 * Session list response
 */
interface SessionsResponse {
  sessions: Session[];
  currentSessionId: string;
}

/**
 * Hook for managing user sessions
 */
export function useSessions() {
  const [sessions, setSessions] = useState<Session[]>([]);
  const [currentSessionId, setCurrentSessionId] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  /**
   * Fetch all active sessions
   */
  const fetchSessions = useCallback(async () => {
    setIsLoading(true);
    setError(null);

    try {
      const response = await apiClient.get<SessionsResponse>('/auth/sessions');

      if (response.success && response.data) {
        setSessions(response.data.sessions);
        setCurrentSessionId(response.data.currentSessionId);
      } else {
        setError(response.error?.message || 'Failed to fetch sessions');
      }
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError('Failed to fetch sessions');
      }
    } finally {
      setIsLoading(false);
    }
  }, []);

  /**
   * Revoke a specific session
   */
  const revokeSession = useCallback(async (sessionId: string): Promise<boolean> => {
    try {
      const response = await apiClient.delete(`/auth/sessions/${sessionId}`);

      if (response.success) {
        setSessions((prev) => prev.filter((s) => s.id !== sessionId));
        return true;
      }
      return false;
    } catch (err) {
      console.error('[useSessions] Failed to revoke session:', err);
      return false;
    }
  }, []);

  /**
   * Revoke all other sessions (keep current)
   */
  const revokeOtherSessions = useCallback(async (): Promise<boolean> => {
    try {
      const response = await apiClient.delete('/auth/sessions');

      if (response.success) {
        setSessions((prev) => prev.filter((s) => s.isCurrent));
        return true;
      }
      return false;
    } catch (err) {
      console.error('[useSessions] Failed to revoke other sessions:', err);
      return false;
    }
  }, []);

  // Fetch sessions on mount
  useEffect(() => {
    fetchSessions();
  }, [fetchSessions]);

  return {
    sessions,
    currentSessionId,
    isLoading,
    error,
    fetchSessions,
    revokeSession,
    revokeOtherSessions,
  };
}

/**
 * Session activity tracking configuration
 */
interface ActivityConfig {
  /** Interval for heartbeat in ms (default: 30000 - 30 seconds) */
  heartbeatInterval?: number;
  /** Whether to track on focus events (default: true) */
  trackOnFocus?: boolean;
  /** Whether to track on visibility change (default: true) */
  trackOnVisibility?: boolean;
}

/**
 * Hook for tracking session activity
 */
export function useSessionActivity(config: ActivityConfig = {}) {
  const {
    heartbeatInterval = 30000,
    trackOnFocus = true,
    trackOnVisibility = true,
  } = config;

  const lastActivityRef = useRef<number>(Date.now());
  const heartbeatTimerRef = useRef<NodeJS.Timeout | null>(null);

  /**
   * Record activity to the server
   */
  const recordActivity = useCallback(async () => {
    const now = Date.now();

    // Debounce: only record if at least 5 seconds since last activity
    if (now - lastActivityRef.current < 5000) {
      return;
    }

    lastActivityRef.current = now;

    try {
      await apiClient.post('/auth/activity');
    } catch (err) {
      // Silently fail - activity tracking is not critical
      console.debug('[useSessionActivity] Failed to record activity:', err);
    }
  }, []);

  /**
   * Start heartbeat timer
   */
  const startHeartbeat = useCallback(() => {
    if (heartbeatTimerRef.current) {
      clearInterval(heartbeatTimerRef.current);
    }

    heartbeatTimerRef.current = setInterval(() => {
      recordActivity();
    }, heartbeatInterval);
  }, [heartbeatInterval, recordActivity]);

  /**
   * Stop heartbeat timer
   */
  const stopHeartbeat = useCallback(() => {
    if (heartbeatTimerRef.current) {
      clearInterval(heartbeatTimerRef.current);
      heartbeatTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    // Set activity callback on API client
    apiClient.setActivityCallback(recordActivity);

    // Start heartbeat
    startHeartbeat();

    // Track focus events
    const handleFocus = () => {
      if (trackOnFocus) {
        recordActivity();
        startHeartbeat();
      }
    };

    const handleBlur = () => {
      if (trackOnFocus) {
        stopHeartbeat();
      }
    };

    // Track visibility change
    const handleVisibilityChange = () => {
      if (trackOnVisibility) {
        if (document.visibilityState === 'visible') {
          recordActivity();
          startHeartbeat();
        } else {
          stopHeartbeat();
        }
      }
    };

    window.addEventListener('focus', handleFocus);
    window.addEventListener('blur', handleBlur);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      stopHeartbeat();
      window.removeEventListener('focus', handleFocus);
      window.removeEventListener('blur', handleBlur);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [recordActivity, startHeartbeat, stopHeartbeat, trackOnFocus, trackOnVisibility]);

  return {
    recordActivity,
  };
}

/**
 * Token expiry management
 */
interface TokenExpiryConfig {
  /** How many seconds before expiry to refresh (default: 60) */
  refreshBeforeExpiry?: number;
  /** Callback when token is refreshed */
  onRefresh?: (newToken: string) => void;
  /** Callback when refresh fails */
  onRefreshFailed?: () => void;
}

/**
 * Parse JWT token to get expiry
 */
function parseTokenExpiry(token: string): number | null {
  try {
    const [, payload] = token.split('.');
    if (!payload) return null;

    const decoded = JSON.parse(atob(payload));
    return decoded.exp ? decoded.exp * 1000 : null; // Convert to milliseconds
  } catch {
    return null;
  }
}

/**
 * Hook for auto-refreshing token before expiry
 */
export function useTokenExpiry(
  token: string | null,
  refreshToken: () => Promise<string | null>,
  config: TokenExpiryConfig = {}
) {
  const {
    refreshBeforeExpiry = 60,
    onRefresh,
    onRefreshFailed,
  } = config;

  const refreshTimerRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    if (!token) {
      if (refreshTimerRef.current) {
        clearTimeout(refreshTimerRef.current);
        refreshTimerRef.current = null;
      }
      return;
    }

    const expiry = parseTokenExpiry(token);
    if (!expiry) return;

    const now = Date.now();
    const timeUntilExpiry = expiry - now;
    const refreshTime = timeUntilExpiry - (refreshBeforeExpiry * 1000);

    // If already expired or about to expire, refresh immediately
    if (refreshTime <= 0) {
      refreshToken().then((newToken) => {
        if (newToken) {
          onRefresh?.(newToken);
        } else {
          onRefreshFailed?.();
        }
      });
      return;
    }

    // Schedule refresh
    refreshTimerRef.current = setTimeout(async () => {
      try {
        const newToken = await refreshToken();
        if (newToken) {
          onRefresh?.(newToken);
        } else {
          onRefreshFailed?.();
        }
      } catch {
        onRefreshFailed?.();
      }
    }, refreshTime);

    return () => {
      if (refreshTimerRef.current) {
        clearTimeout(refreshTimerRef.current);
        refreshTimerRef.current = null;
      }
    };
  }, [token, refreshToken, refreshBeforeExpiry, onRefresh, onRefreshFailed]);
}

/**
 * Get time until token expires
 */
export function getTokenTimeRemaining(token: string | null): number | null {
  if (!token) return null;

  const expiry = parseTokenExpiry(token);
  if (!expiry) return null;

  const remaining = expiry - Date.now();
  return remaining > 0 ? remaining : 0;
}

/**
 * Check if token is expired
 */
export function isTokenExpired(token: string | null): boolean {
  if (!token) return true;

  const remaining = getTokenTimeRemaining(token);
  return remaining === null || remaining <= 0;
}
