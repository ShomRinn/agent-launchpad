import { beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '../../src/utils/db.js';
import {
  DAILY_FREE_ENERGY,
  PLUS_DAILY_ENERGY,
  userService,
} from '../../src/services/user.service.js';

const USER_ID = 'user_1';

interface FakeUser {
  id: string;
  isPlus: boolean;
  dailyEnergyUsed: number;
  bonusEnergy: number;
  dailyEnergyResetAt: Date;
}

let user: FakeUser;

/**
 * Stateful stand-in for the two atomic paths in useDailyEnergy: a conditional
 * `updateMany` that applies only when its `where` still matches.
 */
function installPrismaFake(): void {
  vi.spyOn(userService, 'getUserById').mockImplementation(async () => user as never);
  vi.spyOn(prisma.user, 'findUnique').mockImplementation((() => Promise.resolve(user)) as never);
  vi.spyOn(userService, 'invalidateUserCache').mockResolvedValue(undefined as never);

  vi.spyOn(prisma.user, 'updateMany').mockImplementation((async (args: {
    where: Record<string, unknown>;
    data: Record<string, unknown>;
  }) => {
    const where = args.where;

    const usedGuard = where.dailyEnergyUsed as { lte?: number } | undefined;
    if (usedGuard?.lte !== undefined && user.dailyEnergyUsed > usedGuard.lte) {
      return { count: 0 };
    }

    const bonusGuard = where.bonusEnergy as { gte?: number } | undefined;
    if (bonusGuard?.gte !== undefined && user.bonusEnergy < bonusGuard.gte) {
      return { count: 0 };
    }

    const data = args.data as {
      dailyEnergyUsed?: { increment: number };
      bonusEnergy?: { decrement: number };
    };
    if (data.dailyEnergyUsed?.increment) user.dailyEnergyUsed += data.dailyEnergyUsed.increment;
    if (data.bonusEnergy?.decrement) user.bonusEnergy -= data.bonusEnergy.decrement;

    return { count: 1 };
  }) as never);
}

function setUser(overrides: Partial<FakeUser> = {}): void {
  user = {
    id: USER_ID,
    isPlus: false,
    dailyEnergyUsed: 0,
    bonusEnergy: 0,
    // Already reset today, so useDailyEnergy doesn't take the reset branch.
    dailyEnergyResetAt: new Date(),
    ...overrides,
  };
}

beforeEach(() => {
  setUser();
  installPrismaFake();
});

const dailyLimit = (isPlus: boolean): number => (isPlus ? PLUS_DAILY_ENERGY : DAILY_FREE_ENERGY);
const totalAvailable = (): number => dailyLimit(user.isPlus) - user.dailyEnergyUsed + user.bonusEnergy;

/**
 * Regression lock for free voice, forever.
 *
 * Affordability was checked against `dailyRemaining + bonusEnergy`, but the
 * deduction drew from ONE pool: `if (dailyRemaining >= amount) … else if
 * (bonusEnergy >= amount)`. Voice costs 30 and daily caps at 10/20, so a user
 * whose bonus sat in the 20-29 band passed the gate and the deduction failed
 * outright — not even the 1 chat unit landed.
 *
 * Energy is charged AFTER the reply is sent and the failure was only logged,
 * so the balance became a fixed point: unlimited free TTS and unlimited free
 * chat, permanently, never blocked and never prompted to top up.
 */
describe('useDailyEnergy — the affordability invariant', () => {
  it('spends 30 when the gate said 30 was available across both pools', async () => {
    setUser({ dailyEnergyUsed: 0, bonusEnergy: 25 }); // 10 daily + 25 bonus = 35

    const result = await userService.useDailyEnergy(USER_ID, 30);

    expect(result.success).toBe(true);
    expect(user.dailyEnergyUsed + (25 - user.bonusEnergy)).toBe(30);
  });

  it('leaves the balance strictly lower after a successful spend', async () => {
    setUser({ bonusEnergy: 25 });
    const before = totalAvailable();

    await userService.useDailyEnergy(USER_ID, 30);

    expect(totalAvailable()).toBe(before - 30);
  });

  it.each([
    // [isPlus, dailyUsed, bonus, cost] — every case where the gate lets it through
    [false, 0, 25, 30], // the voice fixed point
    [false, 0, 20, 30], // exactly at the boundary
    [false, 5, 25, 30],
    [false, 0, 5, 15], // photo, mixed
    [false, 0, 14, 15],
    [true, 0, 15, 30], // Plus: 20 daily
    [false, 0, 0, 10], // daily only
    [false, 10, 30, 30], // bonus only, daily exhausted
    [false, 0, 100, 1], // trivial
  ])(
    'isPlus=%s dailyUsed=%i bonus=%i cost=%i — succeeds because the gate said it could',
    async (isPlus, dailyEnergyUsed, bonusEnergy, cost) => {
      setUser({ isPlus, dailyEnergyUsed, bonusEnergy });
      expect(totalAvailable()).toBeGreaterThanOrEqual(cost);

      const result = await userService.useDailyEnergy(USER_ID, cost);

      expect(result.success).toBe(true);
      expect(totalAvailable()).toBe(dailyLimit(isPlus) - dailyEnergyUsed + bonusEnergy - cost);
    }
  );

  it('still refuses when the two pools together are short', async () => {
    setUser({ dailyEnergyUsed: 5, bonusEnergy: 10 }); // 5 + 10 = 15
    const before = totalAvailable();

    const result = await userService.useDailyEnergy(USER_ID, 30);

    expect(result.success).toBe(false);
    expect(totalAvailable()).toBe(before);
  });

  it('never overdraws either pool', async () => {
    setUser({ dailyEnergyUsed: 0, bonusEnergy: 25 });

    await userService.useDailyEnergy(USER_ID, 30);

    expect(user.bonusEnergy).toBeGreaterThanOrEqual(0);
    expect(user.dailyEnergyUsed).toBeLessThanOrEqual(DAILY_FREE_ENERGY);
  });

  it('spends free daily energy before paid bonus', async () => {
    setUser({ dailyEnergyUsed: 0, bonusEnergy: 100 });

    await userService.useDailyEnergy(USER_ID, 4);

    expect(user.dailyEnergyUsed).toBe(4);
    expect(user.bonusEnergy).toBe(100);
  });

  it('reports how much of the spend came from the paid pool', async () => {
    setUser({ dailyEnergyUsed: 0, bonusEnergy: 25 });

    const result = await userService.useDailyEnergy(USER_ID, 30);

    // 10 free daily + 20 paid bonus. Only the paid part earns the creator.
    expect(result.paidAmount).toBe(20);
  });

  it('reports zero paid for a fully free message', async () => {
    setUser({ dailyEnergyUsed: 0, bonusEnergy: 100 });

    const result = await userService.useDailyEnergy(USER_ID, 1);

    expect(result.paidAmount).toBe(0);
  });

  it('refuses a non-positive amount rather than crediting the user', async () => {
    setUser({ bonusEnergy: 10 });

    await expect(userService.useDailyEnergy(USER_ID, 0)).resolves.toMatchObject({ success: false });
    await expect(userService.useDailyEnergy(USER_ID, -5)).resolves.toMatchObject({ success: false });
    expect(user.bonusEnergy).toBe(10);
  });

  it('fails without spending when the row moves under it', async () => {
    setUser({ dailyEnergyUsed: 0, bonusEnergy: 25 });
    vi.spyOn(prisma.user, 'updateMany').mockResolvedValue({ count: 0 } as never);

    const result = await userService.useDailyEnergy(USER_ID, 30);

    expect(result.success).toBe(false);
    expect(user.dailyEnergyUsed).toBe(0);
    expect(user.bonusEnergy).toBe(25);
  });
});
