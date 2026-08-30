import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { prisma } from '../../src/utils/db.js';
import { authHeader, makeUser } from './helpers.js';

const app = createApp();
const API = '/api/v1';

/**
 * The console's Ban button, on the path an operator actually presses.
 *
 * `authenticateJwt` refuses a banned account before `requireAdmin` runs, so
 * banning an operator — their own account or a colleague's — takes the console
 * away from them for good: /unban sits behind the middleware that just said no.
 * The report-resolution path has refused this since the resolutions were made
 * real; the Users tab did not, and the Users tab is the one with a ban button
 * next to every row.
 */

const ADMIN_TELEGRAM_ID = 900_001;

describe('banning through the users tab', () => {
  it('refuses to ban an operator, so the console cannot lock itself out', async () => {
    const operator = await makeUser({ telegramId: ADMIN_TELEGRAM_ID });

    const res = await request(app)
      .post(`${API}/admin/users/${operator.id}/ban`)
      .set('Authorization', await authHeader(operator))
      .send({ reason: 'fat-fingered my own row' });

    expect(res.status).toBe(403);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: operator.id } })).isBanned).toBe(false);
  });

  it('still bans an ordinary user', async () => {
    const operator = await makeUser({ telegramId: ADMIN_TELEGRAM_ID });
    const victim = await makeUser();

    const res = await request(app)
      .post(`${API}/admin/users/${victim.id}/ban`)
      .set('Authorization', await authHeader(operator))
      .send({ reason: 'spam' });

    expect(res.status).toBe(200);
    const after = await prisma.user.findUniqueOrThrow({ where: { id: victim.id } });
    expect(after.isBanned).toBe(true);
    expect(after.banReason).toBe('spam');
  });

  it('answers a bad id with a 404 rather than a 500', async () => {
    const operator = await makeUser({ telegramId: ADMIN_TELEGRAM_ID });

    const res = await request(app)
      .post(`${API}/admin/users/does-not-exist/ban`)
      .set('Authorization', await authHeader(operator))
      .send({ reason: 'spam' });

    expect(res.status).toBe(404);
  });

  it('unbans an ordinary user again', async () => {
    const operator = await makeUser({ telegramId: ADMIN_TELEGRAM_ID });
    const victim = await makeUser({ isBanned: true });

    const res = await request(app)
      .post(`${API}/admin/users/${victim.id}/unban`)
      .set('Authorization', await authHeader(operator))
      .send();

    expect(res.status).toBe(200);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: victim.id } })).isBanned).toBe(false);
  });
});
