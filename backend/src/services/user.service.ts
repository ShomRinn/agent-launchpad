import { prisma } from '../utils/db.js';
import { redis } from '../utils/redis.js';
import { CacheKeys, CacheTTL } from './cache/keys.js';
import { createChildLogger } from '../utils/logger.js';
import type { User } from '@prisma/client';

const logger = createChildLogger('user-service');

// Default energy constants
export const DEFAULT_FREE_ENERGY = 50; // Free messages for new users
// Daily free tier — does NOT accumulate (unused energy is lost at UTC midnight).
// Purchased / subscription energy lives in `bonusEnergy` and is unaffected by
// the daily reset; it's consumed only after the daily allotment runs out.
export const DAILY_FREE_ENERGY = 10;
export const PLUS_DAILY_ENERGY = 20;

export interface UserProfile {
  id: string;
  telegramId: string;
  username: string | null;
  firstName: string;
  lastName: string | null;
  avatarUrl: string | null;
  languageCode: string;
  isPlus: boolean;
  plusExpiresAt: Date | null;
  isCreator: boolean;
  creatorVerified: boolean;
  creatorBio: string | null;
  restrictedContentEnabled: boolean;
  ageDeclaredAt: Date | null;
  createdAt: Date;
  // Energy info
  dailyEnergyRemaining: number;
  bonusEnergy: number;
  energyResetAt: Date;
  // Stats
  totalCharactersCreated?: number;
  totalFavorites?: number;
}

export interface UserStats {
  totalCharactersCreated: number;
  totalFavorites: number;
  totalReviews: number;
  totalMessagesAcrossCharacters: number;
  totalStarsSpent: number;
  memberSince: Date;
  daysActive: number;
}

export interface UpdateProfileInput {
  languageCode?: string;
  creatorBio?: string;
}

class UserService {
  /**
   * Get user by ID with caching
   */
  async getUserById(userId: string): Promise<User | null> {
    // Try cache first
    const cacheKey = CacheKeys.user(userId);
    const cached = await redis.get(cacheKey);

    if (cached) {
      try {
        return JSON.parse(cached) as User;
      } catch {
        await redis.del(cacheKey);
      }
    }

    // Fetch from database
    const user = await prisma.user.findUnique({
      where: { id: userId },
    });

    if (user) {
      // Cache for 5 minutes
      await redis.setex(cacheKey, CacheTTL.MEDIUM_SHORT, JSON.stringify(user));
    }

    return user;
  }

  /**
   * Get user by Telegram ID
   */
  async getUserByTelegramId(telegramId: bigint | string): Promise<User | null> {
    const tgId = typeof telegramId === 'string' ? BigInt(telegramId) : telegramId;

    // Try cache
    const cacheKey = CacheKeys.userByTelegramId(tgId);
    const cached = await redis.get(cacheKey);

    if (cached) {
      try {
        return JSON.parse(cached) as User;
      } catch {
        await redis.del(cacheKey);
      }
    }

    const user = await prisma.user.findUnique({
      where: { telegramId: tgId },
    });

    if (user) {
      await redis.setex(cacheKey, CacheTTL.MEDIUM_SHORT, JSON.stringify(user));
    }

    return user;
  }

  /**
   * Get full user profile with computed fields
   */
  async getUserProfile(userId: string): Promise<UserProfile | null> {
    const user = await this.getUserById(userId);
    if (!user) return null;

    // Calculate daily energy remaining
    const dailyEnergyRemaining = this.calculateDailyEnergyRemaining(user);

    // Get stats in parallel
    const [totalCharactersCreated, totalFavorites] = await Promise.all([
      user.isCreator
        ? prisma.character.count({ where: { creatorId: userId } })
        : Promise.resolve(0),
      prisma.favorite.count({ where: { userId } }),
    ]);

    return {
      id: user.id,
      telegramId: user.telegramId.toString(),
      username: user.username,
      firstName: user.firstName,
      lastName: user.lastName,
      avatarUrl: user.avatarUrl,
      languageCode: user.languageCode,
      isPlus: user.isPlus,
      plusExpiresAt: user.plusExpiresAt,
      isCreator: user.isCreator,
      creatorVerified: user.creatorVerified,
      creatorBio: user.creatorBio,
      restrictedContentEnabled: user.restrictedContentEnabled,
      ageDeclaredAt: user.ageDeclaredAt,
      createdAt: user.createdAt,
      dailyEnergyRemaining,
      bonusEnergy: user.bonusEnergy,
      energyResetAt: user.energyResetAt,
      totalCharactersCreated,
      totalFavorites,
    };
  }

