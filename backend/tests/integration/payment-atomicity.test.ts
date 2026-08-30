import { describe, expect, it } from 'vitest';
import { prisma } from '../../src/utils/db.js';
import { paymentService } from '../../src/services/payment.service.js';
import type { TgSuccessfulPayment } from '../../src/utils/telegram-bot.js';
import { makeUser, readEnergy } from './helpers.js';

const LARGE_PACK = { productId: 'energy_large', starsPrice: 700, energyAmount: 3500 };
const BASE_TIER = { productId: 'sub_base', starsPrice: 700, energyAmount: 3500 };

function payment(overrides: Partial<TgSuccessfulPayment> = {}): TgSuccessfulPayment {
  return {
    currency: 'XTR',
    total_amount: LARGE_PACK.starsPrice,
    invoice_payload: `energy:productId=${LARGE_PACK.productId}`,
    telegram_payment_charge_id: `charge_${Math.random().toString(36).slice(2)}`,
    provider_payment_charge_id: 'p',
    ...overrides,
  } as TgSuccessfulPayment;
}

/**
 * Regression lock for silently lost payments.
 *
 * processEnergyPayment upserted the transaction to COMPLETED and THEN credited
 * the energy, as two separate statements. The credit went through
 * energyService.addBonusEnergy, which swallows every error and returns
 * `{ success: false }` — a return the caller ignored. So a transient failure
 * produced a COMPLETED transaction, no energy, and an "energy added"
 * confirmation to the user. The webhook had already 200'd, so Telegram never
 * redelivered, and the duplicate guard skipped a manual replay.
 */
describe('payment credit atomicity', () => {
  it('commits the transaction row and the energy together', async () => {
    const user = await makeUser();

    await paymentService.handleSuccessfulPayment(Number(user.telegramId), payment());

    expect((await readEnergy(user.id)).bonus).toBe(LARGE_PACK.energyAmount);
    expect(
      await prisma.starTransaction.count({ where: { userId: user.id, status: 'COMPLETED' } })
    ).toBe(1);
  });

  // A real in-transaction failure: bonusEnergy is int4, so crediting on top of
  // a near-max balance overflows and Postgres aborts the transaction. Mocking
  // prisma.user.update would not work — the transactional client is a separate
  // object and never sees the spy.
  const NEAR_INT4_MAX = 2_147_483_000;

  it('writes no COMPLETED row when the credit fails', async () => {
    const user = await makeUser({ bonusEnergy: NEAR_INT4_MAX });

    await expect(
      paymentService.handleSuccessfulPayment(Number(user.telegramId), payment())
    ).rejects.toThrow();

    // The whole thing rolled back: balance untouched AND no COMPLETED row.
    expect((await readEnergy(user.id)).bonus).toBe(NEAR_INT4_MAX);
    expect(
      await prisma.starTransaction.count({ where: { userId: user.id, status: 'COMPLETED' } })
    ).toBe(0);
  });

  it('a failed credit stays replayable — the charge id is not burned', async () => {
    const user = await makeUser({ bonusEnergy: NEAR_INT4_MAX });
    const charge = payment();

    await expect(
      paymentService.handleSuccessfulPayment(Number(user.telegramId), charge)
    ).rejects.toThrow();

    // Once the underlying problem is gone, a replay of the SAME charge lands.
    await prisma.user.update({ where: { id: user.id }, data: { bonusEnergy: 0 } });
    await paymentService.handleSuccessfulPayment(Number(user.telegramId), charge);

    expect((await readEnergy(user.id)).bonus).toBe(LARGE_PACK.energyAmount);
  });

  it('subscriptions grant Plus and energy together, or neither', async () => {
    const user = await makeUser({ bonusEnergy: NEAR_INT4_MAX });

    await expect(
      paymentService.handleSuccessfulPayment(
        Number(user.telegramId),
        payment({
          invoice_payload: `sub:productId=${BASE_TIER.productId}`,
          total_amount: BASE_TIER.starsPrice,
        })
      )
    ).rejects.toThrow();

    const row = await prisma.user.findUniqueOrThrow({
      where: { id: user.id },
      select: { isPlus: true, bonusEnergy: true },
    });

    // No half-applied subscription: not Plus, balance untouched, no row.
    expect(row.isPlus).toBe(false);
    expect(row.bonusEnergy).toBe(NEAR_INT4_MAX);
    expect(
      await prisma.starTransaction.count({ where: { userId: user.id, status: 'COMPLETED' } })
    ).toBe(0);
  });

  it('a successful subscription grants both', async () => {
    const user = await makeUser();

    await paymentService.handleSuccessfulPayment(
      Number(user.telegramId),
      payment({
        invoice_payload: `sub:productId=${BASE_TIER.productId}`,
        total_amount: BASE_TIER.starsPrice,
      })
    );

    const row = await prisma.user.findUniqueOrThrow({
      where: { id: user.id },
      select: { isPlus: true, bonusEnergy: true },
    });

    expect(row.isPlus).toBe(true);
    expect(row.bonusEnergy).toBe(BASE_TIER.energyAmount);
  });
});
