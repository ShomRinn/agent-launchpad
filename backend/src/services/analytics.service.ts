import { prisma } from '../utils/db.js';
import { redis } from '../utils/redis.js';
import { env } from '../config/index.js';
import { createChildLogger } from '../utils/logger.js';
import { CacheTTL } from './cache/keys.js';

const logger = createChildLogger('analytics-service');

// ============================================================================
// TYPES
// ============================================================================

export interface RealtimeStats {
  viewsToday: number;
  uniqueViewersToday: number;
  messagesToday: number;
  activeUsersToday: number;
}

export interface CharacterAnalytics {
  characterId: string;
  characterName: string;
  days: DailyDataPoint[];
  totals: {
    messages: number;
    uniqueUsers: number;
    newUsers: number;
    revenue: number;
    aiCosts: number;
    infraCosts: number;
    reviews: number;
    favorites: number;
  };
}

export interface DailyDataPoint {
  date: string;
  messageCount: number;
  uniqueUsers: number;
  newUsers: number;
  revenue: number;
  aiCosts: number;
  infraCosts: number;
  avgSessionMins: number;
}

export interface PlatformStats {
  totalUsers: number;
  totalCharacters: number;
  totalMessages: number;
  totalRevenue: number;
  activeCharacters: number;
  activeUsersToday: number;
}

// ============================================================================
// REDIS KEY HELPERS
// ============================================================================

function dateStr(d: Date): string {
  return d.toISOString().slice(0, 10); // YYYY-MM-DD
}

function hourStr(d: Date): string {
  return `${dateStr(d)}:${String(d.getUTCHours()).padStart(2, '0')}`; // YYYY-MM-DD:HH
}

function monthStr(d: Date): string {
  return d.toISOString().slice(0, 7); // YYYY-MM
}

const AnalyticsKeys = {
  views: (characterId: string, date: string): string => `analytics:views:${characterId}:${date}`,
  viewsHLL: (characterId: string, date: string): string => `analytics:viewers:${characterId}:${date}`,
  messagesCounter: (characterId: string, date: string): string => `analytics:msgs:${characterId}:${date}`,
  activeUsersHLL: (characterId: string, date: string): string => `analytics:active:${characterId}:${date}`,
  platformActiveHLL: (date: string): string => `analytics:platform:active:${date}`,
  featureUsage: (feature: string, date: string): string => `analytics:feature:${feature}:${date}`,
  errorCount: (characterId: string, date: string): string => `analytics:errors:${characterId}:${date}`,
  paymentCount: (characterId: string, date: string): string => `analytics:payments:${characterId}:${date}`,
  paymentStars: (characterId: string, date: string): string => `analytics:paymentstars:${characterId}:${date}`,
  botStarts: (characterId: string, date: string): string => `analytics:starts:${characterId}:${date}`,
  sessionStart: (characterId: string, userId: string): string => `analytics:session:${characterId}:${userId}`,
  sessionDurations: (characterId: string, date: string): string => `analytics:sessiondur:${characterId}:${date}`,
  // Hourly counters
  hourlyMessages: (characterId: string, hour: string): string => `analytics:hmsg:${characterId}:${hour}`,
  hourlyActiveHLL: (characterId: string, hour: string): string => `analytics:hactive:${characterId}:${hour}`,
  // Cached aggregation results
  cachedPlatformStats: (): string => 'analytics:cache:platform',
  cachedTopCharacters: (metric: string, days: number): string => `analytics:cache:top:${metric}:${days}`,
  cachedCreatorPerf: (creatorId: string, days: number): string => `analytics:cache:creator:${creatorId}:${days}`,
};

// ============================================================================
// SERVICE
// ============================================================================

class AnalyticsService {
  // ==========================================================================
  // REAL-TIME EVENT TRACKING (Redis counters)
  // ==========================================================================

  /**
   * Track a character page view.
   */
  async trackCharacterView(characterId: string, userId?: string): Promise<void> {
    const today = dateStr(new Date());
    const viewKey = AnalyticsKeys.views(characterId, today);
    const hllKey = AnalyticsKeys.viewsHLL(characterId, today);

    const pipeline = redis.pipeline();
    pipeline.incr(viewKey);
    pipeline.expire(viewKey, CacheTTL.VERY_LONG * 2); // 48h

    if (userId) {
      pipeline.pfadd(hllKey, userId);
      pipeline.expire(hllKey, CacheTTL.VERY_LONG * 2);

      // Platform-level active user
      const platformKey = AnalyticsKeys.platformActiveHLL(today);
      pipeline.pfadd(platformKey, userId);
      pipeline.expire(platformKey, CacheTTL.VERY_LONG * 2);
    }

    await pipeline.exec();
  }

