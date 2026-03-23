'use client';

import { AlertCircle, RefreshCw, LogIn } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface AuthErrorProps {
  message?: string;
  title?: string;
  onRetry?: () => void;
  showRetry?: boolean;
}

export function AuthError({
  message = 'Something went wrong. Please try again.',
  title = 'Authentication Error',
  onRetry,
  showRetry = true,
}: AuthErrorProps) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-background p-4">
      <div className="flex max-w-sm flex-col items-center gap-4 text-center">
        {/* Error Icon */}
        <div className="flex h-16 w-16 items-center justify-center rounded-full bg-destructive/10">
          <AlertCircle className="h-8 w-8 text-destructive" />
        </div>

        {/* Error Message */}
        <div className="space-y-2">
          <h2 className="text-lg font-semibold text-foreground">{title}</h2>
          <p className="text-sm text-muted-foreground">{message}</p>
        </div>

        {/* Retry Button */}
        {showRetry && onRetry && (
          <Button onClick={onRetry} variant="default" className="gap-2">
            <RefreshCw className="h-4 w-4" />
            Try Again
          </Button>
        )}
      </div>
    </div>
  );
}

export function AuthErrorInline({
  message = 'Failed to load',
  onRetry,
}: {
  message?: string;
  onRetry?: () => void;
}) {
  return (
    <div className="flex flex-col items-center gap-3 p-4 text-center">
      <AlertCircle className="h-6 w-6 text-destructive" />
      <p className="text-sm text-muted-foreground">{message}</p>
      {onRetry && (
        <Button onClick={onRetry} variant="ghost" size="sm" className="gap-2">
          <RefreshCw className="h-3 w-3" />
          Retry
        </Button>
      )}
    </div>
  );
}

export function NotAuthenticatedError({ onLogin }: { onLogin?: () => void }) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-background p-4">
      <div className="flex max-w-sm flex-col items-center gap-4 text-center">
        {/* Logo */}
        <div className="h-16 w-16 rounded-2xl bg-gradient-to-br from-primary to-secondary flex items-center justify-center">
          <span className="text-2xl font-bold text-primary-foreground">AL</span>
        </div>

        {/* Message */}
        <div className="space-y-2">
          <h2 className="text-lg font-semibold text-foreground">Welcome to Agent Launchpad</h2>
          <p className="text-sm text-muted-foreground">
            Please open this app from Telegram to continue.
          </p>
        </div>

        {/* Login Button (for development) */}
        {onLogin && process.env.NODE_ENV === 'development' && (
          <Button onClick={onLogin} variant="default" className="gap-2">
            <LogIn className="h-4 w-4" />
            Dev Login
          </Button>
        )}
      </div>
    </div>
  );
}
