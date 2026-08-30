import { describe, expect, it } from 'vitest';
import { redis } from '../../src/utils/redis.js';
import { energyService } from '../../src/services/energy.service.js';
import { paymentService } from '../../src/services/payment.service.js';
import type { TgSuccessfulPayment } from '../../src/utils/telegram-bot.js';
import { makeCharacter, makeUser } from './helpers.js';

const LARGE_PACK = { productId: 'energy_large', starsPrice: 700, energyAmount: 3500 };

/**
 * Regression lock for the per-character balance cache.
 *
 * getEnergyBalance cached a user-GLOBAL payload (daily allowance + bonus pool,
 * characterEnergy hardcoded to 0) under a per-character key. Two consequences:
 *
 *  - the same balance was stored once per character the user had opened, so a
 *    user with 1 energy passed the affordability gate on every one of them;
 *  - invalidateUserEnergy deletes the USER key, which nothing wrote, so after
 *    a top-up the bot kept reporting the old balance until the entries aged
 *    out.
 */
describe('energy balance cache', () => {
  it('stores one entry per user, not one per character', async () => {
    const user = await makeUser({ bonusEnergy: 100 });
    const creator = await makeUser({ isCreator: true });
    const a = await makeCharacter(creator, { name: 'A' });
    const b = await makeCharacter(creator, { name: 'B' });

    await energyService.getEnergyBalance(user.id, a.id);
    await energyService.getEnergyBalance(user.id, b.id);

    expect(await redis.keys(`user:${user.id}:energy*`)).toHaveLength(1);
  });

  it('reflects a spend made through a different character immediately', async () => {
    const user = await makeUser({ bonusEnergy: 100, dailyEnergyUsed: 10 });
    const creator = await makeUser({ isCreator: true });
    const a = await makeCharacter(creator, { name: 'A' });
    const b = await makeCharacter(creator, { name: 'B' });

    // Warm the cache from character A, then spend from character B.
    const before = await energyService.getEnergyBalance(user.id, a.id);
    expect(before?.totalAvailable).toBe(100);

    await energyService.useEnergy(user.id, b.id, 30);

    // Reading through A must NOT serve the stale pre-spend balance.
    const after = await energyService.getEnergyBalance(user.id, a.id);
    expect(after?.totalAvailable).toBe(70);
  });

  it('echoes the characterId the caller asked about', async () => {
    const user = await makeUser({ bonusEnergy: 10 });
    const creator = await makeUser({ isCreator: true });
    const a = await makeCharacter(creator, { name: 'A' });
    const b = await makeCharacter(creator, { name: 'B' });

    await energyService.getEnergyBalance(user.id, a.id);
    const fromB = await energyService.getEnergyBalance(user.id, b.id);

    expect(fromB?.characterId).toBe(b.id);
  });

  it('shows a top-up straight away instead of the pre-purchase balance', async () => {
    const user = await makeUser({ bonusEnergy: 0, dailyEnergyUsed: 10 });
    const creator = await makeUser({ isCreator: true });
    const character = await makeCharacter(creator);

    // The bot reads the balance, finds nothing, and tells the user to top up.
    const empty = await energyService.getEnergyBalance(user.id, character.id);
    expect(empty?.canSendMessage).toBe(false);

    await paymentService.handleSuccessfulPayment(Number(user.telegramId), {
      currency: 'XTR',
      total_amount: LARGE_PACK.starsPrice,
      invoice_payload: `energy:productId=${LARGE_PACK.productId}`,
      telegram_payment_charge_id: `charge_${Math.random().toString(36).slice(2)}`,
      provider_payment_charge_id: 'p',
    } as TgSuccessfulPayment);

    const afterPurchase = await energyService.getEnergyBalance(user.id, character.id);
    expect(afterPurchase?.totalAvailable).toBe(LARGE_PACK.energyAmount);
    expect(afterPurchase?.canSendMessage).toBe(true);
  });
});
