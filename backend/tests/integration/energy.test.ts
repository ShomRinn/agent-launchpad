import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { prisma } from '../../src/utils/db.js';
import { energyService } from '../../src/services/energy.service.js';
import { revenueService } from '../../src/services/revenue.service.js';
import { DAILY_FREE_ENERGY } from '../../src/services/user.service.js';
import { authHeader, makeCharacter, makeUser, readEnergy } from './helpers.js';

const app = createApp();
const API = '/api/v1';

const VOICE_COST = 30;
const PHOTO_COST = 15;

/**
 * The energy invariant against a real Postgres row, through the real service.
 *
 * The unit suite proves the arithmetic; this proves the conditional updateMany
 * actually lands in the database, that the balance the gate reads is the
 * balance the deduction spends, and that concurrent spends can't overdraw.
 */
describe('energy deduction against a live database', () => {
  it('spends a voice reply that straddles both pools', async () => {
    const user = await makeUser({ bonusEnergy: 25 }); // 10 daily + 25 bonus
    const creator = await makeUser({ isCreator: true });
    const character = await makeCharacter(creator);

    const result = await energyService.useEnergy(user.id, character.id, VOICE_COST);

    expect(result.success).toBe(true);

    const after = await readEnergy(user.id);
    expect(after.dailyUsed).toBe(DAILY_FREE_ENERGY); // 10 free consumed
    expect(after.bonus).toBe(25 - (VOICE_COST - DAILY_FREE_ENERGY)); // 25 - 20 = 5
  });

  it('reports only the paid portion, so the creator earns on 20 not 30', async () => {
    const user = await makeUser({ bonusEnergy: 25 });
    const creator = await makeUser({ isCreator: true });
    const character = await makeCharacter(creator);

    const result = await energyService.useEnergy(user.id, character.id, VOICE_COST);

    expect(result.paidAmount).toBe(20);
    expect(result.source).toBe('bonus');
  });

  it('a fully free message earns the creator nothing', async () => {
    const user = await makeUser({ bonusEnergy: 100 });
    const creator = await makeUser({ isCreator: true });
    const character = await makeCharacter(creator);

    const result = await energyService.useEnergy(user.id, character.id, 1);

    expect(result.paidAmount).toBe(0);
    expect(result.source).toBe('daily');

    await revenueService.attributePaidMessage({
      characterId: character.id,
      userId: user.id,
      source: result.source,
      energyConsumed: result.paidAmount,
      apiCostUsd: 0.001,
    });

    expect(await prisma.creatorEarning.count({ where: { creatorId: creator.id } })).toBe(0);
  });

  it('a paid message writes a creator earning', async () => {
    const user = await makeUser({ bonusEnergy: 100, dailyEnergyUsed: DAILY_FREE_ENERGY });
    const creator = await makeUser({ isCreator: true });
    const character = await makeCharacter(creator);

    const result = await energyService.useEnergy(user.id, character.id, PHOTO_COST);

    expect(result.paidAmount).toBe(PHOTO_COST);

    await revenueService.attributePaidMessage({
      characterId: character.id,
      userId: user.id,
      source: result.source,
      energyConsumed: result.paidAmount,
      apiCostUsd: 0.001,
    });

    expect(await prisma.creatorEarning.count({ where: { creatorId: creator.id } })).toBe(1);
  });

  it('refuses when both pools together fall short, and spends nothing', async () => {
    const user = await makeUser({ bonusEnergy: 5, dailyEnergyUsed: 5 }); // 5 + 5 = 10
    const creator = await makeUser({ isCreator: true });
    const character = await makeCharacter(creator);

    const result = await energyService.useEnergy(user.id, character.id, VOICE_COST);

    expect(result.success).toBe(false);
    expect(await readEnergy(user.id)).toEqual({ dailyUsed: 5, bonus: 5 });
  });

  it('concurrent spends never overdraw the row', async () => {
    // 10 daily + 20 bonus = 30 total, five concurrent 10-unit spends = 50 asked.
    const user = await makeUser({ bonusEnergy: 20 });
    const creator = await makeUser({ isCreator: true });
    const character = await makeCharacter(creator);

    const results = await Promise.all(
      Array.from({ length: 5 }, () => energyService.useEnergy(user.id, character.id, 10))
    );

    const spent = results.filter((r) => r.success).length * 10;
    const after = await readEnergy(user.id);

    expect(after.dailyUsed).toBeLessThanOrEqual(DAILY_FREE_ENERGY);
    expect(after.bonus).toBeGreaterThanOrEqual(0);
    expect(spent).toBeLessThanOrEqual(30);
    // Whatever succeeded must be exactly reflected in the row.
    expect(after.dailyUsed + (20 - after.bonus)).toBe(spent);
  });

  it('the balance endpoint agrees with the row after a spend', async () => {
    const user = await makeUser({ bonusEnergy: 25 });
    const creator = await makeUser({ isCreator: true });
    const character = await makeCharacter(creator);

    await energyService.useEnergy(user.id, character.id, VOICE_COST);

    const res = await request(app)
      .get(`${API}/users/me/energy`)
      .set('Authorization', await authHeader(user));

    expect(res.status).toBe(200);
    const row = await readEnergy(user.id);
    expect(res.body.data.energy.bonus).toBe(row.bonus);
    expect(res.body.data.energy.daily.used).toBe(row.dailyUsed);
  });
});

describe('withdrawals', () => {
  it('are refused while payouts are unimplemented, and mint no row', async () => {
    const creator = await makeUser({ isCreator: true });

    const res = await request(app)
      .post(`${API}/creators/withdrawals`)
      .set('Authorization', await authHeader(creator))
      .send({});

    expect(res.status).toBe(503);
    expect(await prisma.starTransaction.count({ where: { userId: creator.id } })).toBe(0);
  });

  it('the earnings summary tells the client payouts are closed', async () => {
    const creator = await makeUser({ isCreator: true });

    const res = await request(app)
      .get(`${API}/creators/earnings/summary`)
      .set('Authorization', await authHeader(creator));

    expect(res.status).toBe(200);
    expect(res.body.data.payoutsEnabled).toBe(false);
  });
});
