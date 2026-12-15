'use client';

import { useEffect, type ReactNode } from 'react';
import { useAuth } from '@/lib/telegram';
import { AuthLoading } from './auth-loading';
import { AuthError } from './auth-error';

interface ProtectedRouteProps {
  children: ReactNode;
  /** Require user to be a creator */
  requireCreator?: boolean;
  /** Require user to be a verified creator */
  requireVerifiedCreator?: boolean;
  /** Require user to have Plus subscription */
  requirePlus?: boolean;
  /** Require 18+ content to be enabled */
  requireRestrictedEnabled?: boolean;
  /** Custom fallback component while loading */
  loadingFallback?: ReactNode;
  /** Custom fallback component when unauthorized */
  unauthorizedFallback?: ReactNode;
  /** Callback when user is not authorized */
  onUnauthorized?: () => void;
}

export function ProtectedRoute({
  children,
  requireCreator = false,
  requireVerifiedCreator = false,
  requirePlus = false,
  requireRestrictedEnabled = false,
  loadingFallback,
  unauthorizedFallback,
  onUnauthorized,
}: ProtectedRouteProps) {
  const { isAuthenticated, isLoading, user, error, login } = useAuth();

  // Handle unauthorized callback
  useEffect(() => {
    if (!isLoading && !isAuthenticated && onUnauthorized) {
      onUnauthorized();
    }
  }, [isLoading, isAuthenticated, onUnauthorized]);

  // Show loading state
  if (isLoading) {
    return <>{loadingFallback ?? <AuthLoading />}</>;
  }

  // Show error if login failed
  if (error) {
    return <AuthError message={error} onRetry={login} />;
  }

  // Not authenticated
  if (!isAuthenticated || !user) {
    return (
      <>
        {unauthorizedFallback ?? (
          <AuthError
            message="Please open this app from Telegram to continue."
            showRetry={false}
          />
        )}
      </>
    );
  }

  // Check role requirements (creator check removed — all users can create)
  if (false) {
    return (
      <>
        {unauthorizedFallback ?? (
          <AuthError
            message="You need to be a creator to access this page."
            showRetry={false}
          />
        )}
      </>
    );
  }

  if (requireVerifiedCreator && !user.creatorVerified) {
    return (
      <>
        {unauthorizedFallback ?? (
          <AuthError
            message="You need to be a verified creator to access this page."
            showRetry={false}
          />
        )}
      </>
    );
  }

  if (requirePlus && !user.isPlus) {
    return (
      <>
        {unauthorizedFallback ?? (
          <AuthError
            message="This feature requires a Plus subscription."
            showRetry={false}
          />
        )}
      </>
    );
  }

  if (requireRestrictedEnabled && !user.restrictedContentEnabled) {
    return (
      <>
        {unauthorizedFallback ?? (
          <AuthError
            message="You need to enable 18+ content in settings to view this."
            showRetry={false}
          />
        )}
      </>
    );
  }

  // All checks passed
  return <>{children}</>;
}
