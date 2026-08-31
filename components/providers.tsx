'use client';

import { type ReactNode } from 'react';
import { TelegramProvider, AuthProvider, useTelegram } from '@/lib/telegram';
import { useAuth } from '@/lib/telegram/auth';
import { AuthBoundary } from '@/components/auth';
import { SessionActivityTracker } from '@/components/session';
import { LoginScreen } from '@/components/login-screen';
import { OpenInTelegram } from '@/components/open-in-telegram';
import { AgeGate } from '@/components/age-gate';
import { SettingsProvider } from '@/lib/settings';

interface ProvidersProps {
  children: ReactNode;
}

function TelegramGate({ children }: { children: ReactNode }) {
  const { isReady, isOutsideTelegram } = useTelegram();
  if (isReady && isOutsideTelegram) return <OpenInTelegram />;
  return <>{children}</>;
}

function AuthGate({ children }: { children: ReactNode }) {
  const { isAuthenticated, isLoading, login, error } = useAuth();

  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <div className="flex flex-col items-center gap-3">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-primary border-t-transparent" />
          <p className="text-sm text-muted-foreground">Loading...</p>
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return <LoginScreen onLogin={login} error={error} />;
  }

  return <>{children}</>;
}

export function Providers({ children }: ProvidersProps) {
  return (
    <SettingsProvider>
      <TelegramProvider debug={process.env.NODE_ENV === 'development'}>
        <TelegramGate>
          <AuthProvider autoLogin={true}>
            <AuthBoundary>
              <AuthGate>
                <SessionActivityTracker />
                {/* Inside AuthGate: the question needs a user to record the
                    answer against, and it is asked once rather than per page. */}
                <AgeGate>{children}</AgeGate>
              </AuthGate>
            </AuthBoundary>
          </AuthProvider>
        </TelegramGate>
      </TelegramProvider>
    </SettingsProvider>
  );
}
