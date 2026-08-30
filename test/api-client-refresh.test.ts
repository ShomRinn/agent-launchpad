import { describe, expect, it, vi } from 'vitest';
import { apiClient } from '@/lib/telegram/api';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

const unauthorized = () =>
  jsonResponse({ success: false, error: { code: 'TOKEN_EXPIRED', message: 'expired' } }, 401);

/**
 * Regression lock for the refresh deadlock.
 *
 * refreshToken() sets `isRefreshing = true` and then synchronously calls the
 * refresh callback. That callback issues apiClient.post('/auth/refresh'),
 * whose first statement parks it in requestQueue because a refresh is "in
 * progress" — a queue only drained after the very promise now sitting in it.
 *
 * There is no timeout and no AbortController, so any 401 carrying
 * TOKEN_EXPIRED / INVALID_TOKEN hangs the caller forever.
 */
describe('apiClient token refresh', () => {
  it('resolves the original request after refreshing, without deadlocking', async () => {
    apiClient.setAccessToken('stale-token');
    apiClient.setLogoutCallback(() => {});
    // Mirrors lib/telegram/auth.tsx: the callback refreshes THROUGH the client.
    apiClient.setRefreshCallback(async () => {
      const res = await apiClient.postRefresh<{ accessToken: string }>('/auth/refresh');
      const token = res.data?.accessToken ?? null;
      if (token) apiClient.setAccessToken(token);
      return token;
    });

    let call = 0;
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/auth/refresh')) {
        return jsonResponse({ success: true, data: { accessToken: 'fresh-token' } });
      }
      call += 1;
      return call === 1 ? unauthorized() : jsonResponse({ success: true, data: { ok: true } });
    }) as unknown as typeof fetch;

    const result = await Promise.race([
      apiClient.get('/users/me'),
      new Promise((_, reject) => setTimeout(() => reject(new Error('DEADLOCK: request never settled')), 2000)),
    ]);

    expect(result).toMatchObject({ data: { ok: true } });
  });

  it('settles concurrent requests that arrive during a refresh', async () => {
    apiClient.setAccessToken('stale-token');
    apiClient.setLogoutCallback(() => {});
    apiClient.setRefreshCallback(async () => {
      const res = await apiClient.postRefresh<{ accessToken: string }>('/auth/refresh');
      const token = res.data?.accessToken ?? null;
      if (token) apiClient.setAccessToken(token);
      return token;
    });

    let seen = 0;
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/auth/refresh')) {
        await new Promise((r) => setTimeout(r, 20));
        return jsonResponse({ success: true, data: { accessToken: 'fresh-token' } });
      }
      seen += 1;
      return seen <= 2 ? unauthorized() : jsonResponse({ success: true, data: { ok: true } });
    }) as unknown as typeof fetch;

    const settled = await Promise.race([
      Promise.allSettled([apiClient.get('/a'), apiClient.get('/b')]),
      new Promise((_, reject) => setTimeout(() => reject(new Error('DEADLOCK: requests never settled')), 3000)),
    ]);

    expect(settled).toHaveLength(2);
  });

  // Before the fix, `await response.json()` ran BEFORE the ok-check, so an HTML
  // error page threw a syntax error that surfaced as NETWORK_ERROR with
  // statusCode 0 — isRateLimited()/isUnauthorized() could never fire on it.
  it('does not lose the status code when the server returns a non-JSON error page', async () => {
    apiClient.setAccessToken('token');
    apiClient.setRefreshCallback(async () => null);
    apiClient.setLogoutCallback(() => {});

    globalThis.fetch = vi.fn(async () =>
      new Response('<html>502 Bad Gateway</html>', {
        status: 502,
        headers: { 'content-type': 'text/html' },
      })
    ) as unknown as typeof fetch;

    await expect(
      Promise.race([
        apiClient.get('/users/me'),
        new Promise((_, reject) => setTimeout(() => reject(new Error('never settled')), 2000)),
      ])
    ).rejects.toMatchObject({ statusCode: 502, code: 'UNKNOWN_ERROR' });
  });
});
