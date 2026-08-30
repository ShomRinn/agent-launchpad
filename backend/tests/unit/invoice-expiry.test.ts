import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Prisma } from '@prisma/client';
import { prisma } from '../../src/utils/db.js';
import { paymentService } from '../../src/services/payment.service.js';

const USER_ID = 'user_1';

function installSpy() {
  return vi
    .spyOn(prisma.starTransaction, 'updateMany')
    .mockResolvedValue({ count: 0 } as never);
}

let updateMany: ReturnType<typeof installSpy>;

beforeEach(() => {
  updateMany = installSpy();
});

/**
 * Regression lock for silently destroyed creator payouts.
 *
 * The sweep matched on `userId + status: PENDING` with no `type` guard, and
 * CREATOR_PAYOUT rows live in the same model. It runs on invoice creation AND
 * on GET /payments/transactions — so a creator who requested a withdrawal and
 * then opened their own transaction history 31 minutes later turned their
 * payout into FAILED. The balance became withdrawable again and the duplicate
 * guard in revenue.service stopped firing.
 */
describe('expireStalePendingTransactions', () => {
  it('only touches purchase types', async () => {
    await paymentService.expireStalePendingTransactions(USER_ID);

    expect(updateMany).toHaveBeenCalledTimes(1);
    const where = updateMany.mock.calls[0]?.[0]?.where as Prisma.StarTransactionWhereInput;

    expect(where.type).toBeDefined();
    const types = (where.type as { in: string[] }).in;
    expect(types).toContain('ENERGY_PURCHASE');
    expect(types).toContain('PLUS_SUBSCRIPTION');
    expect(types).not.toContain('CREATOR_PAYOUT');
  });

  it('still scopes to the user, PENDING status, and the age cutoff', async () => {
    await paymentService.expireStalePendingTransactions(USER_ID);

    const where = updateMany.mock.calls[0]?.[0]?.where as Prisma.StarTransactionWhereInput;

    expect(where.userId).toBe(USER_ID);
    expect(where.status).toBe('PENDING');
    expect((where.createdAt as { lt: Date }).lt).toBeInstanceOf(Date);
    expect((where.createdAt as { lt: Date }).lt.getTime()).toBeLessThan(Date.now());
  });

  it('marks matched rows FAILED', async () => {
    await paymentService.expireStalePendingTransactions(USER_ID);

    expect(updateMany.mock.calls[0]?.[0]?.data).toEqual({ status: 'FAILED' });
  });
});
