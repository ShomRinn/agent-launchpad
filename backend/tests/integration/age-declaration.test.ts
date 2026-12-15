import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { prisma } from '../../src/utils/db.js';
import { authHeader, makeUser } from './helpers.js';

const app = createApp();
const API = '/api/v1';

/**
 * A user could switch on 18+ content having asserted nothing.
 *
 * restrictedContentEnabled was a plain boolean in the PUT /users/me body, and there were
 * two more routes that flipped it with no body at all. Nothing anywhere
 * recorded that a person had been asked their age, because nothing ever asked.
 *
 * These assert against the ROW, not the response status: zod strips unknown
 * keys, so the old request still returns 200 and a status assertion would pass
 * without proving anything.
 */
describe('the age declaration', () => {
  it('cannot be set through a plain profile update', async () => {
    const user = await makeUser();

    const res = await request(app)
      .put(`${API}/users/me`)
      .set('Authorization', await authHeader(user))
      .send({ restrictedContentEnabled: true });

    expect(res.status).toBe(200);

    const after = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(after.restrictedContentEnabled).toBe(false);
    expect(after.ageDeclaredAt).toBeNull();
  });

  it('no longer has a route that enables 18+ content without asking', async () => {
    const user = await makeUser();
    const auth = await authHeader(user);

    expect((await request(app).post(`${API}/users/me/restricted-content/enable`).set('Authorization', auth)).status).toBe(404);
    expect((await request(app).post(`${API}/users/me/restricted-content/disable`).set('Authorization', auth)).status).toBe(404);
  });

  it('records a yes', async () => {
    const user = await makeUser();

    const res = await request(app)
      .post(`${API}/users/me/age-declaration`)
      .set('Authorization', await authHeader(user))
      .send({ isAgeRestricted: true });

    expect(res.status).toBe(200);
    const after = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(after.restrictedContentEnabled).toBe(true);
    expect(after.ageDeclaredAt).not.toBeNull();
  });

  it('records a no, so the app stops asking', async () => {
    const user = await makeUser();

    const res = await request(app)
      .post(`${API}/users/me/age-declaration`)
      .set('Authorization', await authHeader(user))
      .send({ isAgeRestricted: false });

    expect(res.status).toBe(200);
    const after = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(after.restrictedContentEnabled).toBe(false);
    // A "no" is an answer. Without the timestamp the interstitial reappears on
    // every launch until the user gives the other one.
    expect(after.ageDeclaredAt).not.toBeNull();
  });

  it('is reversible', async () => {
    const user = await makeUser();
    const auth = await authHeader(user);

    await request(app).post(`${API}/users/me/age-declaration`).set('Authorization', auth).send({ isAgeRestricted: false });
    await request(app).post(`${API}/users/me/age-declaration`).set('Authorization', auth).send({ isAgeRestricted: true });

    expect((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).restrictedContentEnabled).toBe(true);
  });

  it('refuses a body that is not a boolean', async () => {
    const user = await makeUser();

    const res = await request(app)
      .post(`${API}/users/me/age-declaration`)
      .set('Authorization', await authHeader(user))
      .send({ isAgeRestricted: 'yes' });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('is cleared when the account is deleted', async () => {
    const user = await makeUser({ restrictedContentEnabled: true, ageDeclaredAt: new Date() });
    const auth = await authHeader(user);

    // The anonymise branch keeps the row for financial history, so anything
    // personal on it has to be cleared explicitly.
    await prisma.starTransaction.create({
      data: { userId: user.id, type: 'ENERGY_PURCHASE', status: 'COMPLETED', starsAmount: 100 },
    });

    const res = await request(app).delete(`${API}/users/me`).set('Authorization', auth).send();
    expect(res.status).toBe(200);

    const after = await prisma.user.findUnique({ where: { id: user.id } });
    if (after) {
      expect(after.ageDeclaredAt).toBeNull();
      expect(after.restrictedContentEnabled).toBe(false);
    }
  });
});
