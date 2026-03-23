import { prisma } from '../utils/db.js';
import { energyCache } from './cache/energy.cache.js';
import { redis } from '../utils/redis.js';
import { CacheKeys, CacheTTL } from './cache/keys.js';
import { userService, DAILY_FREE_ENERGY, PLUS_DAILY_ENERGY } from './user.service.js';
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
    // Try character-specific cache first
    const cacheKey = CacheKeys.userEnergyForCharacter(userId, characterId);
    const cachedData = await redis.get(cacheKey);

    if (cachedData) {
      try {
        return JSON.parse(cachedData) as EnergyBalance;
      } catch {
        await redis.del(cacheKey);
      }
    }

    // Get user for daily/bonus energy
    const user = await userService.getUserById(userId);
    if (!user) {
      return null;
    }

    // Get character-specific energy
    const characterEnergy = await this.getCharacterEnergy(userId, characterId);

    // Calculate daily energy remaining
    const dailyEnergyRemaining = userService.calculateDailyEnergyRemaining(user);

    const balance: EnergyBalance = {
      userId,
      characterId,
      characterEnergy: characterEnergy?.balance ?? 0,
      dailyEnergyRemaining,
      bonusEnergy: user.bonusEnergy,
      totalAvailable:
        (characterEnergy?.balance ?? 0) + dailyEnergyRemaining + user.bonusEnergy,
      canSendMessage:
        (characterEnergy?.balance ?? 0) > 0 ||
        dailyEnergyRemaining > 0 ||
        user.bonusEnergy > 0,
    };

    // Cache the balance
    await redis.setex(cacheKey, CacheTTL.ENERGY_BALANCE, JSON.stringify(balance));

    return balance;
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
        remainingCharacterEnergy: balance.characterEnergy,
        remainingDailyEnergy: balance.dailyEnergyRemaining,
        remainingBonusEnergy: balance.bonusEnergy,
        error: 'Insufficient energy',
      };
    }

    // 1. Try character-specific energy first
    if (balance.characterEnergy >= amount) {
      await prisma.userCharacterEnergy.update({
        where: {
          userId_characterId: { userId, characterId },
        },
        data: {
          balance: { decrement: amount },
          totalUsed: { increment: amount },
        },
      });

      await this.invalidateCache(userId, characterId);

      return {
        success: true,
        source: 'character',
        amountUsed: amount,
        remainingCharacterEnergy: balance.characterEnergy - amount,
        remainingDailyEnergy: balance.dailyEnergyRemaining,
        remainingBonusEnergy: balance.bonusEnergy,
      };
    }

    // 2. Try daily energy
    if (balance.dailyEnergyRemaining >= amount) {
      const result = await userService.useDailyEnergy(userId, amount);

      if (result.success) {
        await this.invalidateCache(userId, characterId);

        return {
          success: true,
          source: 'daily',
          amountUsed: amount,
          remainingCharacterEnergy: balance.characterEnergy,
          remainingDailyEnergy: result.remainingDaily,
          remainingBonusEnergy: result.remainingBonus,
        };
      }
    }

    // 3. Try bonus energy (already handled in useDailyEnergy as fallback)
    if (balance.bonusEnergy >= amount) {
      const result = await userService.useDailyEnergy(userId, amount);

      if (result.success) {
        await this.invalidateCache(userId, characterId);

        return {
          success: true,
          source: 'bonus',
          amountUsed: amount,
          remainingCharacterEnergy: balance.characterEnergy,
          remainingDailyEnergy: result.remainingDaily,
          remainingBonusEnergy: result.remainingBonus,
        };
      }
    }

    return {
      success: false,
      source: 'daily',
      amountUsed: 0,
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
   * Get energy usage history for a user-character pair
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
      createdAt: Date;
    }>
  > {
    // Get messages as usage records (each message costs 1 energy)
    const messages = await prisma.message.findMany({
      where: { userId, characterId, isFromUser: true },
      select: {
        id: true,
        createdAt: true,
      },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });

    return messages.map((m) => ({
      id: m.id,
      type: 'USAGE' as const,
      amount: 1, // Each user message costs 1 energy
      createdAt: m.createdAt,
    }));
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
      { energy: 10, stars: 10, bonusPercent: 0 },
      { energy: 50, stars: 45, bonusPercent: 10 },
      { energy: 100, stars: 80, bonusPercent: 20 },
      { energy: 500, stars: 350, bonusPercent: 30 },
    ];
  }

  /**
   * Invalidate energy cache
   */
  private async invalidateCache(userId: string, characterId: string): Promise<void> {
    await energyCache.invalidateUserEnergy(userId);
    await energyCache.invalidateCharacterEnergy(userId, characterId);
    // Also invalidate the combined balance cache
    const cacheKey = CacheKeys.userEnergyForCharacter(userId, characterId);
    await redis.del(cacheKey);
  }
}

export const energyService = new EnergyService();
