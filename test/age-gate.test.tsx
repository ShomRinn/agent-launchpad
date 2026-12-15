import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

/**
 * The age question.
 *
 * Nothing used to ask it. restrictedContentEnabled was a preference a user could switch
 * on for themselves, and no column recorded that anyone had been asked
 * anything. This screen is the asking; the server-side pair
 * (ageDeclaredAt + restrictedContentEnabled) is what actually gates content.
 *
 * A "no" is recorded too. Without that the interstitial reappears on every
 * launch and the only way out of the loop is to give the other answer.
 */

const auth = {
  user: null as Record<string, unknown> | null,
  refreshUser: vi.fn(async () => {}),
};
vi.mock('@/lib/telegram/auth', () => ({ useAuth: () => auth }));

const post = vi.fn(async () => ({ success: true, data: {} }));
vi.mock('@/lib/telegram/api', () => ({ apiClient: { post: (...a: unknown[]) => post(...(a as [])) } }));

vi.mock('@/lib/i18n', () => ({ useTranslation: () => ({ t: (k: string) => k, language: 'en' }) }));

async function renderGate() {
  const { AgeGate } = await import('@/components/age-gate');
  render(
    <AgeGate>
      <div>catalog</div>
    </AgeGate>
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  auth.user = { id: 'u1', ageDeclaredAt: null };
  post.mockResolvedValue({ success: true, data: {} });
});

describe('the age gate', () => {
  it('asks before showing anything to a user who has never answered', async () => {
    await renderGate();

    expect(screen.getByText('ageGate.title')).toBeTruthy();
    expect(screen.queryByText('catalog')).toBeNull();
  });

  it('does not ask a user who has already answered', async () => {
    auth.user = { id: 'u1', ageDeclaredAt: '2026-09-01T00:00:00.000Z' };

    await renderGate();

    expect(screen.getByText('catalog')).toBeTruthy();
    expect(screen.queryByText('ageGate.title')).toBeNull();
  });

  it('does not ask a user who has already answered no', async () => {
    // restrictedContentEnabled false with a declaration behind it is a settled answer,
    // not an unanswered question.
    auth.user = { id: 'u1', ageDeclaredAt: '2026-09-01T00:00:00.000Z', restrictedContentEnabled: false };

    await renderGate();

    expect(screen.getByText('catalog')).toBeTruthy();
  });

  it('records a yes and re-reads the user', async () => {
    await renderGate();
    fireEvent.click(screen.getByRole('button', { name: 'ageGate.yes' }));

    await waitFor(() => expect(post).toHaveBeenCalledWith('/users/me/age-declaration', { isAgeRestricted: true }));
    expect(auth.refreshUser).toHaveBeenCalled();
  });

  it('records a no rather than doing nothing', async () => {
    await renderGate();
    fireEvent.click(screen.getByRole('button', { name: 'ageGate.no' }));

    await waitFor(() => expect(post).toHaveBeenCalledWith('/users/me/age-declaration', { isAgeRestricted: false }));
  });

  it('says so when the answer could not be saved, and stays open', async () => {
    post.mockRejectedValue(new Error('Network down'));

    await renderGate();
    fireEvent.click(screen.getByRole('button', { name: 'ageGate.yes' }));

    await waitFor(() => expect(screen.getByText('Network down')).toBeTruthy());
    // Still the gate, not the catalog: a failed write must not look like a
    // recorded answer.
    expect(screen.queryByText('catalog')).toBeNull();
  });

  it('shows nothing at all before there is a user to record against', async () => {
    auth.user = null;

    await renderGate();

    expect(screen.queryByText('ageGate.title')).toBeNull();
  });
});

describe('canViewRestrictedContent', () => {
  it('needs the declaration, not just the flag', async () => {
    const { canViewRestrictedContent } = await import('@/lib/telegram/permissions');

    // The flag alone is what the old self-serve toggle could set, with nothing
    // behind it — it must not be enough on its own.
    expect(canViewRestrictedContent({ restrictedContentEnabled: true, ageDeclaredAt: null } as never)).toBe(false);
    expect(canViewRestrictedContent({ restrictedContentEnabled: false, ageDeclaredAt: '2026-09-01' } as never)).toBe(false);
    expect(canViewRestrictedContent({ restrictedContentEnabled: true, ageDeclaredAt: '2026-09-01' } as never)).toBe(true);
    expect(canViewRestrictedContent(null)).toBe(false);
  });
});