  /**
   * Get detailed user stats
   */
  async getUserStats(userId: string): Promise<UserStats | null> {
    const user = await this.getUserById(userId);
    if (!user) return null;

    const [
      totalCharactersCreated,
      totalFavorites,
      totalReviews,
      messageStats,
      transactionStats,
    ] = await Promise.all([
      prisma.character.count({ where: { creatorId: userId } }),
      prisma.favorite.count({ where: { userId } }),
      prisma.review.count({ where: { userId } }),
      prisma.message.aggregate({
        where: { userId },
        _count: true,
      }),
      prisma.starTransaction.aggregate({
        where: { userId, status: 'COMPLETED' },
        _sum: { starsAmount: true },
      }),
    ]);

    const memberSince = user.createdAt;
    const daysActive = Math.floor(
      (Date.now() - memberSince.getTime()) / (1000 * 60 * 60 * 24)
    );

    return {
      totalCharactersCreated,
      totalFavorites,
      totalReviews,
      totalMessagesAcrossCharacters: messageStats._count,
      totalStarsSpent: transactionStats._sum.starsAmount ?? 0,
      memberSince,
      daysActive,
    };
  }

  /**
   * Update user profile settings
   */
  async updateProfile(userId: string, updates: UpdateProfileInput): Promise<User> {
    const user = await prisma.user.update({
      where: { id: userId },
      data: updates,
    });

    // Invalidate cache
    await this.invalidateUserCache(userId);

    logger.info({ userId, updates }, 'User profile updated');

    return user;
  }

  /**
   * Record a user's answer to the age question.
   *
   * Replaces enable/disableRestrictedContent, which went through updateProfile and
   * so wrote a preference nobody had been asked for. Both answers are recorded:
   * "no" is a declaration too, and the timestamp is what stops the app asking
   * again on every launch. It is re-stamped on each answer, so it means "when
   * they last answered", and it is never cleared except on account deletion.
   */
  async recordAgeDeclaration(userId: string, isAgeRestricted: boolean): Promise<User> {
    const user = await prisma.user.update({
      where: { id: userId },
      data: { ageDeclaredAt: new Date(), restrictedContentEnabled: isAgeRestricted },
    });

    await this.invalidateUserCache(userId);

    return user;
  }

  /**
   * Apply for creator status
   */
  async applyForCreator(userId: string, bio: string): Promise<User> {
    const user = await prisma.user.update({
      where: { id: userId },
      data: {
        isCreator: true,
        creatorBio: bio,
      },
    });

    await this.invalidateUserCache(userId);

    logger.info({ userId }, 'User applied for creator status');

    return user;
  }

  /**
   * Reset daily energy (called by cron job)
   */
  async resetDailyEnergy(userId: string): Promise<void> {
    const user = await this.getUserById(userId);
    if (!user) return;

    const now = new Date();
    const resetNeeded = this.shouldResetEnergy(user);

    if (resetNeeded) {
      await prisma.user.update({
        where: { id: userId },
        data: {
          dailyEnergyUsed: 0,
          energyResetAt: now,
        },
      });

      await this.invalidateUserCache(userId);
      logger.debug({ userId }, 'Daily energy reset');
    }
  }

