import { redis } from '../../utils/redis.js';
import { CacheKeys, CacheTTL } from './keys.js';
import { createChildLogger } from '../../utils/logger.js';

const logger = createChildLogger('energy-cache');

export interface CachedUserEnergy {
  // Global daily energy
  dailyEnergyUsed: number;
  dailyEnergyLimit: number; // 50 for free, 300 for Plus
  energyResetAt: number; // Unix timestamp
  bonusEnergy: number;

  // User status
  isPlus: boolean;
  plusExpiresAt: number | null;

  // Cached at timestamp
  cachedAt: number;
}

export interface CachedCharacterEnergy {
  balance: number;
  totalPurchased: number;
  totalUsed: number;
  cachedAt: number;
}

class EnergyCacheService {
  private readonly FREE_DAILY_LIMIT = 50;
  private readonly PLUS_DAILY_LIMIT = 300;

  /**
   * Get user's global energy balance from cache
   */
  async getUserEnergy(userId: string): Promise<CachedUserEnergy | null> {
    const key = CacheKeys.userEnergy(userId);
    const data = await redis.get(key);

    if (!data) {
      return null;
    }

    try {
      const energy = JSON.parse(data) as CachedUserEnergy;

      // Check if energy should have reset
      if (energy.energyResetAt < Date.now()) {
        // Energy reset time has passed, cache is stale
        return null;
      }

      return energy;
    } catch (error) {
      logger.error({ error, userId }, 'Failed to parse cached user energy');
      return null;
    }
  }

  /**
   * Cache user's global energy
   */
  async setUserEnergy(userId: string, energy: CachedUserEnergy): Promise<void> {
    const key = CacheKeys.userEnergy(userId);
    await redis.setex(key, CacheTTL.ENERGY_BALANCE, JSON.stringify({
      ...energy,
      cachedAt: Date.now(),
    }));
  }

  /**
   * Invalidate user energy cache
   */
  async invalidateUserEnergy(userId: string): Promise<void> {
    const key = CacheKeys.userEnergy(userId);
    await redis.del(key);
  }

  /**
   * Get user's energy for a specific character
   */
  async getCharacterEnergy(userId: string, characterId: string): Promise<CachedCharacterEnergy | null> {
    const key = CacheKeys.userEnergyForCharacter(userId, characterId);
    const data = await redis.get(key);

    if (!data) {
      return null;
    }

    try {
      return JSON.parse(data) as CachedCharacterEnergy;
    } catch (error) {
      logger.error({ error, userId, characterId }, 'Failed to parse cached character energy');
      return null;
    }
  }

  /**
   * Cache user's energy for a specific character
   */
  async setCharacterEnergy(
    userId: string,
    characterId: string,
    energy: Omit<CachedCharacterEnergy, 'cachedAt'>
  ): Promise<void> {
    const key = CacheKeys.userEnergyForCharacter(userId, characterId);
    await redis.setex(key, CacheTTL.ENERGY_BALANCE, JSON.stringify({
      ...energy,
      cachedAt: Date.now(),
    }));
  }

  /**
   * Invalidate character energy cache
   */
  async invalidateCharacterEnergy(userId: string, characterId: string): Promise<void> {
    const key = CacheKeys.userEnergyForCharacter(userId, characterId);
    await redis.del(key);
  }

  /**
   * Atomically decrement energy and return new value
   * Returns null if not enough energy
   */
  async decrementEnergy(
    userId: string,
    amount: number = 1
  ): Promise<{ success: boolean; remaining: number } | null> {
    const energy = await this.getUserEnergy(userId);
    if (!energy) {
      return null; // Cache miss, need to check database
    }

    const available = this.calculateAvailableEnergy(energy);

    if (available < amount) {
      return { success: false, remaining: available };
    }

    // Decrement - prefer bonus energy first, then daily
    let remaining = amount;
    let newBonusEnergy = energy.bonusEnergy;
    let newDailyUsed = energy.dailyEnergyUsed;

    if (energy.bonusEnergy >= remaining) {
      newBonusEnergy -= remaining;
      remaining = 0;
    } else {
      remaining -= energy.bonusEnergy;
      newBonusEnergy = 0;
      newDailyUsed += remaining;
    }

    // Update cache
    const updatedEnergy: CachedUserEnergy = {
      ...energy,
      bonusEnergy: newBonusEnergy,
      dailyEnergyUsed: newDailyUsed,
      cachedAt: Date.now(),
    };

    await this.setUserEnergy(userId, updatedEnergy);

    return {
      success: true,
      remaining: this.calculateAvailableEnergy(updatedEnergy),
    };
  }

  /**
   * Add bonus energy to user
   */
  async addBonusEnergy(userId: string, amount: number): Promise<number | null> {
    const energy = await this.getUserEnergy(userId);
    if (!energy) {
      return null; // Cache miss
    }

    const newBonusEnergy = energy.bonusEnergy + amount;

    const updatedEnergy: CachedUserEnergy = {
      ...energy,
      bonusEnergy: newBonusEnergy,
      cachedAt: Date.now(),
    };

    await this.setUserEnergy(userId, updatedEnergy);

    return this.calculateAvailableEnergy(updatedEnergy);
  }

  /**
   * Reset daily energy (called at midnight or first request after reset time)
   */
  async resetDailyEnergy(userId: string, isPlus: boolean): Promise<CachedUserEnergy> {
    const energy = await this.getUserEnergy(userId);

    // Calculate next reset time (midnight UTC)
    const now = new Date();
    const tomorrow = new Date(now);
    tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
    tomorrow.setUTCHours(0, 0, 0, 0);

    const updatedEnergy: CachedUserEnergy = {
      dailyEnergyUsed: 0,
      dailyEnergyLimit: isPlus ? this.PLUS_DAILY_LIMIT : this.FREE_DAILY_LIMIT,
      energyResetAt: tomorrow.getTime(),
      bonusEnergy: energy?.bonusEnergy ?? 0,
      isPlus,
      plusExpiresAt: energy?.plusExpiresAt ?? null,
      cachedAt: Date.now(),
    };

    await this.setUserEnergy(userId, updatedEnergy);

    return updatedEnergy;
  }

  /**
   * Calculate available energy from cached data
   */
  calculateAvailableEnergy(energy: CachedUserEnergy): number {
    const dailyRemaining = energy.dailyEnergyLimit - energy.dailyEnergyUsed;
    return Math.max(0, dailyRemaining) + energy.bonusEnergy;
  }

  /**
   * Check if user has enough energy (from cache)
   */
  async hasEnoughEnergy(userId: string, required: number = 1): Promise<boolean | null> {
    const energy = await this.getUserEnergy(userId);
    if (!energy) {
      return null; // Cache miss
    }

    return this.calculateAvailableEnergy(energy) >= required;
  }

  /**
   * Get energy summary for display
   */
  async getEnergySummary(userId: string): Promise<{
    available: number;
    dailyUsed: number;
    dailyLimit: number;
    bonus: number;
    resetsAt: Date;
    isPlus: boolean;
  } | null> {
    const energy = await this.getUserEnergy(userId);
    if (!energy) {
      return null;
    }

    return {
      available: this.calculateAvailableEnergy(energy),
      dailyUsed: energy.dailyEnergyUsed,
      dailyLimit: energy.dailyEnergyLimit,
      bonus: energy.bonusEnergy,
      resetsAt: new Date(energy.energyResetAt),
      isPlus: energy.isPlus,
    };
  }
}

export const energyCache = new EnergyCacheService();
