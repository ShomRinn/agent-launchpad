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

const refundOf = (p: TgSuccessfulPayment) => ({
  telegram_payment_charge_id: p.telegram_payment_charge_id,
  total_amount: p.total_amount,
  invoice_payload: p.invoice_payload,
});

/**
 * Regression lock for refund-and-keep.
 *
 * handleRefundedPayment flipped the row to REFUNDED and stopped, with a
 * comment calling the clawback "a business decision". In practice: buy 3,500
 * energy, refund it through Telegram, keep the energy. Same for Plus — the
 * subscription stayed active for the rest of the period, paid for with money
 * that had been returned.
 */
describe('refunds', () => {
  it('takes back the energy it granted', async () => {
    const user = await makeUser();
    const charge = payment();

    await paymentService.handleSuccessfulPayment(Number(user.telegramId), charge);
    expect((await readEnergy(user.id)).bonus).toBe(LARGE_PACK.energyAmount);

    await paymentService.handleRefundedPayment(Number(user.telegramId), refundOf(charge));

    expect((await readEnergy(user.id)).bonus).toBe(0);
    const row = await prisma.starTransaction.findFirstOrThrow({ where: { userId: user.id } });
    expect(row.status).toBe('REFUNDED');
  });

  it('revokes Plus when a subscription is refunded', async () => {
    const user = await makeUser();
    const charge = payment({
      invoice_payload: `sub:productId=${BASE_TIER.productId}`,
      total_amount: BASE_TIER.starsPrice,
    });

    await paymentService.handleSuccessfulPayment(Number(user.telegramId), charge);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).isPlus).toBe(true);

    await paymentService.handleRefundedPayment(Number(user.telegramId), refundOf(charge));

    const after = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(after.isPlus).toBe(false);
    expect(after.plusExpiresAt).toBeNull();
    expect(after.bonusEnergy).toBe(0);
  });

  it('clamps at zero when the energy was already spent', async () => {
    const user = await makeUser();
    const charge = payment();

    await paymentService.handleSuccessfulPayment(Number(user.telegramId), charge);
    // Spend most of it before the refund arrives.
    await prisma.user.update({ where: { id: user.id }, data: { bonusEnergy: 100 } });

    await paymentService.handleRefundedPayment(Number(user.telegramId), refundOf(charge));

    // A negative balance would lock the account out of its free daily
    // allowance too, so the unrecoverable part is absorbed.
    expect((await readEnergy(user.id)).bonus).toBe(0);
  });

  it('does not double-claw a repeated refund notification', async () => {
    const user = await makeUser({ bonusEnergy: 0 });
    const charge = payment();

    await paymentService.handleSuccessfulPayment(Number(user.telegramId), charge);
    await prisma.user.update({ where: { id: user.id }, data: { bonusEnergy: 4000 } });

    await paymentService.handleRefundedPayment(Number(user.telegramId), refundOf(charge));
    await paymentService.handleRefundedPayment(Number(user.telegramId), refundOf(charge));

    // 4000 - 3500 once, not twice.
    expect((await readEnergy(user.id)).bonus).toBe(500);
  });

  it('ignores a refund for a charge it never saw', async () => {
    const user = await makeUser({ bonusEnergy: 1000 });

    await paymentService.handleRefundedPayment(Number(user.telegramId), {
      telegram_payment_charge_id: 'charge_never_seen',
      total_amount: 700,
      invoice_payload: 'energy:productId=energy_large',
    });

    expect((await readEnergy(user.id)).bonus).toBe(1000);
  });
});
