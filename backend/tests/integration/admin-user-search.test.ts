import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { prisma } from '../../src/utils/db.js';
import { authHeader, makeUser } from './helpers.js';

const app = createApp();
const API = '/api/v1';

/**
 * The console's search box says "username or Telegram id" and could only match
 * a username or a first name: telegramId is a BigInt, so `contains` cannot
 * express it. An operator searching the id printed on every row got an empty
 * list and concluded the account did not exist.
 *
 * The banned filter is the other half of ban recovery — the list is the newest
 * 25 accounts, so a ban issued months ago is unreachable without it.
 */

const ADMIN_TELEGRAM_ID = 900_001;

async function operator() {
  return authHeader(await makeUser({ telegramId: ADMIN_TELEGRAM_ID }));
}

describe('finding a user in the console', () => {
  it('finds a user by their exact Telegram id', async () => {
    const auth = await operator();
    const target = await makeUser({ telegramId: 771_002_003 });
    // makeUser names accounts `user<telegramId>`, so a digits-only search
    // would match on username and this test would pass without the fix.
    await prisma.user.update({
      where: { id: target.id },
      data: { username: 'quiet_handle', firstName: 'Quiet' },
    });

    const res = await request(app)
      .get(`${API}/admin/users?search=771002003`)
      .set('Authorization', auth);

    expect(res.status).toBe(200);
    expect((res.body.data.users as Array<{ id: string }>).map((u) => u.id)).toContain(target.id);
  });

  it('still matches on username', async () => {
    const auth = await operator();
    const target = await makeUser();

    const res = await request(app)
      .get(`${API}/admin/users?search=${encodeURIComponent(target.username!)}`)
      .set('Authorization', auth);

    expect(res.status).toBe(200);
    expect((res.body.data.users as Array<{ id: string }>).map((u) => u.id)).toContain(target.id);
  });

  it('answers an out-of-range numeric search with an empty list, not a 500', async () => {
    const auth = await operator();

    // 19 digits and still larger than int8's maximum, which is why the bound
    // is numeric rather than a digit-count regex.
    const res = await request(app)
      .get(`${API}/admin/users?search=9999999999999999999`)
      .set('Authorization', auth);

    expect(res.status).toBe(200);
    expect(res.body.data.users).toEqual([]);
  });

  it('handles an absurdly long numeric search', async () => {
    const auth = await operator();

    const res = await request(app)
      .get(`${API}/admin/users?search=${'9'.repeat(40)}`)
      .set('Authorization', auth);

    expect(res.status).toBe(200);
  });

  it('lists only banned accounts under filter=banned', async () => {
    const auth = await operator();
    const banned = await makeUser({ isBanned: true });
    const ordinary = await makeUser();

    const res = await request(app)
      .get(`${API}/admin/users?filter=banned&limit=100`)
      .set('Authorization', auth);

    expect(res.status).toBe(200);
    const ids = (res.body.data.users as Array<{ id: string }>).map((u) => u.id);
    expect(ids).toContain(banned.id);
    expect(ids).not.toContain(ordinary.id);
  });
});