  /**
   * Track a message event (called from message handler).
   */
  async trackMessageEvent(characterId: string, userId: string): Promise<void> {
    const now = new Date();
    const today = dateStr(now);
    const hour = hourStr(now);
    const msgKey = AnalyticsKeys.messagesCounter(characterId, today);
    const activeKey = AnalyticsKeys.activeUsersHLL(characterId, today);
    const platformKey = AnalyticsKeys.platformActiveHLL(today);
    const hourMsgKey = AnalyticsKeys.hourlyMessages(characterId, hour);
    const hourActiveKey = AnalyticsKeys.hourlyActiveHLL(characterId, hour);

    const pipeline = redis.pipeline();
    // Daily counters
    pipeline.incr(msgKey);
    pipeline.expire(msgKey, CacheTTL.VERY_LONG * 2);
    pipeline.pfadd(activeKey, userId);
    pipeline.expire(activeKey, CacheTTL.VERY_LONG * 2);
    pipeline.pfadd(platformKey, userId);
    pipeline.expire(platformKey, CacheTTL.VERY_LONG * 2);
    // Hourly counters
    pipeline.incr(hourMsgKey);
    pipeline.expire(hourMsgKey, CacheTTL.VERY_LONG * 2);
    pipeline.pfadd(hourActiveKey, userId);
    pipeline.expire(hourActiveKey, CacheTTL.VERY_LONG * 2);
    await pipeline.exec();

    // Touch session for duration tracking
    this.touchSession(characterId, userId).catch(() => {});
  }

  /**
   * Track feature usage (voice, photo, etc).
   */
  async trackFeatureUsage(feature: string): Promise<void> {
    const today = dateStr(new Date());
    const key = AnalyticsKeys.featureUsage(feature, today);
    await redis.incr(key);
    await redis.expire(key, CacheTTL.VERY_LONG * 2);
  }

  /**
   * Track a bot error event.
   */
  async trackError(characterId: string): Promise<void> {
    const today = dateStr(new Date());
    const key = AnalyticsKeys.errorCount(characterId, today);
    await redis.incr(key);
    await redis.expire(key, CacheTTL.VERY_LONG * 2);
  }

  /**
   * Track a successful payment event (energy purchase, subscription, tip).
   */
  async trackPaymentEvent(
    characterId: string,
    userId: string,
    type: 'energy' | 'subscription' | 'tip',
    starsAmount: number,
  ): Promise<void> {
    const today = dateStr(new Date());
    const countKey = AnalyticsKeys.paymentCount(characterId, today);
    const starsKey = AnalyticsKeys.paymentStars(characterId, today);
    const platformKey = AnalyticsKeys.platformActiveHLL(today);

    const pipeline = redis.pipeline();
    pipeline.incr(countKey);
    pipeline.expire(countKey, CacheTTL.VERY_LONG * 2);
    pipeline.incrby(starsKey, starsAmount);
    pipeline.expire(starsKey, CacheTTL.VERY_LONG * 2);
    pipeline.pfadd(platformKey, userId);
    pipeline.expire(platformKey, CacheTTL.VERY_LONG * 2);
    await pipeline.exec();

    // Track payment type as feature usage
    await this.trackFeatureUsage(`payment_${type}`);
  }

  /**
   * Track a /start bot interaction event.
   */
  async trackBotStart(characterId: string, userId: string): Promise<void> {
    const today = dateStr(new Date());
    const startKey = AnalyticsKeys.botStarts(characterId, today);
    const activeKey = AnalyticsKeys.activeUsersHLL(characterId, today);
    const platformKey = AnalyticsKeys.platformActiveHLL(today);

    const pipeline = redis.pipeline();
    pipeline.incr(startKey);
    pipeline.expire(startKey, CacheTTL.VERY_LONG * 2);
    pipeline.pfadd(activeKey, userId);
    pipeline.expire(activeKey, CacheTTL.VERY_LONG * 2);
    pipeline.pfadd(platformKey, userId);
    pipeline.expire(platformKey, CacheTTL.VERY_LONG * 2);
    await pipeline.exec();

    // Begin a session for this user-character pair
    await this.trackSessionStart(characterId, userId);
  }

  /**
   * Record session start timestamp for a user-character pair.
   * Sessions auto-expire after 30 minutes of inactivity.
   */
  async trackSessionStart(characterId: string, userId: string): Promise<void> {
    const key = AnalyticsKeys.sessionStart(characterId, userId);
    const existing = await redis.get(key);
    if (!existing) {
      // New session — record start time
      await redis.set(key, Date.now().toString(), 'EX', 1800); // 30min TTL
    } else {
      // Session still active — extend TTL
      await redis.expire(key, 1800);
    }
  }

  /**
   * End a session and record its duration.
   * Called when a user's session naturally ends (or on message to compute rolling duration).
   */
  async trackSessionEnd(characterId: string, userId: string): Promise<void> {
    const key = AnalyticsKeys.sessionStart(characterId, userId);
    const startTs = await redis.get(key);
    if (!startTs) return;

    const durationMs = Date.now() - Number(startTs);
    const durationMins = Math.round(durationMs / 60000);

    if (durationMins > 0 && durationMins < 480) {
      // Cap at 8 hours to filter out stale sessions
      const today = dateStr(new Date());
      const durKey = AnalyticsKeys.sessionDurations(characterId, today);
      // Store as list of durations for averaging later
      await redis.rpush(durKey, durationMins.toString());
      await redis.expire(durKey, CacheTTL.VERY_LONG * 2);
    }

    await redis.del(key);
  }

  /**
   * Touch a session — extend TTL on message activity, and if session was
   * started more than 30 min ago, close it and start a new one.
   */
  async touchSession(characterId: string, userId: string): Promise<void> {
    const key = AnalyticsKeys.sessionStart(characterId, userId);
    const startTs = await redis.get(key);
    if (!startTs) {
      // No active session — start one
      await redis.set(key, Date.now().toString(), 'EX', 1800);
      return;
    }

    const elapsed = Date.now() - Number(startTs);
    if (elapsed > 30 * 60 * 1000) {
      // Session exceeded 30 min since last start — close and start new
      await this.trackSessionEnd(characterId, userId);
      await redis.set(key, Date.now().toString(), 'EX', 1800);
    } else {
      // Extend TTL
      await redis.expire(key, 1800);
    }
  }

