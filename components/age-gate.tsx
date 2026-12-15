'use client';

import { useState } from 'react';
import { ShieldAlert } from 'lucide-react';
import { useAuth } from '@/lib/telegram/auth';
import { apiClient } from '@/lib/telegram/api';
import { useTranslation } from '@/lib/i18n';

/**
 * The age question, asked once.
 *
 * Shown when the user has never answered it. Both answers are recorded, so a
 * "no" is remembered rather than asked again on every launch, and either can be
 * changed later from Profile.
 *
 * This screen is a courtesy, not the control: it runs on the client and a
 * determined person skips it by calling the API directly. What actually gates
 * anything is the server reading `ageDeclaredAt` and `restrictedContentEnabled` together.
 */
export function AgeGate({ children }: { children: React.ReactNode }) {
  const { user, refreshUser } = useAuth();
  const { t } = useTranslation();
  const [submitting, setSubmitting] = useState<'yes' | 'no' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const declared = (user as { ageDeclaredAt?: string | null } | null)?.ageDeclaredAt;
  if (!user || declared) return <>{children}</>;

  const answer = async (isAgeRestricted: boolean) => {
    setSubmitting(isAgeRestricted ? 'yes' : 'no');
    setError(null);
    try {
      await apiClient.post('/users/me/age-declaration', { isAgeRestricted });
      await refreshUser();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('ageGate.failed'));
      setSubmitting(null);
    }
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-background p-6">
      <div className="flex max-w-sm flex-col items-center gap-6 text-center">
        <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-muted">
          <ShieldAlert className="h-8 w-8 text-muted-foreground" />
        </div>

        <div className="space-y-2">
          <h1 className="text-2xl font-bold">{t('ageGate.title')}</h1>
          <p className="text-sm text-muted-foreground">{t('ageGate.body')}</p>
        </div>

        {error && (
          <p className="rounded-lg bg-destructive/10 px-3 py-2 text-xs text-destructive">{error}</p>
        )}

        <div className="flex w-full flex-col gap-2">
          <button
            onClick={() => void answer(true)}
            disabled={submitting !== null}
            className="w-full rounded-xl bg-primary px-6 py-3 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50"
          >
            {submitting === 'yes' ? t('ageGate.saving') : t('ageGate.yes')}
          </button>
          <button
            onClick={() => void answer(false)}
            disabled={submitting !== null}
            className="w-full rounded-xl bg-muted px-6 py-3 text-sm text-muted-foreground transition-colors hover:bg-muted/80 disabled:opacity-50"
          >
            {submitting === 'no' ? t('ageGate.saving') : t('ageGate.no')}
          </button>
        </div>

        <p className="text-xs text-muted-foreground">{t('ageGate.changeLater')}</p>
      </div>
    </div>
  );
}
