import { describe, expect, it, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useAdminActions } from '@/hooks/use-admin';
import { apiClient } from '@/lib/telegram/api';

/**
 * The operator console's buttons are the only path from "a report exists" to
 * "a report is actioned". This covers the wiring underneath each button —
 * which endpoint it calls, with what body, and that a refusal surfaces the
 * server's message rather than being swallowed.
 *
 * What the buttons then *do* is covered by
 * backend/tests/integration/report-resolution.test.ts, which exists because
 * pressing them for real showed the server was stamping the report and
 * skipping the action.
 */
describe('useAdminActions', () => {
  const setup = () => {
    const post = vi.spyOn(apiClient, 'post').mockResolvedValue({ success: true, data: {} } as never);
    const { result } = renderHook(() => useAdminActions());
    return { post, result };
  };

  it('resolves a report with the chosen resolution and note', async () => {
    const { post, result } = setup();

    await act(async () => {
      await result.current.resolveReport('rep_1', 'CONTENT_REMOVED', 'verified');
    });

    expect(post).toHaveBeenCalledWith('/admin/reports/rep_1/resolve', {
      action: 'CONTENT_REMOVED',
      note: 'verified',
    });
  });

  it.each([
    ['DISMISSED'],
    ['CONTENT_REMOVED'],
    ['USER_BANNED'],
    ['CHARACTER_SUSPENDED'],
  ] as const)('sends %s verbatim — the server enum is strict', async (resolution) => {
    const { post, result } = setup();

    await act(async () => {
      await result.current.resolveReport('rep_1', resolution);
    });

    expect(post.mock.calls[0]?.[1]).toMatchObject({ action: resolution });
  });

  it('approves and rejects characters on the right endpoints', async () => {
    const { post, result } = setup();

    await act(async () => {
      await result.current.approveCharacter('char_1');
      await result.current.rejectCharacter('char_2', 'not allowed');
    });

    expect(post).toHaveBeenNthCalledWith(1, '/admin/characters/char_1/approve', undefined);
    expect(post).toHaveBeenNthCalledWith(2, '/admin/characters/char_2/reject', { reason: 'not allowed' });
  });

  it('bans and unbans users', async () => {
    const { post, result } = setup();

    await act(async () => {
      await result.current.banUser('user_1', 'spam');
      await result.current.unbanUser('user_1');
    });

    expect(post).toHaveBeenNthCalledWith(1, '/admin/users/user_1/ban', { reason: 'spam' });
    expect(post).toHaveBeenNthCalledWith(2, '/admin/users/user_1/unban', undefined);
  });

  it('surfaces the server message instead of swallowing a refusal', async () => {
    vi.spyOn(apiClient, 'post').mockRejectedValue(new Error('Admin access required'));
    const { result } = renderHook(() => useAdminActions());

    let outcome: { ok: boolean; message?: string } = { ok: true };
    await act(async () => {
      outcome = await result.current.banUser('user_1', 'spam');
    });

    expect(outcome.ok).toBe(false);
    expect(outcome.message).toBe('Admin access required');
  });

  it('does not re-enable one action because another finished', async () => {
    let releaseA: (v: unknown) => void = () => {};
    let releaseB: (v: unknown) => void = () => {};
    const post = vi
      .spyOn(apiClient, 'post')
      .mockImplementationOnce(() => new Promise((r) => (releaseA = r)) as never)
      .mockImplementationOnce(() => new Promise((r) => (releaseB = r)) as never);

    const { result } = renderHook(() => useAdminActions());

    let aDone: Promise<unknown> = Promise.resolve();
    let bDone: Promise<unknown> = Promise.resolve();
    await act(async () => {
      aDone = result.current.banUser('user_a', 'spam');
      bDone = result.current.approveCharacter('char_b');
    });

    expect(result.current.isPending('user_a')).toBe(true);
    expect(result.current.isPending('char_b')).toBe(true);

    await act(async () => {
      releaseA({ success: true, data: {} });
      await aDone;
    });

    // One slot meant a's completion cleared b's spinner and re-enabled its
    // buttons while the request was still open.
    expect(result.current.isPending('user_a')).toBe(false);
    expect(result.current.isPending('char_b')).toBe(true);

    await act(async () => {
      releaseB({ success: true, data: {} });
      await bDone;
    });
    expect(post).toHaveBeenCalledTimes(2);
  });

  it('ignores a second click on the same target while the first is in flight', async () => {
    let release: (v: unknown) => void = () => {};
    const post = vi
      .spyOn(apiClient, 'post')
      .mockImplementation(() => new Promise((r) => (release = r)) as never);

    const { result } = renderHook(() => useAdminActions());

    let first: Promise<unknown> = Promise.resolve();
    let second: { ok: boolean; message?: string } = { ok: true };
    await act(async () => {
      first = result.current.approveCharacter('char_1');
      second = await result.current.approveCharacter('char_1');
    });

    // Approve, reject and ban have no server-side guard against a repeat, so
    // a double click landed twice.
    expect(second.ok).toBe(false);
    expect(post).toHaveBeenCalledTimes(1);

    await act(async () => {
      release({ success: true, data: {} });
      await first;
    });
  });

  it('refreshes the lists after a successful action', async () => {
    vi.spyOn(apiClient, 'post').mockResolvedValue({ success: true, data: {} } as never);
    const onChanged = vi.fn();
    const { result } = renderHook(() => useAdminActions(onChanged));

    await act(async () => {
      await result.current.resolveReport('rep_1', 'DISMISSED');
    });

    // This used to be a globalMutate matching any cache key containing
    // "/admin/", which stopped matching the moment the lists became infinite
    // hooks: the stat row updated and the list went on rendering a report the
    // server had already closed.
    expect(onChanged).toHaveBeenCalledTimes(1);
  });

  it('does not refresh when the action was refused', async () => {
    vi.spyOn(apiClient, 'post').mockRejectedValue(new Error('Report is already resolved'));
    const onChanged = vi.fn();
    const { result } = renderHook(() => useAdminActions(onChanged));

    await act(async () => {
      await result.current.resolveReport('rep_1', 'DISMISSED');
    });

    expect(onChanged).not.toHaveBeenCalled();
  });
});