  // ==========================================================================
  // REAL-TIME QUERIES
  // ==========================================================================

  /**
   * Get real-time stats for a character (today's Redis counters).
   */
  async getRealtimeStats(characterId: string): Promise<RealtimeStats> {
    const today = dateStr(new Date());

    const [views, viewers, messages, active] = await Promise.all([
      redis.get(AnalyticsKeys.views(characterId, today)),
      redis.pfcount(AnalyticsKeys.viewsHLL(characterId, today)),
      redis.get(AnalyticsKeys.messagesCounter(characterId, today)),
      redis.pfcount(AnalyticsKeys.activeUsersHLL(characterId, today)),
    ]);

    return {
      viewsToday: Number(views ?? 0),
      uniqueViewersToday: viewers,
      messagesToday: Number(messages ?? 0),
      activeUsersToday: active,
    };
  }

  /**
   * Get platform-wide active users today.
   */
  async getPlatformActiveUsers(): Promise<number> {
    const today = dateStr(new Date());
    return redis.pfcount(AnalyticsKeys.platformActiveHLL(today));
  }

  // ==========================================================================
  // DAILY AGGREGATION (runs as scheduled job)
  // ==========================================================================

  /**
   * Aggregate all character analytics for a given date.
   * Pulls from Message, StarTransaction, Review, Favorite tables.
   */
  async aggregateDailyAnalytics(date?: Date): Promise<number> {
    const targetDate = date ?? new Date();
    // Start of target day (UTC)
    const dayStart = new Date(targetDate);
    dayStart.setUTCHours(0, 0, 0, 0);
    const dayEnd = new Date(dayStart);
    dayEnd.setUTCDate(dayEnd.getUTCDate() + 1);

    // Find all characters that had activity on this day
    const charsWithMessages = await prisma.message.findMany({
      where: { createdAt: { gte: dayStart, lt: dayEnd } },
      select: { characterId: true },
      distinct: ['characterId'],
    });

    const charsWithRevenue = await prisma.starTransaction.findMany({
      where: {
        type: 'ENERGY_PURCHASE',
        status: 'COMPLETED',
        characterId: { not: null },
        completedAt: { gte: dayStart, lt: dayEnd },
      },
      select: { characterId: true },
      distinct: ['characterId'],
    });

    const charsWithReviews = await prisma.review.findMany({
      where: { createdAt: { gte: dayStart, lt: dayEnd } },
      select: { characterId: true },
      distinct: ['characterId'],
    });

    // Merge unique character IDs
    const characterIds = new Set<string>();
    for (const m of charsWithMessages) characterIds.add(m.characterId);
    for (const r of charsWithRevenue) if (r.characterId) characterIds.add(r.characterId);
    for (const r of charsWithReviews) characterIds.add(r.characterId);

    let processed = 0;
    for (const characterId of characterIds) {
      try {
        await this.aggregateCharacterDaily(characterId, dayStart, dayEnd);
        processed++;
      } catch (error) {
        logger.error({ error, characterId }, 'Failed to aggregate daily analytics');
      }
    }

    if (processed > 0) {
      logger.info({ processed, date: dayStart.toISOString().slice(0, 10) }, 'Daily analytics aggregation done');
    }

    return processed;
  }