  /**
   * Check if energy should be reset (past midnight UTC since last reset).
   */
  shouldResetEnergy(user: User): boolean {
    const now = new Date();
    const resetAt = user.energyResetAt;
    // Reset if we've crossed a midnight UTC boundary since the last reset
    const todayMidnight = new Date(now);
    todayMidnight.setUTCHours(0, 0, 0, 0);
    return resetAt < todayMidnight;
  }

  /**
   * Calculate remaining daily energy
   */
  calculateDailyEnergyRemaining(user: User): number {
    // Check if reset needed
    if (this.shouldResetEnergy(user)) {
      // Energy should be reset - return full amount
      const dailyLimit = user.isPlus ? PLUS_DAILY_ENERGY : DAILY_FREE_ENERGY;
      return dailyLimit;
    }

    const dailyLimit = user.isPlus ? PLUS_DAILY_ENERGY : DAILY_FREE_ENERGY;
    return Math.max(0, dailyLimit - user.dailyEnergyUsed);
  }

  /**
   * Use daily energy (atomic — uses conditional DB update to prevent races).
   */
  async useDailyEnergy(userId: string, amount: number = 1): Promise<{
    success: boolean;
    remainingDaily: number;
    remainingBonus: number;
    /** Portion of the spend drawn from the paid pool. 0 for a free message. */
    paidAmount: number;
  }> {
    if (!Number.isFinite(amount) || amount <= 0) {
      return { success: false, remainingDaily: 0, remainingBonus: 0, paidAmount: 0 };
    }

    const user = await this.getUserById(userId);
    if (!user) {
      return { success: false, remainingDaily: 0, remainingBonus: 0, paidAmount: 0 };
    }

    // Reset energy if needed
    if (this.shouldResetEnergy(user)) {
      await this.resetDailyEnergy(userId);
      const refreshedUser = await prisma.user.findUnique({ where: { id: userId } });
      if (!refreshedUser) {
        return { success: false, remainingDaily: 0, remainingBonus: 0, paidAmount: 0 };
      }
      Object.assign(user, refreshedUser);
    }

    const dailyLimit = user.isPlus ? PLUS_DAILY_ENERGY : DAILY_FREE_ENERGY;
    const dailyRemaining = Math.max(0, dailyLimit - user.dailyEnergyUsed);

    // Spend the free daily allowance first, then take the remainder from the
    // paid pool. The two used to be exclusive branches — `dailyRemaining >=
    // amount` else `bonusEnergy >= amount` — while the affordability gate
    // summed them. Voice costs 30 and daily caps at 10/20, so a user holding
    // 20-29 bonus passed the gate and then failed the spend entirely, and
    // because energy is charged after delivery and the failure only logged,
    // their balance never moved again: free voice and free chat, forever.
    const fromDaily = Math.min(dailyRemaining, amount);
    const fromBonus = amount - fromDaily;

    if (fromBonus > user.bonusEnergy) {
      return {
        success: false,
        remainingDaily: dailyRemaining,
        remainingBonus: user.bonusEnergy,
        paidAmount: 0,
      };
    }

    // One conditional update across both columns, so a concurrent spend can
    // only make this a no-op — never a partial debit of one pool.
    const { count } = await prisma.user.updateMany({
      where: {
        id: userId,
        dailyEnergyUsed: { lte: dailyLimit - fromDaily },
        bonusEnergy: { gte: fromBonus },
      },
      data: {
        ...(fromDaily > 0 ? { dailyEnergyUsed: { increment: fromDaily } } : {}),
        ...(fromBonus > 0 ? { bonusEnergy: { decrement: fromBonus } } : {}),
      },
    });

    if (count === 0) {
      // Lost the race — the row moved between the read and the update.
      return {
        success: false,
        remainingDaily: dailyRemaining,
        remainingBonus: user.bonusEnergy,
        paidAmount: 0,
      };
    }

    await this.invalidateUserCache(userId);

    return {
      success: true,
      remainingDaily: dailyRemaining - fromDaily,
      remainingBonus: user.bonusEnergy - fromBonus,
      paidAmount: fromBonus,
    };
  }

