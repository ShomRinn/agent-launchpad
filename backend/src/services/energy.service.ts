import { prisma } from '../utils/db.js';
import { energyCache } from './cache/energy.cache.js';
import { redis } from '../utils/redis.js';
import { CacheKeys, CacheTTL } from './cache/keys.js';
import { userService } from './user.service.js';
import { createChildLogger } from '../utils/logger.js';
import type { UserCharacterEnergy } from '@prisma/client';

const logger = createChildLogger('energy-service');

export interface EnergyBalance {
  userId: string;
  characterId: string;
  characterEnergy: number; // Purchased energy for this character
  dailyEnergyRemaining: number; // Global daily free energy
  bonusEnergy: number; // Global bonus energy from purchases
  totalAvailable: number; // Sum of all available energy
  canSendMessage: boolean;
}

export interface EnergyPurchaseResult {
  success: boolean;
  newBalance: number;
  transactionId?: string;
  error?: string;
}

export interface EnergyUsageResult {
  success: boolean;
  source: 'character' | 'daily' | 'bonus';
  amountUsed: number;
  /**
   * Portion of `amountUsed` drawn from paid pools. Only this part generates
   * revenue — a spend can straddle the free daily allowance and paid bonus.
   */
  paidAmount: number;
  remainingCharacterEnergy: number;
  remainingDailyEnergy: number;
  remainingBonusEnergy: number;
  error?: string;
}

class EnergyService {
  /**
   * Get complete energy balance for a user-character pair
   */
  async getEnergyBalance(userId: string, characterId: string): Promise<EnergyBalance | null> {
    // Keyed on the USER, not the user+character pair.
    //
    // The payload is entirely user-global — daily allowance and bonus pool,
    // with characterEnergy hardcoded to 0. Caching it per character stored the
    // same numbers under one key per character the user had ever opened, so a
    // user with 1 energy passed the gate on every one of them and got a free
    // paid reply from each. It also meant invalidateUserEnergy, which deletes
    // the user key, cleared a key nothing ever wrote: after topping up, the
    // bot kept telling a paying customer they were out of energy until the
    // per-character entries aged out.
    const cacheKey = CacheKeys.userEnergy(userId);
    const cachedData = await redis.get(cacheKey);

    if (cachedData) {
      try {
        const cached = JSON.parse(cachedData) as EnergyBalance;
        // Only the echoed characterId varies between callers.
        return { ...cached, characterId };
      } catch {
        await redis.del(cacheKey);
      }
    }

    // Lazy migration: legacy per-character balances are folded into the global
    // bonus pool so users see the same number everywhere.
    await this.mergeCharacterEnergyIntoBonus(userId);

    // Get user for daily/bonus energy
    const user = await userService.getUserById(userId);
    if (!user) {
      return null;
    }

    // Calculate daily energy remaining
    const dailyEnergyRemaining = userService.calculateDailyEnergyRemaining(user);

    const balance: EnergyBalance = {
      userId,
      characterId,
      characterEnergy: 0,
      dailyEnergyRemaining,
      bonusEnergy: user.bonusEnergy,
      totalAvailable: dailyEnergyRemaining + user.bonusEnergy,
      canSendMessage: dailyEnergyRemaining > 0 || user.bonusEnergy > 0,
    };

    // Cache the balance
    await redis.setex(cacheKey, CacheTTL.ENERGY_BALANCE, JSON.stringify(balance));

    return balance;
  }

  /**
   * One-shot migration that folds any legacy per-character energy balances
   * into the user's global bonusEnergy pool. Cheap no-op once balances are 0.
   */
  private async mergeCharacterEnergyIntoBonus(userId: string): Promise<void> {
    const agg = await prisma.userCharacterEnergy.aggregate({
      where: { userId, balance: { gt: 0 } },
      _sum: { balance: true },
    });
    const total = agg._sum.balance ?? 0;
    if (total <= 0) return;

    await prisma.$transaction([
      prisma.user.update({
        where: { id: userId },
        data: { bonusEnergy: { increment: total } },
      }),
      prisma.userCharacterEnergy.updateMany({
        where: { userId, balance: { gt: 0 } },
        data: { balance: 0 },
      }),
    ]);

    await userService.invalidateUserCache(userId);
    await energyCache.invalidateUserEnergy(userId);

    logger.info({ userId, migrated: total }, 'Merged per-character energy into bonus');
  }

  /**
   * Get character-specific energy record
   */
  async getCharacterEnergy(
    userId: string,
    characterId: string
  ): Promise<UserCharacterEnergy | null> {
    return prisma.userCharacterEnergy.findUnique({
      where: {
        userId_characterId: {
          userId,
          characterId,
        },
      },
    });
  }