  /**
   * Aggregate a single character's daily analytics.
   */
  private async aggregateCharacterDaily(
    characterId: string,
    dayStart: Date,
    dayEnd: Date,
  ): Promise<void> {
    // Messages
    const msgAgg = await prisma.message.aggregate({
      where: { characterId, createdAt: { gte: dayStart, lt: dayEnd } },
      _count: true,
      _avg: { responseTimeMs: true },
    });

    const uniqueUsersResult = await prisma.message.findMany({
      where: { characterId, isFromUser: true, createdAt: { gte: dayStart, lt: dayEnd } },
      select: { userId: true },
      distinct: ['userId'],
    });
    const uniqueUsers = uniqueUsersResult.length;

    // New users: users whose first message for this character is on this day
    const newUsersCount = await this.countNewUsers(characterId, dayStart, dayEnd);

    // Revenue from energy purchases for this character
    const revenueAgg = await prisma.starTransaction.aggregate({
      where: {
        characterId,
        type: 'ENERGY_PURCHASE',
        status: 'COMPLETED',
        completedAt: { gte: dayStart, lt: dayEnd },
      },
      _sum: { starsAmount: true, energyAmount: true },
    });

    // Tips
    const tipsAgg = await prisma.starTransaction.aggregate({
      where: {
        characterId,
        type: 'TIP',
        status: 'COMPLETED',
        completedAt: { gte: dayStart, lt: dayEnd },
      },
      _sum: { starsAmount: true },
    });

    // AI costs from messages
    const costAgg = await prisma.message.aggregate({
      where: {
        characterId,
        isFromUser: false,
        createdAt: { gte: dayStart, lt: dayEnd },
      },
      _sum: { aiCost: true, ttsCost: true, imageCost: true },
    });

    const botMessageCount = await prisma.message.count({
      where: {
        characterId,
        isFromUser: false,
        createdAt: { gte: dayStart, lt: dayEnd },
      },
    });

    const aiCostsUsd =
      Number(costAgg._sum.aiCost ?? 0) +
      Number(costAgg._sum.ttsCost ?? 0) +
      Number(costAgg._sum.imageCost ?? 0);
    const infraCostsUsd = botMessageCount * env.INFRASTRUCTURE_COST_PER_MESSAGE;

    // Convert costs to Stars
    const rate = env.STARS_USD_RATE;
    const aiCostsStars = rate > 0 ? Math.ceil(aiCostsUsd / rate) : 0;
    const infraCostsStars = rate > 0 ? Math.ceil(infraCostsUsd / rate) : 0;

    // Reviews
    const newReviews = await prisma.review.count({
      where: { characterId, createdAt: { gte: dayStart, lt: dayEnd } },
    });
    const ratingAgg = await prisma.review.aggregate({
      where: { characterId, createdAt: { gte: dayStart, lt: dayEnd } },
      _avg: { rating: true },
    });

    // Favorites net change
    const favAdded = await prisma.favorite.count({
      where: { characterId, createdAt: { gte: dayStart, lt: dayEnd } },
    });

    // Session duration average from Redis
    const dateKey = dateStr(dayStart);
    const durKey = AnalyticsKeys.sessionDurations(characterId, dateKey);
    const sessionDurations = await redis.lrange(durKey, 0, -1);
    let avgSessionMins = 0;
    if (sessionDurations.length > 0) {
      const total = sessionDurations.reduce((sum, d) => sum + Number(d), 0);
      avgSessionMins = Math.round(total / sessionDurations.length);
    }

    // Upsert daily record
    await prisma.characterAnalyticsDaily.upsert({
      where: { characterId_date: { characterId, date: dayStart } },
      create: {
        characterId,
        date: dayStart,
        messageCount: msgAgg._count,
        uniqueUsers,
        newUsers: newUsersCount,
        avgSessionMins,
        revenue: revenueAgg._sum.starsAmount ?? 0,
        energySold: revenueAgg._sum.energyAmount ?? 0,
        tips: tipsAgg._sum.starsAmount ?? 0,
        aiCosts: aiCostsStars,
        infraCosts: infraCostsStars,
        newReviews,
        avgRatingToday: ratingAgg._avg.rating,
        favoritesAdded: favAdded,
        favoritesRemoved: 0, // deletion timestamps not tracked on Favorite model
      },
      update: {
        messageCount: msgAgg._count,
        uniqueUsers,
        newUsers: newUsersCount,
        revenue: revenueAgg._sum.starsAmount ?? 0,
        energySold: revenueAgg._sum.energyAmount ?? 0,
        tips: tipsAgg._sum.starsAmount ?? 0,
        aiCosts: aiCostsStars,
        infraCosts: infraCostsStars,
        newReviews,
        avgRatingToday: ratingAgg._avg.rating,
        favoritesAdded: favAdded,
      },
    });
  }

  /**
   * Count users whose first-ever message for this character falls on the target day.
   */
  private async countNewUsers(
    characterId: string,
    dayStart: Date,
    dayEnd: Date,
  ): Promise<number> {
    // Users who messaged this character today
    const todaysUsers = await prisma.message.findMany({
      where: { characterId, isFromUser: true, createdAt: { gte: dayStart, lt: dayEnd } },
      select: { userId: true },
      distinct: ['userId'],
    });

    if (todaysUsers.length === 0) return 0;

    // Check which of these users had NO messages before dayStart
    const userIds = todaysUsers.map((u) => u.userId);
    const existingUsers = await prisma.message.findMany({
      where: {
        characterId,
        isFromUser: true,
        userId: { in: userIds },
        createdAt: { lt: dayStart },
      },
      select: { userId: true },
      distinct: ['userId'],
    });

    const existingSet = new Set(existingUsers.map((u) => u.userId));
    return userIds.filter((id) => !existingSet.has(id)).length;
  }

  /**
   * Run aggregation for yesterday. Called by scheduler.
   */
  async aggregateYesterdaysAnalytics(): Promise<number> {
    const yesterday = new Date();
    yesterday.setUTCDate(yesterday.getUTCDate() - 1);
    return this.aggregateDailyAnalytics(yesterday);
  }

  // ==========================================================================
  // QUERY METHODS
  // ==========================================================================

  /**
   * Get character analytics for a date range.
   */
  async getCharacterAnalytics(
    characterId: string,
    days: number = 30,
  ): Promise<CharacterAnalytics | null> {
    const character = await prisma.character.findUnique({
      where: { id: characterId },
      select: { id: true, name: true },
    });
    if (!character) return null;

    const since = new Date();
    since.setUTCDate(since.getUTCDate() - days);
    since.setUTCHours(0, 0, 0, 0);

    const records = await prisma.characterAnalyticsDaily.findMany({
      where: { characterId, date: { gte: since } },
      orderBy: { date: 'asc' },
    });

    const dayPoints: DailyDataPoint[] = records.map((r) => ({
      date: r.date.toISOString().slice(0, 10),
      messageCount: r.messageCount,
      uniqueUsers: r.uniqueUsers,
      newUsers: r.newUsers,
      revenue: Number(r.revenue),
      aiCosts: Number(r.aiCosts),
      infraCosts: Number(r.infraCosts),
      avgSessionMins: r.avgSessionMins,
    }));

    const totals = {
      messages: records.reduce((s, r) => s + r.messageCount, 0),
      uniqueUsers: records.reduce((s, r) => s + r.uniqueUsers, 0),
      newUsers: records.reduce((s, r) => s + r.newUsers, 0),
      revenue: records.reduce((s, r) => s + Number(r.revenue), 0),
      aiCosts: records.reduce((s, r) => s + Number(r.aiCosts), 0),
      infraCosts: records.reduce((s, r) => s + Number(r.infraCosts), 0),
      reviews: records.reduce((s, r) => s + r.newReviews, 0),
      favorites: records.reduce((s, r) => s + r.favoritesAdded, 0),
    };

    return {
      characterId,
      characterName: character.name,
      days: dayPoints,
      totals,
    };
  }

