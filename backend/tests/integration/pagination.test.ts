import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { authHeader, makeUser } from './helpers.js';

const app = createApp();
const API = '/api/v1';

/**
 * Regression lock for hostile pagination input reaching Prisma.
 *
 * `?limit=abc` produced `take: NaN` (and, on the user routes, `take: "abc"`)
 * and came back as a 500. These endpoints are all reachable by any signed-in
 * user.
 */
describe('pagination inputs never 500', () => {
  const hostile = ['abc', '-1', '0', '99999999', 'NaN', 'Infinity', '1e400', ''];

  const routes = [
    '/users/me/favorites',
    '/users/me/transactions',
    '/users/me/history',
    '/creators/earnings/characters',
    '/creators/earnings/history',
    '/creators/withdrawals',
    '/payments/transactions',
  ];

  it.each(routes)('%s survives every hostile limit', async (route) => {
    const user = await makeUser({ isCreator: true });
    const auth = await authHeader(user);

    for (const limit of hostile) {
      const res = await request(app).get(`${API}${route}?limit=${limit}`).set('Authorization', auth);
      expect(res.status, `${route}?limit=${limit} -> ${res.status}`).toBeLessThan(500);
    }
  });

  it.each(routes)('%s survives every hostile page', async (route) => {
    const user = await makeUser({ isCreator: true });
    const auth = await authHeader(user);

    for (const page of hostile) {
      const res = await request(app).get(`${API}${route}?page=${page}`).set('Authorization', auth);
      expect(res.status, `${route}?page=${page} -> ${res.status}`).toBeLessThan(500);
    }
  });

  it('admin listings survive it too', async () => {
    const admin = await makeUser({ telegramId: 900_001 });
    const auth = await authHeader(admin);

    for (const route of ['/admin/users', '/admin/reports', '/admin/audit-log']) {
      for (const value of hostile) {
        const res = await request(app)
          .get(`${API}${route}?page=${value}&limit=${value}`)
          .set('Authorization', auth);
        expect(res.status, `${route} ?page=${value} -> ${res.status}`).toBeLessThan(500);
      }
    }
  });

  it('honours a valid limit rather than silently ignoring it', async () => {
    const user = await makeUser();
    const auth = await authHeader(user);

    const res = await request(app)
      .get(`${API}/users/me/transactions?limit=5`)
      .set('Authorization', auth);

    expect(res.status).toBe(200);
    // sendPaginated puts it under `meta`, not `pagination`.
    expect(res.body.meta?.limit).toBe(5);
  });
});