  /**
   * Add bonus energy (from purchases)
   */
  async addBonusEnergy(userId: string, amount: number): Promise<User> {
    const user = await prisma.user.update({
      where: { id: userId },
      data: {
        bonusEnergy: { increment: amount },
      },
    });

    await this.invalidateUserCache(userId);

    logger.info({ userId, amount }, 'Bonus energy added');

    return user;
  }

  // ==========================================================================
  // PLUS SUBSCRIPTION
  // ==========================================================================

  /** Grace period after Plus expires before downgrading (hours) */
  private static readonly PLUS_GRACE_PERIOD_HOURS = 72;

  /**
   * Get detailed Plus subscription status for a user.
   */
  async getPlusStatus(userId: string): Promise<{
    isPlus: boolean;
    expiresAt: string | null;
    isInGracePeriod: boolean;
    gracePeriodEndsAt: string | null;
    daysRemaining: number;
    autoRenew: boolean;
    lastChargeId: string | null;
  }> {
    const user = await this.getUserById(userId);
    if (!user) {
      return {
        isPlus: false, expiresAt: null, isInGracePeriod: false,
        gracePeriodEndsAt: null, daysRemaining: 0, autoRenew: false, lastChargeId: null,
      };
    }

    const now = new Date();
    const expiresAt = user.plusExpiresAt;
    const isExpired = expiresAt ? expiresAt < now : true;
    const graceEnd = expiresAt
      ? new Date(expiresAt.getTime() + UserService.PLUS_GRACE_PERIOD_HOURS * 60 * 60 * 1000)
      : null;
    const isInGracePeriod = user.isPlus && isExpired && graceEnd ? now < graceEnd : false;

    const daysRemaining = expiresAt && !isExpired
      ? Math.ceil((expiresAt.getTime() - now.getTime()) / (1000 * 60 * 60 * 24))
      : 0;

    // Check if auto-renew is active (look for uncancelled subscription payment)
    const lastSub = await prisma.starTransaction.findFirst({
      where: { userId, type: 'PLUS_SUBSCRIPTION', status: 'COMPLETED' },
      orderBy: { completedAt: 'desc' },
      select: { telegramPaymentId: true, metadata: true },
    });

    const meta = lastSub?.metadata as Record<string, unknown> | null;
    const autoRenew = !!lastSub && !meta?.cancelledAt;

    return {
      isPlus: user.isPlus,
      expiresAt: expiresAt?.toISOString() ?? null,
      isInGracePeriod,
      gracePeriodEndsAt: graceEnd?.toISOString() ?? null,
      daysRemaining,
      autoRenew,
      lastChargeId: lastSub?.telegramPaymentId ?? null,
    };
  }

  /**
   * Expire Plus subscriptions that have passed the grace period.
   * Returns the number of users downgraded.
   */
  async expirePlusSubscriptions(): Promise<number> {
    const graceCutoff = new Date(
      Date.now() - UserService.PLUS_GRACE_PERIOD_HOURS * 60 * 60 * 1000,
    );

    const { count } = await prisma.user.updateMany({
      where: {
        isPlus: true,
        plusExpiresAt: { lt: graceCutoff },
      },
      data: {
        isPlus: false,
      },
    });

    if (count > 0) {
      logger.info({ downgraded: count }, 'Expired Plus subscriptions');
    }

    return count;
  }

  /**
   * Find users whose Plus subscription expires soon (for renewal reminders).
   * Returns users expiring within the given hours window.
   */
  async getUsersExpiringWithin(hours: number): Promise<
    Array<{ id: string; telegramId: bigint; firstName: string; plusExpiresAt: Date }>
  > {
    const now = new Date();
    const cutoff = new Date(now.getTime() + hours * 60 * 60 * 1000);

    return prisma.user.findMany({
      where: {
        isPlus: true,
        plusExpiresAt: {
          gt: now,
          lte: cutoff,
        },
      },
      select: {
        id: true,
        telegramId: true,
        firstName: true,
        plusExpiresAt: true,
      },
    }) as Promise<Array<{ id: string; telegramId: bigint; firstName: string; plusExpiresAt: Date }>>;
  }