  /**
   * Get platform-wide stats for admin/overview.
   */
  async getPlatformStats(): Promise<PlatformStats> {
    const [totalUsers, totalCharacters, totalMessages, revenueAgg, activeCharacters] =
      await Promise.all([
        prisma.user.count(),
        prisma.character.count({ where: { status: 'PUBLISHED' } }),
        prisma.message.count(),
        prisma.starTransaction.aggregate({
          where: { type: 'ENERGY_PURCHASE', status: 'COMPLETED' },
          _sum: { starsAmount: true },
        }),
        prisma.character.count({
          where: {
            status: 'PUBLISHED',
            botInstance: { status: 'ONLINE' },
          },
        }),
      ]);

    const activeUsersToday = await this.getPlatformActiveUsers();

    return {
      totalUsers,
      totalCharacters,
      totalMessages,
      totalRevenue: revenueAgg._sum.starsAmount ?? 0,
      activeCharacters,
      activeUsersToday,
    };
  }

  // ==========================================================================
  // TOP CHARACTERS RANKING
  // ==========================================================================

  /**
   * Get top characters by a metric over a time range.
   */
  async getTopCharacters(
    metric: 'messages' | 'revenue' | 'users' | 'rating' = 'messages',
    days: number = 7,
    limit: number = 20,
  ): Promise<Array<{ characterId: string; characterName: string; avatarUrl: string | null; isAgeRestricted: boolean; value: number }>> {
    const since = new Date();
    since.setUTCDate(since.getUTCDate() - days);
    since.setUTCHours(0, 0, 0, 0);

    const orderField =
      metric === 'messages' ? 'messageCount' :
      metric === 'revenue' ? 'revenue' :
      metric === 'users' ? 'uniqueUsers' : 'messageCount';

    const grouped = await prisma.characterAnalyticsDaily.groupBy({
      by: ['characterId'],
      where: { date: { gte: since } },
      _sum: { messageCount: true, revenue: true, uniqueUsers: true },
      orderBy: { _sum: { [orderField]: 'desc' } as Record<string, 'desc'> },
      take: limit,
    });

    if (grouped.length === 0) return [];

    const characterIds = grouped.map((g) => g.characterId);
    const characters = await prisma.character.findMany({
      where: { id: { in: characterIds } },
      // isAgeRestricted so the route can withhold the picture from a caller who has
      // not answered the age question. Not filtered here: this result sits
      // under one global cache key, so a gated read must not be what gets
      // cached for everyone.
      select: { id: true, name: true, avatarUrl: true, avgRating: true, isAgeRestricted: true },
    });
    const charMap = new Map(characters.map((c) => [c.id, c]));

    return grouped.map((g) => {
      const char = charMap.get(g.characterId);
      let value: number;
      if (metric === 'revenue') value = Number(g._sum.revenue ?? 0);
      else if (metric === 'users') value = g._sum.uniqueUsers ?? 0;
      else if (metric === 'rating') value = char?.avgRating ?? 0;
      else value = g._sum.messageCount ?? 0;

      return {
        characterId: g.characterId,
        characterName: char?.name ?? 'Unknown',
        avatarUrl: char?.avatarUrl ?? null,
        isAgeRestricted: char?.isAgeRestricted ?? false,
        value,
      };
    });
  }

  // ==========================================================================
  // CREATOR PERFORMANCE
  // ==========================================================================

  /**
   * Get aggregated analytics across all of a creator's characters.
   */
  async getCreatorPerformance(
    creatorId: string,
    days: number = 30,
  ): Promise<{
    totalMessages: number;
    totalUniqueUsers: number;
    totalRevenue: number;
    totalCosts: number;
    characterBreakdown: Array<{ characterId: string; name: string; messages: number; revenue: number }>;
  }> {
    const since = new Date();
    since.setUTCDate(since.getUTCDate() - days);
    since.setUTCHours(0, 0, 0, 0);

    // Get creator's character IDs
    const chars = await prisma.character.findMany({
      where: { creatorId },
      select: { id: true, name: true },
    });
    if (chars.length === 0) {
      return { totalMessages: 0, totalUniqueUsers: 0, totalRevenue: 0, totalCosts: 0, characterBreakdown: [] };
    }

    const characterIds = chars.map((c) => c.id);
    const nameMap = new Map(chars.map((c) => [c.id, c.name]));

    const grouped = await prisma.characterAnalyticsDaily.groupBy({
      by: ['characterId'],
      where: { characterId: { in: characterIds }, date: { gte: since } },
      _sum: {
        messageCount: true,
        uniqueUsers: true,
        revenue: true,
        aiCosts: true,
        infraCosts: true,
      },
    });

    let totalMessages = 0;
    let totalUniqueUsers = 0;
    let totalRevenue = 0;
    let totalCosts = 0;
    const characterBreakdown = grouped.map((g) => {
      const msgs = g._sum.messageCount ?? 0;
      const rev = Number(g._sum.revenue ?? 0);
      const costs = Number(g._sum.aiCosts ?? 0) + Number(g._sum.infraCosts ?? 0);
      totalMessages += msgs;
      totalUniqueUsers += (g._sum.uniqueUsers ?? 0);
      totalRevenue += rev;
      totalCosts += costs;
      return {
        characterId: g.characterId,
        name: nameMap.get(g.characterId) ?? 'Unknown',
        messages: msgs,
        revenue: rev,
      };
    });

    return { totalMessages, totalUniqueUsers, totalRevenue, totalCosts, characterBreakdown };
  }

