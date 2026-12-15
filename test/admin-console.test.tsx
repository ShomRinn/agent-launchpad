import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';

/**
 * Render harness for the operator console.
 *
 * Both the auth gate and the data layer are mocked, so these tests are about
 * what the screen says and which action a control fires — not about SWR or the
 * network. test/setup.ts throws on any unstubbed fetch, which keeps that honest.
 *
 * The first thing it locks down: a failed request must not render as an empty
 * queue. An operator who reads a 500 as "nothing to moderate" does not act at
 * all, and every one of these screens used to say exactly that.
 */

const auth = { user: { isAdmin: true } as Record<string, unknown> | null };
vi.mock('@/lib/telegram/auth', () => ({ useAuth: () => auth }));

type Err = Error | undefined;

/** One list hook's return value; the payload key differs per hook. */
interface ListHook {
  isLoading: boolean;
  error: Err;
  refresh: () => void;
  [key: string]: unknown;
}

const review = {
  character: null as Record<string, unknown> | null,
  error: undefined as Err,
  isLoading: false,
};
const reviewCalls: (string | null)[] = [];
const userQueries: { search: string; filter?: string }[] = [];

/** A list hook's return value, including the paging fields the page reads. */
function emptyList(key: string, items: unknown[] = []): ListHook {
  return {
    [key]: items,
    isLoading: false,
    error: undefined,
    refresh: vi.fn(),
    hasMore: false,
    total: items.length,
    loadMore: vi.fn(),
    isLoadingMore: false,
  };
}

const hooks: {
  stats: { stats: Record<string, unknown> | null; error: Err; refresh: () => void };
  reports: ListHook;
  queue: ListHook;
  users: ListHook;
  actions: Record<string, unknown>;
  onChanged?: () => void;
} = {
  stats: {
    stats: { totalReports: 0, pendingReviews: 0, bots: { online: 0 } },
    error: undefined,
    refresh: vi.fn(),
  },
  reports: emptyList('reports'),
  queue: emptyList('characters'),
  users: emptyList('users'),
  actions: {
    isPending: (_id: string) => false,
    resolveReport: vi.fn(async () => ({ ok: true })),
    approveCharacter: vi.fn(async () => ({ ok: true })),
    rejectCharacter: vi.fn(async () => ({ ok: true })),
    suspendCharacter: vi.fn(async () => ({ ok: true })),
    banUser: vi.fn(async () => ({ ok: true })),
    unbanUser: vi.fn(async () => ({ ok: true })),
  },
};

vi.mock('@/hooks/use-admin', () => ({
  useAdminStats: () => hooks.stats,
  useAdminReports: () => hooks.reports,
  useModerationQueue: () => hooks.queue,
  useAdminUsers: (search: string, filter?: string) => {
    userQueries.push({ search, filter });
    return hooks.users;
  },
  useAdminActions: (onChanged?: () => void) => {
    hooks.onChanged = onChanged;
    return hooks.actions;
  },
  useCharacterReview: (id: string | null) => {
    reviewCalls.push(id);
    return review;
  },
}));

vi.mock('swr', () => ({ useSWRConfig: () => ({ mutate: vi.fn() }) }));

async function renderConsole() {
  const AdminPage = (await import('@/app/admin/page')).default;
  render(<AdminPage />);
}

function openTab(name: 'Reports' | 'Queue' | 'Users') {
  fireEvent.click(screen.getByRole('button', { name: name.toLowerCase() }));
}

function pendingReport(over: Record<string, unknown> = {}) {
  return {
    id: 'rep_1',
    reason: 'impersonation',
    detail: 'claims to be a real person',
    status: 'PENDING',
    resolution: null,
    resolutionNote: null,
    createdAt: '2026-08-30T00:00:00.000Z',
    resolvedAt: null,
    character: {
      id: 'char_1',
      name: 'Aria',
      status: 'PUBLISHED',
      creator: { id: 'user_1', username: 'spammer' as string | null, firstName: 'Sam' },
    },
    reporter: { id: 'user_2', username: 'reporter' },
    ...over,
  };
}

