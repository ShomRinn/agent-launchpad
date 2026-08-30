import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { generateToken } from '../../src/utils/jwt.js';
import { signInitData } from '../helpers/initdata.js';
import { makeUser } from './helpers.js';

const app = createApp();
const API = '/api/v1';
const PLATFORM_TOKEN = '111111:TEST-MAIN-BOT-TOKEN';

async function login(telegramId: number): Promise<string> {
  const res = await request(app)
    .post(`${API}/auth/login`)
    .send({
      initData: signInitData(PLATFORM_TOKEN, {
        user: { id: telegramId, first_name: 'Session' },
      }),
    });

  expect(res.status).toBe(200);
  return res.body.data.accessToken as string;
}

const me = (token: string) =>
  request(app).get(`${API}/users/me/energy`).set('Authorization', `Bearer ${token}`);

/**
 * Regression lock for logout doing nothing.
 *
 * authenticateJwt verified the JWT signature, reloaded the user, and never
 * consulted the session store. `req.sessionToken` was set to the bearer JWT
 * while sessions are keyed by the opaque token in the `sessionId` claim — so
 * POST /auth/logout deleted a Redis key that never existed, `isCurrent` could
 * never be true, and DELETE /sessions revoked every session INCLUDING the
 * caller's. A stolen token was good for its full 7 days.
 */
describe('session revocation', () => {
  it('logout actually invalidates the token', async () => {
    const token = await login(760_001);

    expect((await me(token)).status).toBe(200);

    const out = await request(app)
      .post(`${API}/auth/logout`)
      .set('Authorization', `Bearer ${token}`);
    expect(out.status).toBe(200);

    expect((await me(token)).status).toBe(401);
  });

  it('logout-all invalidates every token for the user', async () => {
    const first = await login(760_002);
    const second = await login(760_002);

    await request(app).post(`${API}/auth/logout-all`).set('Authorization', `Bearer ${first}`);

    expect((await me(first)).status).toBe(401);
    expect((await me(second)).status).toBe(401);
  });

  it('one user logging out does not affect another', async () => {
    const a = await login(760_003);
    const b = await login(760_004);

    await request(app).post(`${API}/auth/logout`).set('Authorization', `Bearer ${a}`);

    expect((await me(a)).status).toBe(401);
    expect((await me(b)).status).toBe(200);
  });

  it('marks exactly one listed session as the current one', async () => {
    const token = await login(760_005);
    await login(760_005);

    const res = await request(app)
      .get(`${API}/auth/sessions`)
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    const sessions = (res.body.data.sessions ?? res.body.data) as Array<{ isCurrent: boolean }>;
    expect(sessions.filter((s) => s.isCurrent)).toHaveLength(1);
  });

  it('revoking other sessions keeps the caller signed in', async () => {
    const keep = await login(760_006);
    const other = await login(760_006);

    const res = await request(app)
      .delete(`${API}/auth/sessions`)
      .set('Authorization', `Bearer ${keep}`);
    expect(res.status).toBe(200);

    expect((await me(keep)).status).toBe(200);
    expect((await me(other)).status).toBe(401);
  });

  it('rejects a validly-signed token that carries no session', async () => {
    // Exactly the shape of a token issued before session binding existed.
    const user = await makeUser({ telegramId: 760_007 });
    const legacy = generateToken({
      userId: user.id,
      telegramId: user.telegramId.toString(),
    });

    expect((await me(legacy)).status).toBe(401);
  });

  it('rejects a token whose session was dropped from the store', async () => {
    const token = await login(760_008);
    expect((await me(token)).status).toBe(200);

    const { redis } = await import('../../src/utils/redis.js');
    await redis.flushdb();

    expect((await me(token)).status).toBe(401);
  });
});