  // ==========================================================================
  // RATING TRENDS
  // ==========================================================================

  /**
   * Get rating distribution and trend for a character.
   */
  async getRatingTrend(characterId: string): Promise<{
    distribution: Record<number, number>;
    recentAvg: number;
    totalReviews: number;
  }> {
    // Rating distribution (1-5)
    const reviews = await prisma.review.groupBy({
      by: ['rating'],
      where: { characterId, isHidden: false },
      _count: true,
    });

    const distribution: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    let totalReviews = 0;
    for (const r of reviews) {
      distribution[r.rating] = r._count;
      totalReviews += r._count;
    }

    // Recent average (last 30 days)
    const since = new Date();
    since.setUTCDate(since.getUTCDate() - 30);
    const recentAgg = await prisma.review.aggregate({
      where: { characterId, isHidden: false, createdAt: { gte: since } },
      _avg: { rating: true },
    });

    return {
      distribution,
      recentAvg: recentAgg._avg.rating ?? 0,
      totalReviews,
    };
  }

  // ==========================================================================
  // TOP USERS FOR CHARACTER
  // ==========================================================================

  /**
   * Get the most active users for a character.
   */
  async getTopUsers(
    characterId: string,
    limit: number = 10,
  ): Promise<Array<{ userId: string; username: string | null; messageCount: number }>> {
    const grouped = await prisma.message.groupBy({
      by: ['userId'],
      where: { characterId, isFromUser: true },
      _count: true,
      orderBy: { _count: { userId: 'desc' } },
      take: limit,
    });

    if (grouped.length === 0) return [];

    const userIds = grouped.map((g) => g.userId);
    const users = await prisma.user.findMany({
      where: { id: { in: userIds } },
      select: { id: true, username: true },
    });
    const userMap = new Map(users.map((u) => [u.id, u.username]));

    return grouped.map((g) => ({
      userId: g.userId,
      username: userMap.get(g.userId) ?? null,
      messageCount: g._count,
    }));
  }

  // ==========================================================================
  // RECENT ACTIVITY FEED
  // ==========================================================================

  /**
   * Get recent activity feed for a character.
   * Merges reviews, payments, new users, and favorites into a timeline.
   */
  async getRecentActivity(
    characterId: string,
    limit: number = 20,
  ): Promise<Array<{
    type: 'review' | 'payment' | 'new_user' | 'favorite';
    timestamp: string;
    userId: string;
    username: string | null;
    details: Record<string, unknown>;
  }>> {
    // Fetch recent events in parallel
    const [reviews, payments, newStarts, favorites] = await Promise.all([
      prisma.review.findMany({
        where: { characterId },
        orderBy: { createdAt: 'desc' },
        take: limit,
        select: {
          id: true,
          userId: true,
          rating: true,
          text: true,
          createdAt: true,
          user: { select: { username: true } },
        },
      }),
      prisma.starTransaction.findMany({
        where: { characterId, status: 'COMPLETED' },
        orderBy: { completedAt: 'desc' },
        take: limit,
        select: {
          id: true,
          userId: true,
          type: true,
          starsAmount: true,
          energyAmount: true,
          completedAt: true,
          user: { select: { username: true } },
        },
      }),
      // New users = first message (COMMAND type from /start)
      prisma.message.findMany({
        where: { characterId, type: 'COMMAND', isFromUser: true },
        orderBy: { createdAt: 'desc' },
        take: limit,
        select: {
          userId: true,
          createdAt: true,
          user: { select: { username: true } },
        },
      }),
      prisma.favorite.findMany({
        where: { characterId },
        orderBy: { createdAt: 'desc' },
        take: limit,
        select: {
          userId: true,
          createdAt: true,
          user: { select: { username: true } },
        },
      }),
    ]);

    // Merge into unified feed
    type FeedItem = {
      type: 'review' | 'payment' | 'new_user' | 'favorite';
      timestamp: string;
      userId: string;
      username: string | null;
      details: Record<string, unknown>;
    };

    const feed: FeedItem[] = [];

    for (const r of reviews) {
      feed.push({
        type: 'review',
        timestamp: r.createdAt.toISOString(),
        userId: r.userId,
        username: r.user.username,
        details: { rating: r.rating, text: r.text ? r.text.slice(0, 100) : null },
      });
    }

    for (const p of payments) {
      feed.push({
        type: 'payment',
        timestamp: (p.completedAt ?? new Date()).toISOString(),
        userId: p.userId,
        username: p.user.username,
        details: { transactionType: p.type, stars: p.starsAmount, energy: p.energyAmount },
      });
    }

    for (const s of newStarts) {
      feed.push({
        type: 'new_user',
        timestamp: s.createdAt.toISOString(),
        userId: s.userId,
        username: s.user.username,
        details: {},
      });
    }

    for (const f of favorites) {
      feed.push({
        type: 'favorite',
        timestamp: f.createdAt.toISOString(),
        userId: f.userId,
        username: f.user.username,
        details: {},
      });
    }

    // Sort by timestamp descending, take limit
    feed.sort((a, b) => b.timestamp.localeCompare(a.timestamp));
    return feed.slice(0, limit);
  }