  /**
   * Use energy for a message
   * Priority: Character Energy > Daily Energy > Bonus Energy
   */
  async useEnergy(
    userId: string,
    characterId: string,
    amount: number = 1
  ): Promise<EnergyUsageResult> {
    const balance = await this.getEnergyBalance(userId, characterId);
    if (!balance) {
      return {
        success: false,
        source: 'daily',
        amountUsed: 0,
        paidAmount: 0,
        remainingCharacterEnergy: 0,
        remainingDailyEnergy: 0,
        remainingBonusEnergy: 0,
        error: 'User not found',
      };
    }

    if (!balance.canSendMessage) {
      return {
        success: false,
        source: 'daily',
        amountUsed: 0,
        paidAmount: 0,
        remainingCharacterEnergy: balance.characterEnergy,
        remainingDailyEnergy: balance.dailyEnergyRemaining,
        remainingBonusEnergy: balance.bonusEnergy,
        error: 'Insufficient energy',
      };
    }

    // 1. Try character-specific energy first (atomic conditional update)
    if (balance.characterEnergy >= amount) {
      const { count } = await prisma.userCharacterEnergy.updateMany({
        where: {
          userId,
          characterId,
          balance: { gte: amount },
        },
        data: {
          balance: { decrement: amount },
          totalUsed: { increment: amount },
        },
      });

      if (count > 0) {
        await this.invalidateCache(userId, characterId);

        return {
          success: true,
          source: 'character',
          amountUsed: amount,
          paidAmount: amount,
          remainingCharacterEnergy: balance.characterEnergy - amount,
          remainingDailyEnergy: balance.dailyEnergyRemaining,
          remainingBonusEnergy: balance.bonusEnergy,
        };
      }
      // Race lost — fall through to daily energy
    }

    // 2. Daily + bonus. userService.useDailyEnergy spends the free allowance
    //    first and takes the remainder from the paid pool, so this is a single
    //    call rather than two exclusive branches — which is what let a spend
    //    the gate had already approved fail outright.
    const result = await userService.useDailyEnergy(userId, amount);

    if (result.success) {
      await this.invalidateCache(userId, characterId);

      return {
        success: true,
        // 'daily' means the message was free. Any paid energy at all makes it
        // billable, and `paidAmount` says how much.
        source: result.paidAmount > 0 ? 'bonus' : 'daily',
        amountUsed: amount,
        paidAmount: result.paidAmount,
        remainingCharacterEnergy: balance.characterEnergy,
        remainingDailyEnergy: result.remainingDaily,
        remainingBonusEnergy: result.remainingBonus,
      };
    }

    return {
      success: false,
      source: 'daily',
      amountUsed: 0,
      paidAmount: 0,
      remainingCharacterEnergy: balance.characterEnergy,
      remainingDailyEnergy: balance.dailyEnergyRemaining,
      remainingBonusEnergy: balance.bonusEnergy,
      error: 'Insufficient energy',
    };
  }

  /**
   * Add energy to a specific character (from purchase)
   */
  async addCharacterEnergy(
    userId: string,
    characterId: string,
    amount: number,
    transactionId?: string
  ): Promise<EnergyPurchaseResult> {
    try {
      // Upsert the energy record
      const energyRecord = await prisma.userCharacterEnergy.upsert({
        where: {
          userId_characterId: { userId, characterId },
        },
        create: {
          userId,
          characterId,
          balance: amount,
          totalPurchased: amount,
        },
        update: {
          balance: { increment: amount },
          totalPurchased: { increment: amount },
        },
      });

      await this.invalidateCache(userId, characterId);

      logger.info({ userId, characterId, amount, transactionId }, 'Character energy added');

      return {
        success: true,
        newBalance: energyRecord.balance,
        transactionId,
      };
    } catch (error) {
      logger.error({ error, userId, characterId, amount }, 'Failed to add character energy');
      return {
        success: false,
        newBalance: 0,
        error: 'Failed to add energy',
      };
    }
  }

  /**
   * Add bonus energy to user (global, not character-specific)
   */
  async addBonusEnergy(userId: string, amount: number): Promise<EnergyPurchaseResult> {
    try {
      const user = await userService.addBonusEnergy(userId, amount);

      // Invalidate all character caches for this user
      await energyCache.invalidateUserEnergy(userId);

      return {
        success: true,
        newBalance: user.bonusEnergy,
      };
    } catch (error) {
      logger.error({ error, userId, amount }, 'Failed to add bonus energy');
      return {
        success: false,
        newBalance: 0,
        error: 'Failed to add energy',
      };
    }
  }

