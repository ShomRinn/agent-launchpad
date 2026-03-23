'use client';

import { useEffect } from 'react';
import { useAuth, type AuthUser } from '@/lib/telegram';

interface UseRequireAuthOptions {
  /** Require user to be a creator */
  requireCreator?: boolean;
  /** Require user to be a verified creator */
  requireVerifiedCreator?: boolean;
  /** Require user to have Plus subscription */
  requirePlus?: boolean;
  /** Callback when requirements are not met */
  onUnauthorized?: (reason: string) => void;
}

interface UseRequireAuthResult {
  /** The authenticated user (null if not authenticated or requirements not met) */
  user: AuthUser | null;
  /** Whether authentication is still loading */
  isLoading: boolean;
  /** Whether the user is authenticated */
  isAuthenticated: boolean;
  /** Whether all requirements are met */
  isAuthorized: boolean;
  /** Error message if any */
  error: string | null;
  /** Reason for being unauthorized (if applicable) */
  unauthorizedReason: string | null;
}

export function useRequireAuth(options: UseRequireAuthOptions = {}): UseRequireAuthResult {
  const { isAuthenticated, isLoading, user, error } = useAuth();
  const {
    requireCreator = false,
    requireVerifiedCreator = false,
    requirePlus = false,
    onUnauthorized,
  } = options;

  // Determine authorization status
  let isAuthorized = isAuthenticated && !!user;
  let unauthorizedReason: string | null = null;

  if (isAuthorized && user) {
    if (requireCreator && !user.isCreator) {
      isAuthorized = false;
      unauthorizedReason = 'Creator status required';
    } else if (requireVerifiedCreator && !user.creatorVerified) {
      isAuthorized = false;
      unauthorizedReason = 'Verified creator status required';
    } else if (requirePlus && !user.isPlus) {
      isAuthorized = false;
      unauthorizedReason = 'Plus subscription required';
    }
  } else if (!isLoading && !isAuthenticated) {
    unauthorizedReason = 'Authentication required';
  }

  // Call onUnauthorized callback
  useEffect(() => {
    if (!isLoading && !isAuthorized && unauthorizedReason && onUnauthorized) {
      onUnauthorized(unauthorizedReason);
    }
  }, [isLoading, isAuthorized, unauthorizedReason, onUnauthorized]);

  return {
    user: isAuthorized ? user : null,
    isLoading,
    isAuthenticated,
    isAuthorized,
    error,
    unauthorizedReason,
  };
}

/**
 * Hook for requiring creator access
 */
export function useRequireCreator(onUnauthorized?: (reason: string) => void) {
  return useRequireAuth({ requireCreator: true, onUnauthorized });
}

/**
 * Hook for requiring verified creator access
 */
export function useRequireVerifiedCreator(onUnauthorized?: (reason: string) => void) {
  return useRequireAuth({ requireVerifiedCreator: true, onUnauthorized });
}

/**
 * Hook for requiring Plus subscription
 */
export function useRequirePlus(onUnauthorized?: (reason: string) => void) {
  return useRequireAuth({ requirePlus: true, onUnauthorized });
}
