import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { prisma } from '../../src/utils/db.js';
import { authHeader, makeCharacter, makeUser } from './helpers.js';

const app = createApp();
const API = '/api/v1';

/**
 * Regression lock for cascading away financial history.
 *
 * Every relation on User was onDelete: Cascade, so DELETE /users/me destroyed
 * the user's StarTransaction and CreatorEarning rows — the payment and payout
 * record. creator_earnings in particular is unreconstructible: revenue is
 * attributed per message with no audit row to replay from.
 */
describe('account deletion', () => {
  it('hard-deletes a user with no financial history', async () => {
    const user = await makeUser();
    const auth = await authHeader(user);

    const res = await request(app).delete(`${API}/users/me`).set('Authorization', auth);

    expect(res.status).toBe(200);
    expect(res.body.data.anonymised).toBe(false);
    expect(await prisma.user.count({ where: { id: user.id } })).toBe(0);
  });

  it('keeps the payment record and anonymises instead', async () => {
    const user = await makeUser({ telegramId: 780_001 });
    await prisma.starTransaction.create({
      data: {
        userId: user.id,
        type: 'ENERGY_PURCHASE',
        status: 'COMPLETED',
        starsAmount: 700,
        energyAmount: 3500,
        telegramPaymentId: 'charge_keepme',
      },
    });
    const auth = await authHeader(user);

    const res = await request(app).delete(`${API}/users/me`).set('Authorization', auth);

    expect(res.status).toBe(200);
    expect(res.body.data.anonymised).toBe(true);

    expect(await prisma.starTransaction.count({ where: { userId: user.id } })).toBe(1);

    const row = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(row.firstName).toBe('Deleted user');
    expect(row.username).toBeNull();
    expect(row.avatarUrl).toBeNull();
    expect(row.isBanned).toBe(true);
  });

  it('keeps creator earnings too', async () => {
    const creator = await makeUser({ isCreator: true, telegramId: 780_002 });
    const character = await makeCharacter(creator);
    await prisma.creatorEarning.create({
      data: {
        creatorId: creator.id,
        characterId: character.id,
        periodStart: new Date('2026-08-01'),
        periodEnd: new Date('2026-08-02'),
        grossRevenue: 1,
        aiCosts: 0,
        infraCosts: 0,
        netRevenue: 1,
        creatorShare: 0.5,
        platformShare: 0.5,
        messageCount: 1,
        uniqueUsers: 1,
      },
    });
    const auth = await authHeader(creator);

    const res = await request(app).delete(`${API}/users/me`).set('Authorization', auth);

    expect(res.status).toBe(200);
    expect(await prisma.creatorEarning.count({ where: { creatorId: creator.id } })).toBe(1);
  });

  it('revokes the sessions of an anonymised account', async () => {
    const user = await makeUser({ telegramId: 780_003 });
    await prisma.starTransaction.create({
      data: {
        userId: user.id,
        type: 'ENERGY_PURCHASE',
        status: 'COMPLETED',
        starsAmount: 150,
        energyAmount: 750,
        telegramPaymentId: 'charge_session',
      },
    });
    const auth = await authHeader(user);

    await request(app).delete(`${API}/users/me`).set('Authorization', auth);

    const after = await request(app).get(`${API}/users/me/energy`).set('Authorization', auth);
    expect(after.status).toBe(401);
  });
});