  // ==========================================================================
  // HOURLY BREAKDOWN
  // ==========================================================================

  /**
   * Get hourly message/user breakdown for a character on a given date.
   * Returns 24 data points (one per hour).
   */
  async getHourlyBreakdown(
    characterId: string,
    date?: Date,
  ): Promise<Array<{ hour: number; messages: number; activeUsers: number }>> {
    const targetDate = date ?? new Date();
    const day = dateStr(targetDate);
    const results: Array<{ hour: number; messages: number; activeUsers: number }> = [];

    // Batch all 24 hours in a single pipeline
    const pipeline = redis.pipeline();
    for (let h = 0; h < 24; h++) {
      const hourKey = `${day}:${String(h).padStart(2, '0')}`;
      pipeline.get(AnalyticsKeys.hourlyMessages(characterId, hourKey));
      pipeline.pfcount(AnalyticsKeys.hourlyActiveHLL(characterId, hourKey));
    }
    const raw = await pipeline.exec();

    for (let h = 0; h < 24; h++) {
      const msgResult = raw?.[h * 2];
      const activeResult = raw?.[h * 2 + 1];
      results.push({
        hour: h,
        messages: Number(msgResult?.[1] ?? 0),
        activeUsers: Number(activeResult?.[1] ?? 0),
      });
    }

    return results;
  }

  // ==========================================================================
  // MONTHLY AGGREGATION (rolls up daily records)
  // ==========================================================================

  /**
   * Get monthly aggregated analytics for a character.
   * Groups daily records into months.
   */
  async getMonthlyAggregation(
    characterId: string,
    months: number = 12,
  ): Promise<Array<{
    month: string;
    messageCount: number;
    uniqueUsers: number;
    newUsers: number;
    revenue: number;
    aiCosts: number;
    infraCosts: number;
    avgSessionMins: number;
    reviews: number;
    favoritesAdded: number;
  }>> {
    const since = new Date();
    since.setUTCMonth(since.getUTCMonth() - months);
    since.setUTCDate(1);
    since.setUTCHours(0, 0, 0, 0);

    const records = await prisma.characterAnalyticsDaily.findMany({
      where: { characterId, date: { gte: since } },
      orderBy: { date: 'asc' },
    });

    // Group by month
    const monthMap = new Map<string, typeof records>();
    for (const r of records) {
      const m = monthStr(r.date);
      const existing = monthMap.get(m) ?? [];
      existing.push(r);
      monthMap.set(m, existing);
    }

    return Array.from(monthMap.entries()).map(([month, days]) => {
      const sessionDays = days.filter((d) => d.avgSessionMins > 0);
      return {
        month,
        messageCount: days.reduce((s, d) => s + d.messageCount, 0),
        uniqueUsers: days.reduce((s, d) => s + d.uniqueUsers, 0),
        newUsers: days.reduce((s, d) => s + d.newUsers, 0),
        revenue: days.reduce((s, d) => s + Number(d.revenue), 0),
        aiCosts: days.reduce((s, d) => s + Number(d.aiCosts), 0),
        infraCosts: days.reduce((s, d) => s + Number(d.infraCosts), 0),
        avgSessionMins: sessionDays.length > 0
          ? Math.round(sessionDays.reduce((s, d) => s + d.avgSessionMins, 0) / sessionDays.length)
          : 0,
        reviews: days.reduce((s, d) => s + d.newReviews, 0),
        favoritesAdded: days.reduce((s, d) => s + d.favoritesAdded, 0),
      };
    });
  }

  // ==========================================================================
  // GROWTH / PERIOD-OVER-PERIOD COMPARISON
  // ==========================================================================

  /**
   * Compare analytics for a character between two periods.
   * Returns current period stats, previous period stats, and growth percentages.
   */
  async getGrowthComparison(
    characterId: string,
    days: number = 7,
  ): Promise<{
    current: { messages: number; uniqueUsers: number; revenue: number; avgSessionMins: number };
    previous: { messages: number; uniqueUsers: number; revenue: number; avgSessionMins: number };
    growth: { messages: number; uniqueUsers: number; revenue: number; avgSessionMins: number };
  }> {
    const now = new Date();
    const currentStart = new Date(now);
    currentStart.setUTCDate(currentStart.getUTCDate() - days);
    currentStart.setUTCHours(0, 0, 0, 0);

    const previousStart = new Date(currentStart);
    previousStart.setUTCDate(previousStart.getUTCDate() - days);

    const [currentRecords, previousRecords] = await Promise.all([
      prisma.characterAnalyticsDaily.findMany({
        where: { characterId, date: { gte: currentStart } },
      }),
      prisma.characterAnalyticsDaily.findMany({
        where: { characterId, date: { gte: previousStart, lt: currentStart } },
      }),
    ]);

    const sumPeriod = (records: typeof currentRecords): { messages: number; uniqueUsers: number; revenue: number; avgSessionMins: number } => {
      const sessionDays = records.filter((r) => r.avgSessionMins > 0);
      return {
        messages: records.reduce((s, r) => s + r.messageCount, 0),
        uniqueUsers: records.reduce((s, r) => s + r.uniqueUsers, 0),
        revenue: records.reduce((s, r) => s + Number(r.revenue), 0),
        avgSessionMins: sessionDays.length > 0
          ? Math.round(sessionDays.reduce((s, r) => s + r.avgSessionMins, 0) / sessionDays.length)
          : 0,
      };
    };

    const current = sumPeriod(currentRecords);
    const previous = sumPeriod(previousRecords);

    const pctChange = (cur: number, prev: number): number => {
      if (prev === 0) return cur > 0 ? 100 : 0;
      return Math.round(((cur - prev) / prev) * 100);
    };

    return {
      current,
      previous,
      growth: {
        messages: pctChange(current.messages, previous.messages),
        uniqueUsers: pctChange(current.uniqueUsers, previous.uniqueUsers),
        revenue: pctChange(current.revenue, previous.revenue),
        avgSessionMins: pctChange(current.avgSessionMins, previous.avgSessionMins),
      },
    };
  }

