'use client';

import { type ReactNode } from 'react';
import { TelegramProvider, AuthProvider } from '@/lib/telegram';
import { AuthBoundary } from '@/components/auth';
import { SessionActivityTracker } from '@/components/session';

interface ProvidersProps {
  children: ReactNode;
}

export function Providers({ children }: ProvidersProps) {
  return (
    <TelegramProvider debug={process.env.NODE_ENV === 'development'}>
      <AuthProvider autoLogin={true}>
        <AuthBoundary>
          <SessionActivityTracker />
          {children}
        </AuthBoundary>
      </AuthProvider>
    </TelegramProvider>
  );
}
