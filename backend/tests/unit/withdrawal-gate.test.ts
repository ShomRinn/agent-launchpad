import { describe, expect, it, vi } from 'vitest';
import { prisma } from '../../src/utils/db.js';
import { revenueService } from '../../src/services/revenue.service.js';

const CREATOR_ID = 'creator_1';

/**
 * Regression lock for a Withdraw button with nothing behind it.
 *
 * processWithdrawal has zero callers and its Fragment transfer is commented
 * out — it marked the transaction COMPLETED and blanket-flipped every unpaid
 * CreatorEarning row, having moved no Stars. requestWithdrawal was live and
 * ungated, so each press minted a PENDING row that the invoice sweep then
 * turned into FAILED.
 */
describe('withdrawals while payouts are unimplemented', () => {
  it('refuses a withdrawal request instead of minting a row', async () => {
    const create = vi.spyOn(prisma.starTransaction, 'create').mockResolvedValue({} as never);

    await expect(revenueService.requestWithdrawal(CREATOR_ID)).rejects.toMatchObject({
      code: 'PAYOUTS_UNAVAILABLE',
      statusCode: 503,
    });

    expect(create).not.toHaveBeenCalled();
  });

  it('says earnings are not lost', async () => {
    await expect(revenueService.requestWithdrawal(CREATOR_ID)).rejects.toThrow(/accru/i);
  });

  it('refuses before reading the balance, so it holds with no database', async () => {
    const groupBy = vi.spyOn(prisma.creatorEarning, 'groupBy');

    await expect(revenueService.requestWithdrawal(CREATOR_ID)).rejects.toThrow();

    expect(groupBy).not.toHaveBeenCalled();
  });

  it('refuses to settle earnings it never paid', async () => {
    vi.spyOn(prisma.starTransaction, 'findUnique').mockResolvedValue({
      id: 'tx_1',
      type: 'CREATOR_PAYOUT',
      status: 'PENDING',
      userId: CREATOR_ID,
      starsAmount: 500,
      metadata: {},
      user: { telegramId: BigInt(1) },
    } as never);
    const settle = vi.spyOn(prisma.creatorEarning, 'updateMany').mockResolvedValue({ count: 0 } as never);

    await expect(revenueService.processWithdrawal('tx_1')).rejects.toMatchObject({
      code: 'PAYOUTS_UNAVAILABLE',
    });

    expect(settle).not.toHaveBeenCalled();
  });
});