  /**
   * Get all energy balances for a user across all characters
   */
  async getAllCharacterEnergies(userId: string): Promise<
    Array<{
      characterId: string;
      characterName: string;
      balance: number;
      totalPurchased: number;
      totalUsed: number;
    }>
  > {
    const energies = await prisma.userCharacterEnergy.findMany({
      where: { userId },
      include: {
        character: {
          select: { name: true },
        },
      },
      orderBy: { balance: 'desc' },
    });

    return energies.map((e) => ({
      characterId: e.characterId,
      characterName: e.character.name,
      balance: e.balance,
      totalPurchased: e.totalPurchased,
      totalUsed: e.totalUsed,
    }));
  }

  /**
   * Get combined energy history for a user-character pair
   * (purchases + usage, merged and sorted by date).
   */
  async getEnergyHistory(
    userId: string,
    characterId: string,
    limit: number = 50
  ): Promise<
    Array<{
      id: string;
      type: 'PURCHASE' | 'USAGE';
      amount: number;
      stars?: number;
      createdAt: Date;
    }>
  > {
    // Fetch purchases and usage in parallel
    const [purchases, messages] = await Promise.all([
      prisma.starTransaction.findMany({
        where: {
          userId,
          characterId,
          type: 'ENERGY_PURCHASE',
          status: 'COMPLETED',
        },
        select: { id: true, energyAmount: true, starsAmount: true, completedAt: true },
        orderBy: { completedAt: 'desc' },
        take: limit,
      }),
      prisma.message.findMany({
        where: { userId, characterId, isFromUser: true },
        select: { id: true, createdAt: true },
        orderBy: { createdAt: 'desc' },
        take: limit,
      }),
    ]);

    const history: Array<{
      id: string;
      type: 'PURCHASE' | 'USAGE';
      amount: number;
      stars?: number;
      createdAt: Date;
    }> = [];

    for (const p of purchases) {
      history.push({
        id: p.id,
        type: 'PURCHASE',
        amount: p.energyAmount ?? 0,
        stars: p.starsAmount,
        createdAt: p.completedAt ?? new Date(),
      });
    }

    for (const m of messages) {
      history.push({
        id: m.id,
        type: 'USAGE',
        amount: 1,
        createdAt: m.createdAt,
      });
    }

    // Sort descending by date and trim
    history.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    return history.slice(0, limit);
  }

  /**
   * Check if user has enough energy for a message
   */
  async hasEnoughEnergy(
    userId: string,
    characterId: string,
    amount: number = 1
  ): Promise<boolean> {
    const balance = await this.getEnergyBalance(userId, characterId);
    return (balance?.totalAvailable ?? 0) >= amount;
  }

  /**
   * Get energy price tiers for a character
   */
  getEnergyPriceTiers(): Array<{
    energy: number;
    stars: number;
    bonusPercent: number;
  }> {
    return [
      { energy: 20, stars: 10, bonusPercent: 0 },
      { energy: 50, stars: 20, bonusPercent: 25 },
      { energy: 150, stars: 50, bonusPercent: 50 },
    ];
  }

  /**
   * Batch reset daily energy for all users whose reset time has passed.
   * Meant to be called by a scheduled job (e.g. every hour or at midnight UTC).
   */
  async resetAllDailyEnergy(): Promise<number> {
    const todayMidnight = new Date();
    todayMidnight.setUTCHours(0, 0, 0, 0);

    const { count } = await prisma.user.updateMany({
      where: {
        energyResetAt: { lt: todayMidnight },
      },
      data: {
        dailyEnergyUsed: 0,
        energyResetAt: new Date(),
      },
    });

    if (count > 0) {
      logger.info({ resetCount: count }, 'Batch daily energy reset completed');
    }

    return count;
  }

  /**
   * Invalidate energy cache
   */
  /**
   * Drop every cached balance for a user. Call after committing a credit — not
   * inside the transaction, or a rolled-back balance can be published.
   */
  async invalidateUserEnergy(userId: string): Promise<void> {
    await energyCache.invalidateUserEnergy(userId);
  }

  private async invalidateCache(userId: string, characterId: string): Promise<void> {
    // The balance cache lives under the user key, which
    // energyCache.invalidateUserEnergy deletes. The per-character key is still
    // used by the UserCharacterEnergy read-through cache, so clear that too.
    await energyCache.invalidateUserEnergy(userId);
    await energyCache.invalidateCharacterEnergy(userId, characterId);
  }
}

export const energyService = new EnergyService();
