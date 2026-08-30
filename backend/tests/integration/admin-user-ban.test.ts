import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { prisma } from '../../src/utils/db.js';
import { authHeader, makeUser } from './helpers.js';
import { sessionService } from '../../src/services/cache/session.service.js';
import { userService } from '../../src/services/user.service.js';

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

  it("drops the banned user's live sessions", async () => {
    const operator = await makeUser({ telegramId: ADMIN_TELEGRAM_ID });
    const victim = await makeUser();

    // A real session, minted the way login mints one.
    const victimAuth = await authHeader(victim);
    const sessionToken = JSON.parse(
      Buffer.from(victimAuth.split(' ')[1]!.split('.')[1]!, 'base64').toString(),
    ).sessionId as string;
    expect(await sessionService.getSession(sessionToken)).not.toBeNull();

    await request(app)
      .post(`${API}/admin/users/${victim.id}/ban`)
      .set('Authorization', await authHeader(operator))
      .send({ reason: 'spam' });

    expect(await sessionService.getSession(sessionToken)).toBeNull();
  });

  it('is visible to the cached reader the bot uses', async () => {
    const operator = await makeUser({ telegramId: ADMIN_TELEGRAM_ID });
    const victim = await makeUser();

    // Prime the Redis-backed lookup the bot resolves users through.
    const primed = await userService.getUserByTelegramId(victim.telegramId);
    expect(primed?.isBanned).toBe(false);

    await request(app)
      .post(`${API}/admin/users/${victim.id}/ban`)
      .set('Authorization', await authHeader(operator))
      .send({ reason: 'spam' });

    // Without the cache drop this reads the stale row for the whole TTL, and
    // any check the bot makes against it passes the banned user through.
    expect((await userService.getUserByTelegramId(victim.telegramId))?.isBanned).toBe(true);
  });

  it('lets the user back in through the cache on unban', async () => {
    const operator = await makeUser({ telegramId: ADMIN_TELEGRAM_ID });
    const victim = await makeUser({ isBanned: true });

    expect((await userService.getUserByTelegramId(victim.telegramId))?.isBanned).toBe(true);

    await request(app)
      .post(`${API}/admin/users/${victim.id}/unban`)
      .set('Authorization', await authHeader(operator))
      .send();

    expect((await userService.getUserByTelegramId(victim.telegramId))?.isBanned).toBe(false);
  });
});