  /**
   * Get platform-wide growth comparison.
   */
  async getPlatformGrowth(days: number = 7): Promise<{
    current: { messages: number; users: number; revenue: number; newCharacters: number };
    previous: { messages: number; users: number; revenue: number; newCharacters: number };
    growth: { messages: number; users: number; revenue: number; newCharacters: number };
  }> {
    const now = new Date();
    const currentStart = new Date(now);
    currentStart.setUTCDate(currentStart.getUTCDate() - days);
    currentStart.setUTCHours(0, 0, 0, 0);

    const previousStart = new Date(currentStart);
    previousStart.setUTCDate(previousStart.getUTCDate() - days);

    const [curMsgs, prevMsgs, curUsers, prevUsers, curRevenue, prevRevenue, curChars, prevChars] =
      await Promise.all([
        prisma.message.count({ where: { createdAt: { gte: currentStart } } }),
        prisma.message.count({ where: { createdAt: { gte: previousStart, lt: currentStart } } }),
        prisma.user.count({ where: { createdAt: { gte: currentStart } } }),
        prisma.user.count({ where: { createdAt: { gte: previousStart, lt: currentStart } } }),
        prisma.starTransaction.aggregate({
          where: { status: 'COMPLETED', completedAt: { gte: currentStart } },
          _sum: { starsAmount: true },
        }),
        prisma.starTransaction.aggregate({
          where: { status: 'COMPLETED', completedAt: { gte: previousStart, lt: currentStart } },
          _sum: { starsAmount: true },
        }),
        prisma.character.count({ where: { createdAt: { gte: currentStart } } }),
        prisma.character.count({ where: { createdAt: { gte: previousStart, lt: currentStart } } }),
      ]);

    const pctChange = (cur: number, prev: number): number => {
      if (prev === 0) return cur > 0 ? 100 : 0;
      return Math.round(((cur - prev) / prev) * 100);
    };

    const current = {
      messages: curMsgs,
      users: curUsers,
      revenue: Number(curRevenue._sum.starsAmount ?? 0),
      newCharacters: curChars,
    };
    const previous = {
      messages: prevMsgs,
      users: prevUsers,
      revenue: Number(prevRevenue._sum.starsAmount ?? 0),
      newCharacters: prevChars,
    };

    return {
      current,
      previous,
      growth: {
        messages: pctChange(current.messages, previous.messages),
        users: pctChange(current.users, previous.users),
        revenue: pctChange(current.revenue, previous.revenue),
        newCharacters: pctChange(current.newCharacters, previous.newCharacters),
      },
    };
  }

  // ==========================================================================
  // CACHED QUERY WRAPPERS
  // ==========================================================================

  /**
   * Cached platform stats — avoids hitting DB on every request.
   */
  async getCachedPlatformStats(): Promise<PlatformStats> {
    const cacheKey = AnalyticsKeys.cachedPlatformStats();
    const cached = await redis.get(cacheKey);
    if (cached) {
      return JSON.parse(cached) as PlatformStats;
    }

    const stats = await this.getPlatformStats();
    await redis.set(cacheKey, JSON.stringify(stats), 'EX', CacheTTL.MEDIUM); // 15 min
    return stats;
  }

  /**
   * Cached top characters — avoids expensive groupBy on every request.
   */
  async getCachedTopCharacters(
    metric: 'messages' | 'revenue' | 'users' | 'rating' = 'messages',
    days: number = 7,
    limit: number = 20,
  ): ReturnType<AnalyticsService['getTopCharacters']> {
    const cacheKey = AnalyticsKeys.cachedTopCharacters(metric, days);
    const cached = await redis.get(cacheKey);
    if (cached) {
      return JSON.parse(cached);
    }

    const results = await this.getTopCharacters(metric, days, limit);
    await redis.set(cacheKey, JSON.stringify(results), 'EX', CacheTTL.MEDIUM); // 15 min
    return results;
  }

  /**
   * Cached creator performance.
   */
  async getCachedCreatorPerformance(
    creatorId: string,
    days: number = 30,
  ): ReturnType<AnalyticsService['getCreatorPerformance']> {
    const cacheKey = AnalyticsKeys.cachedCreatorPerf(creatorId, days);
    const cached = await redis.get(cacheKey);
    if (cached) {
      return JSON.parse(cached);
    }

    const results = await this.getCreatorPerformance(creatorId, days);
    await redis.set(cacheKey, JSON.stringify(results), 'EX', CacheTTL.MEDIUM_SHORT); // 5 min
    return results;
  }
}

export const analyticsService = new AnalyticsService();