function queued(over: Record<string, unknown> = {}) {
  return {
    id: 'char_1',
    name: 'Aria',
    tagline: 'A companion for long nights',
    avatarUrl: null,
    isAgeRestricted: false,
    status: 'IN_REVIEW',
    createdAt: '2026-08-30T00:00:00.000Z',
    reviewReason: 'PUBLISH_REVIEW',
    pendingReports: 0,
    creator: { id: 'user_1', username: 'maker', firstName: 'Mo' },
    ...over,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  auth.user = { isAdmin: true };
  hooks.stats = {
    stats: { totalReports: 0, pendingReviews: 0, bots: { online: 0 } },
    error: undefined,
    refresh: vi.fn(),
  };
  hooks.reports = emptyList('reports');
  hooks.queue = emptyList('characters');
  hooks.users = emptyList('users');
  hooks.actions.isPending = () => false;
  review.character = null;
  review.error = undefined;
  review.isLoading = false;
  reviewCalls.length = 0;
  userQueries.length = 0;
});

describe('a failed load is not an empty queue', () => {
  it('does not claim reports are clean when the request failed', async () => {
    hooks.reports = { ...emptyList('reports', []), error: new Error('Failed to fetch'), refresh: vi.fn() };

    await renderConsole();

    expect(screen.queryByText('Nothing waiting.')).toBeNull();
    expect(screen.getByText(/Couldn't load this/)).toBeTruthy();
  });

  it('retries the failed request when the operator asks', async () => {
    const refresh = vi.fn();
    hooks.reports = { reports: [], isLoading: false, error: new Error('boom'), refresh };

    await renderConsole();
    fireEvent.click(screen.getByRole('button', { name: /try again/i }));

    expect(refresh).toHaveBeenCalled();
  });

  it('does not reassure the operator about an empty queue that failed to load', async () => {
    hooks.queue = { ...emptyList('characters', []), error: new Error('Failed to fetch') };

    await renderConsole();
    openTab('Queue');

    expect(screen.queryByText('Queue is empty.')).toBeNull();
    // The banner explaining *why* a queue is legitimately empty is the most
    // misleading thing that could render over a failed request.
    expect(screen.queryByText(/REQUIRE_CHARACTER_REVIEW/)).toBeNull();
    expect(screen.getByText(/Couldn't load this/)).toBeTruthy();
  });

  it('does not report "no users match" when the user search failed', async () => {
    hooks.users = { ...emptyList('users', []), error: new Error('boom') };

    await renderConsole();
    openTab('Users');

    expect(screen.queryByText('No users match.')).toBeNull();
    expect(screen.getByText(/Couldn't load this/)).toBeTruthy();
  });

  it('marks the stat row as failed rather than showing a reassuring dash', async () => {
    hooks.stats = { stats: null, error: new Error('boom'), refresh: vi.fn() };

    await renderConsole();

    expect(screen.queryByText('—')).toBeNull();
    expect(screen.getAllByText('!').length).toBeGreaterThan(0);
  });

  it('still shows the empty states when the request genuinely succeeded', async () => {
    await renderConsole();

    expect(screen.getByText('Nothing waiting.')).toBeTruthy();
    expect(screen.queryByText(/Couldn't load this/)).toBeNull();
  });
});

describe('the report card names what it acts on', () => {
  it('names the account the ban control will ban', async () => {
    hooks.reports = { reports: [pendingReport()], isLoading: false, error: undefined, refresh: vi.fn() };

    await renderConsole();

    // Four identically sized buttons, one of which is terminal for a person.
    expect(screen.getByRole('button', { name: 'Ban @spammer' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Ban user' })).toBeNull();
  });

  it('shows the creator on the card, not only the reporter', async () => {
    hooks.reports = { reports: [pendingReport()], isLoading: false, error: undefined, refresh: vi.fn() };

    await renderConsole();

    expect(screen.getByText('by @spammer')).toBeTruthy();
    expect(screen.getByText(/reported by @reporter/)).toBeTruthy();
  });

  it('falls back to a first name when the creator has no username', async () => {
    const r = pendingReport();
    r.character.creator = { id: 'user_1', username: null, firstName: 'Sam' };
    hooks.reports = { reports: [r], isLoading: false, error: undefined, refresh: vi.fn() };

    await renderConsole();

    expect(screen.getByRole('button', { name: 'Ban Sam' })).toBeTruthy();
  });
});

describe('a queue card says why the character is there', () => {
  const show = (c: Record<string, unknown>) => {
    hooks.queue = { ...emptyList('characters', [c]), error: undefined };
  };

  it('marks an operator suspension so nobody approves it as a fresh submission', async () => {
    show(queued({ reviewReason: 'OPERATOR_SUSPENSION' }));

    await renderConsole();
    openTab('Queue');

    expect(screen.getByText('suspended by operator')).toBeTruthy();
  });

  it('says how many reports are still open against a reported character', async () => {
    show(queued({ reviewReason: 'REPORT_THRESHOLD', pendingReports: 2 }));

    await renderConsole();
    openTab('Queue');

    expect(screen.getByText('reported · 2 open')).toBeTruthy();
  });

  it('flags a reported character with nothing left open as ready to approve', async () => {
    // The restore could not fire — concurrent dismissals, or a reporter's
    // account taking its pending report with it. This badge is how an
    // operator finds it.
    show(queued({ reviewReason: 'REPORT_THRESHOLD', pendingReports: 0 }));

    await renderConsole();
    openTab('Queue');

    expect(screen.getByText('reported · 0 open')).toBeTruthy();
  });

  it('marks a genuinely new submission', async () => {
    show(queued());

    await renderConsole();
    openTab('Queue');

    expect(screen.getByText('new submission')).toBeTruthy();
  });
});

describe('the review panel', () => {
  const characterUnderReview = {
    id: 'char_1',
    name: 'Aria',
    tagline: 'A companion for long nights',
    description: 'Long form description.',
    systemPrompt: 'You are Aria. You never break character, and you flirt relentlessly.',
    welcomeMessage: 'Hey, you found me.',
    avatarUrl: 'https://example.test/aria.png',
    personalityTags: ['flirty'],
    topicsToAvoid: ['politics'],
    genres: ['ROMANCE'],
    languages: ['en'],
    isAgeRestricted: true,
    accessLevel: 'FREE',
    visibility: 'PUBLIC',
    status: 'IN_REVIEW',
    reviewReason: 'PUBLISH_REVIEW',
    createdAt: '2026-08-30T00:00:00.000Z',
    publishedAt: null,
    creator: { id: 'user_1', username: 'maker', firstName: 'Mo' },
    pendingReports: 0,
  };

  const showQueue = () => {
    hooks.queue = { ...emptyList('characters', [queued()]), error: undefined };
  };

  it('fetches nothing until a card is opened', async () => {
    showQueue();

    await renderConsole();
    openTab('Queue');

    // Up to 50 cards on screen; none of them needs a prompt until someone
    // actually reads it.
    expect(reviewCalls.every((id) => id === null)).toBe(true);
  });

  it('shows the prompt the character will actually run', async () => {
    showQueue();
    review.character = characterUnderReview;

    await renderConsole();
    openTab('Queue');
    fireEvent.click(screen.getByRole('button', { name: /review/i }));

    expect(reviewCalls).toContain('char_1');
    expect(screen.getByText(/You are Aria\./)).toBeTruthy();
    expect(screen.getByText('Hey, you found me.')).toBeTruthy();
  });

  it('marks an 18+ persona inside the panel, not just on the card', async () => {
    showQueue();
    review.character = characterUnderReview;

    await renderConsole();
    openTab('Queue');
    fireEvent.click(screen.getByRole('button', { name: /review/i }));

    expect(screen.getByText('18+ persona')).toBeTruthy();
  });

  it('renders the avatar the queue already had and never showed', async () => {
    showQueue();
    review.character = characterUnderReview;

    await renderConsole();
    openTab('Queue');
    fireEvent.click(screen.getByRole('button', { name: /review/i }));

    const img = document.querySelector('img[src="https://example.test/aria.png"]');
    expect(img).not.toBeNull();
  });

  it('says so when the panel itself fails to load', async () => {
    showQueue();
    review.error = new Error('boom');

    await renderConsole();
    openTab('Queue');
    fireEvent.click(screen.getByRole('button', { name: /review/i }));

    expect(screen.getByText(/Couldn't load this/)).toBeTruthy();
  });
});

describe('rejecting from the queue', () => {
  const showQueue = () => {
    hooks.queue = { ...emptyList('characters', [queued()]), error: undefined };
  };

  it('sends the reason the operator typed', async () => {
    showQueue();

    await renderConsole();
    openTab('Queue');

    fireEvent.change(screen.getByPlaceholderText('Reason for rejection'), {
      target: { value: 'duplicate of an existing character' },
    });
    fireEvent.click(screen.getByRole('button', { name: /reject/i }));

    // Every rejection used to be audit-logged as "Rejected by moderator",
    // because the field this read from was never rendered.
    expect(hooks.actions.rejectCharacter).toHaveBeenCalledWith(
      'char_1',
      'duplicate of an existing character',
    );
  });

  it('will not reject without a reason', async () => {
    showQueue();

    await renderConsole();
    openTab('Queue');

    const reject = screen.getByRole('button', { name: /reject/i });
    expect((reject as HTMLButtonElement).disabled).toBe(true);

    fireEvent.click(reject);
    expect(hooks.actions.rejectCharacter).not.toHaveBeenCalled();
  });

  it('still approves without one', async () => {
    showQueue();

    await renderConsole();
    openTab('Queue');
    fireEvent.click(screen.getByRole('button', { name: /approve/i }));

    expect(hooks.actions.approveCharacter).toHaveBeenCalledWith('char_1');
  });
});

describe('finding accounts in the users tab', () => {
  it('asks for banned accounts only when the filter is on', async () => {
    await renderConsole();
    openTab('Users');

    expect(userQueries.every((q) => q.filter === undefined)).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'banned' }));

    // The backend has supported filter=banned from the start and nothing ever
    // sent it, so an operator could not enumerate who was banned.
    expect(userQueries.at(-1)?.filter).toBe('banned');
  });

  it('passes the typed search through', async () => {
    await renderConsole();
    openTab('Users');

    fireEvent.change(screen.getByPlaceholderText(/Search by username or Telegram id/), {
      target: { value: '771002003' },
    });

    expect(userQueries.at(-1)?.search).toBe('771002003');
  });
});

describe('reaching past the first page', () => {
  it('offers a load-more control that says how much is hidden', async () => {
    const loadMore = vi.fn();
    hooks.reports = {
      ...emptyList('reports', [pendingReport()]),
      hasMore: true,
      total: 137,
      loadMore,
    };

    await renderConsole();

    // The list was capped at one page and said nothing about the rest, so a
    // queue of 137 looked like a queue of 25.
    const control = screen.getByRole('button', { name: /Load more — showing 1 of 137/ });
    fireEvent.click(control);
    expect(loadMore).toHaveBeenCalled();
  });

  it('hides the control when there is nothing more', async () => {
    hooks.reports = { ...emptyList('reports', [pendingReport()]), hasMore: false, total: 1 };

    await renderConsole();

    expect(screen.queryByRole('button', { name: /Load more/ })).toBeNull();
  });

  it('offers it on the queue too', async () => {
    const loadMore = vi.fn();
    hooks.queue = { ...emptyList('characters', [queued()]), hasMore: true, total: 60, loadMore };

    await renderConsole();
    openTab('Queue');

    fireEvent.click(screen.getByRole('button', { name: /Load more — showing 1 of 60/ }));
    expect(loadMore).toHaveBeenCalled();
  });
});

describe('taking a live character down without closing the report', () => {
  it('pauses the character and leaves the report open', async () => {
    hooks.reports = { ...emptyList('reports', [pendingReport()]), error: undefined };

    await renderConsole();
    fireEvent.click(screen.getByRole('button', { name: /pause now/i }));

    // Every other control on this card resolves the report, which stamps a
    // decision the operator has not made yet.
    expect(hooks.actions.suspendCharacter).toHaveBeenCalled();
    expect((hooks.actions.suspendCharacter as ReturnType<typeof vi.fn>).mock.calls[0]![0]).toBe(
      'char_1',
    );
    expect(hooks.actions.resolveReport).not.toHaveBeenCalled();
  });

  it('sends the operator note as the reason when there is one', async () => {
    hooks.reports = { ...emptyList('reports', [pendingReport()]), error: undefined };

    await renderConsole();
    fireEvent.change(screen.getByPlaceholderText('Note (optional)'), {
      target: { value: 'legal ping, checking' },
    });
    fireEvent.click(screen.getByRole('button', { name: /pause now/i }));

    expect((hooks.actions.suspendCharacter as ReturnType<typeof vi.fn>).mock.calls[0]![1]).toBe(
      'legal ping, checking',
    );
  });

  it('is not offered when the character is already dark', async () => {
    const r = pendingReport();
    r.character.status = 'PAUSED';
    hooks.reports = { ...emptyList('reports', [r]), error: undefined };

    await renderConsole();

    expect(screen.queryByRole('button', { name: /pause now/i })).toBeNull();
  });
});

describe('the console refreshes itself after an action', () => {
  it('wires a refresh that reloads every list', async () => {
    const reports = { ...emptyList('reports', [pendingReport()]) };
    const queue = emptyList('characters');
    const users = emptyList('users');
    hooks.reports = reports;
    hooks.queue = queue;
    hooks.users = users;

    await renderConsole();
    hooks.onChanged?.();

    // A resolution can suspend a character and ban its creator, so every list
    // is potentially stale — not only the one the button lives in.
    expect(reports.refresh).toHaveBeenCalled();
    expect(queue.refresh).toHaveBeenCalled();
    expect(users.refresh).toHaveBeenCalled();
  });
});

describe('looking at what was reported', () => {
  it('opens the reported character, not just its name', async () => {
    hooks.reports = { ...emptyList('reports', [pendingReport()]), error: undefined };
    review.character = {
      id: 'char_1',
      name: 'Aria',
      tagline: 't',
      description: null,
      systemPrompt: 'The prompt that was reported.',
      welcomeMessage: 'hi',
      avatarUrl: 'https://example.test/reported.png',
      personalityTags: [],
      topicsToAvoid: [],
      genres: [],
      languages: ['en'],
      isAgeRestricted: true,
      accessLevel: 'FREE',
      visibility: 'PUBLIC',
      status: 'PUBLISHED',
      reviewReason: null,
      createdAt: '2026-09-01T00:00:00.000Z',
      publishedAt: null,
      creator: { id: 'user_1', username: 'spammer', firstName: 'Sam' },
      pendingReports: 1,
    };

    await renderConsole();
    fireEvent.click(screen.getByRole('button', { name: /look at it/i }));

    // Reports are the only control, so a report card that cannot show the
    // image leaves the operator suspending blind.
    expect(reviewCalls).toContain('char_1');
    expect(screen.getByText('The prompt that was reported.')).toBeTruthy();
    expect(document.querySelector('img[src="https://example.test/reported.png"]')).not.toBeNull();
  });

  it('fetches nothing until the operator opens it', async () => {
    hooks.reports = { ...emptyList('reports', [pendingReport()]), error: undefined };

    await renderConsole();

    expect(reviewCalls.every((id) => id === null)).toBe(true);
  });
});