  /**
   * Drop everything that lets a user keep acting: their live sessions and the
   * cached copy of their row.
   *
   * Split out of banUser because the admin console writes the ban itself — the
   * report-resolution path bans inside the transaction that closes the report,
   * and that atomicity is the point of it. Those callers still need these two
   * effects, and there should be one implementation of them rather than three.
   *
   * The cached row is the load-bearing half: the bot resolves users through
   * getUserByTelegramId, which is Redis-backed, so a ban written straight to
   * Prisma stays invisible to the bot for the whole TTL.
   */
  async revokeAccess(userId: string): Promise<void> {
    const { sessionService } = await import('./cache/session.service.js');
    await sessionService.invalidateAllUserSessions(userId);
    await this.invalidateUserCache(userId);
  }

  /**
   * Ban a user
   */
  async banUser(userId: string, reason: string): Promise<User> {
    const user = await prisma.user.update({
      where: { id: userId },
      data: {
        isBanned: true,
        banReason: reason,
      },
    });

    await this.revokeAccess(userId);

    logger.warn({ userId, reason }, 'User banned');

    return user;
  }

  /**
   * Unban a user
   */
  async unbanUser(userId: string): Promise<User> {
    const user = await prisma.user.update({
      where: { id: userId },
      data: {
        isBanned: false,
        banReason: null,
      },
    });

    await this.invalidateUserCache(userId);

    logger.info({ userId }, 'User unbanned');

    return user;
  }

  /**
   * Check if user is banned
   */
  async isUserBanned(userId: string): Promise<{ banned: boolean; reason: string | null }> {
    const user = await this.getUserById(userId);
    if (!user) {
      return { banned: false, reason: null };
    }

    return {
      banned: user.isBanned,
      reason: user.banReason,
    };
  }

  /**
   * Get user's favorite characters
   */
  async getUserFavorites(
    userId: string,
    page: number = 1,
    limit: number = 20,
    /** False withholds 18+ imagery; the row itself still comes back. */
    viewerCanViewRestricted: boolean = true,
  ): Promise<{
    favorites: Array<{
      id: string; name: string; tagline: string; avatarUrl: string | null;
      gradientIndex: number; creatorUsername: string | null; genres: string[];
      hasVoice: boolean; hasPhoto: boolean; avgRating: number; favoritedAt: Date;
      restrictedLocked: boolean;
    }>;
    total: number; page: number; limit: number; totalPages: number;
  }> {
    const skip = (page - 1) * limit;

    const [favorites, total] = await Promise.all([
      prisma.favorite.findMany({
        where: { userId },
        include: {
          character: {
            include: {
              creator: {
                select: { username: true },
              },
            },
          },
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
      prisma.favorite.count({ where: { userId } }),
    ]);

    return {
      favorites: favorites.map((f) => ({
        id: f.character.id,
        name: f.character.name,
        tagline: f.character.tagline,
        avatarUrl: f.character.isAgeRestricted && !viewerCanViewRestricted ? null : f.character.avatarUrl,
        restrictedLocked: f.character.isAgeRestricted && !viewerCanViewRestricted,
        gradientIndex: f.character.gradientIndex,
        creatorUsername: f.character.creator.username,
        genres: f.character.genres,
        hasVoice: f.character.hasVoice,
        hasPhoto: f.character.hasPhoto,
        avgRating: f.character.avgRating,
        favoritedAt: f.createdAt,
      })),
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  }

  /**
   * Invalidate user cache
   */
  async invalidateUserCache(userId: string): Promise<void> {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { telegramId: true },
    });

    const keys = [CacheKeys.user(userId)];

    if (user) {
      keys.push(CacheKeys.userByTelegramId(user.telegramId));
    }

    await redis.del(...keys);
  }
}

export const userService = new UserService();
