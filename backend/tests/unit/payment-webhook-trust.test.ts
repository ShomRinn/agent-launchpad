import { beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '../../src/utils/db.js';
import { energyService } from '../../src/services/energy.service.js';
import { userService } from '../../src/services/user.service.js';
import { paymentService } from '../../src/services/payment.service.js';
import type { TgSuccessfulPayment } from '../../src/utils/telegram-bot.js';

const TELEGRAM_USER_ID = 4242;
const USER = { id: 'user_1', telegramId: BigInt(TELEGRAM_USER_ID) };

// From ENERGY_PRODUCTS in payment.service.ts.
const LARGE_PACK = { productId: 'energy_large', starsPrice: 700, energyAmount: 3500 };

function successfulPayment(overrides: Partial<TgSuccessfulPayment> = {}): TgSuccessfulPayment {
  return {
    currency: 'XTR',
    total_amount: LARGE_PACK.starsPrice,
    invoice_payload: `energy:productId=${LARGE_PACK.productId}`,
    telegram_payment_charge_id: `charge_${Math.random().toString(36).slice(2)}`,
    provider_payment_charge_id: 'provider_charge',
    ...overrides,
  } as TgSuccessfulPayment;
}

function installSpies() {
  vi.spyOn(prisma.starTransaction, 'findUnique').mockResolvedValue(null as never);
  vi.spyOn(prisma.starTransaction, 'findFirst').mockResolvedValue(null as never);
  vi.spyOn(userService, 'getUserByTelegramId').mockResolvedValue(USER as never);
  vi.spyOn(prisma.character, 'update').mockResolvedValue({} as never);

  return {
    upsert: vi.spyOn(prisma.starTransaction, 'upsert').mockResolvedValue({} as never),
    addBonusEnergy: vi
      .spyOn(energyService, 'addBonusEnergy')
      .mockResolvedValue({ success: true } as never),
  };
}

let upsert: ReturnType<typeof installSpies>['upsert'];
let addBonusEnergy: ReturnType<typeof installSpies>['addBonusEnergy'];

beforeEach(() => {
  ({ upsert, addBonusEnergy } = installSpies());
});

/**
 * Regression lock for forged payments.
 *
 * The webhook only verified its secret when NODE_ENV === 'production', and
 * docker-compose.yml pins NODE_ENV=development — so on the shipped config a
 * forged `successful_payment` POST was accepted. Nothing then checked the
 * currency or compared the amount to the product price, so the payload alone
 * decided how much energy to mint.
 */
describe('handleSuccessfulPayment — amount and currency', () => {
  it('credits a payment that matches the product price', async () => {
    await paymentService.handleSuccessfulPayment(TELEGRAM_USER_ID, successfulPayment());

    expect(upsert).toHaveBeenCalled();
    expect(addBonusEnergy).toHaveBeenCalledWith(USER.id, LARGE_PACK.energyAmount);
  });

  it('refuses a payment in a currency other than Stars', async () => {
    await paymentService.handleSuccessfulPayment(
      TELEGRAM_USER_ID,
      successfulPayment({ currency: 'USD' })
    );

    expect(upsert).not.toHaveBeenCalled();
    expect(addBonusEnergy).not.toHaveBeenCalled();
  });

  it('refuses to mint 3,500 energy for 1 Star', async () => {
    await paymentService.handleSuccessfulPayment(
      TELEGRAM_USER_ID,
      successfulPayment({ total_amount: 1 })
    );

    expect(upsert).not.toHaveBeenCalled();
    expect(addBonusEnergy).not.toHaveBeenCalled();
  });

  it('refuses an amount that overshoots the product price', async () => {
    await paymentService.handleSuccessfulPayment(
      TELEGRAM_USER_ID,
      successfulPayment({ total_amount: LARGE_PACK.starsPrice + 1 })
    );

    expect(addBonusEnergy).not.toHaveBeenCalled();
  });

  it('refuses a payload naming a product that does not exist', async () => {
    await paymentService.handleSuccessfulPayment(
      TELEGRAM_USER_ID,
      successfulPayment({ invoice_payload: 'energy:productId=energy_infinite' })
    );

    expect(upsert).not.toHaveBeenCalled();
    expect(addBonusEnergy).not.toHaveBeenCalled();
  });

  it('still skips a charge id it has already completed', async () => {
    vi.spyOn(prisma.starTransaction, 'findUnique').mockResolvedValue({
      status: 'COMPLETED',
    } as never);

    await paymentService.handleSuccessfulPayment(TELEGRAM_USER_ID, successfulPayment());

    expect(upsert).not.toHaveBeenCalled();
    expect(addBonusEnergy).not.toHaveBeenCalled();
  });
});

describe('handleSuccessfulPayment — subscriptions', () => {
  it('refuses an unresolvable subscription payload instead of granting a tier', async () => {
    await paymentService.handleSuccessfulPayment(
      TELEGRAM_USER_ID,
      successfulPayment({
        invoice_payload: 'sub:productId=sub_nonexistent',
        total_amount: 1,
      })
    );

    expect(upsert).not.toHaveBeenCalled();
  });
});
