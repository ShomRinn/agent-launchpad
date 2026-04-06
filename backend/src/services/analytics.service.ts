import { prisma } from '../utils/db.js';
import { redis } from '../utils/redis.js';
import { env } from '../config/index.js';
import { createChildLogger } from '../utils/logger.js';
import { CacheKeys, CacheTTL } from './cache/keys.js';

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
  avgResponseMs: number;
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

const AnalyticsKeys = {
  views: (characterId: string, date: string) => `analytics:views:${characterId}:${date}`,
  viewsHLL: (characterId: string, date: string) => `analytics:viewers:${characterId}:${date}`,
  messagesCounter: (characterId: string, date: string) => `analytics:msgs:${characterId}:${date}`,
  activeUsersHLL: (characterId: string, date: string) => `analytics:active:${characterId}:${date}`,
  platformActiveHLL: (date: string) => `analytics:platform:active:${date}`,
  featureUsage: (feature: string, date: string) => `analytics:feature:${feature}:${date}`,
  errorCount: (characterId: string, date: string) => `analytics:errors:${characterId}:${date}`,
  paymentCount: (characterId: string, date: string) => `analytics:payments:${characterId}:${date}`,
  paymentStars: (characterId: string, date: string) => `analytics:paymentstars:${characterId}:${date}`,
  botStarts: (characterId: string, date: string) => `analytics:starts:${characterId}:${date}`,
  sessionStart: (characterId: string, userId: string) => `analytics:session:${characterId}:${userId}`,
  sessionDurations: (characterId: string, date: string) => `analytics:sessiondur:${characterId}:${date}`,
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
    const today = dateStr(new Date());
    const msgKey = AnalyticsKeys.messagesCounter(characterId, today);
    const activeKey = AnalyticsKeys.activeUsersHLL(characterId, today);
    const platformKey = AnalyticsKeys.platformActiveHLL(today);

    const pipeline = redis.pipeline();
    pipeline.incr(msgKey);
    pipeline.expire(msgKey, CacheTTL.VERY_LONG * 2);
    pipeline.pfadd(activeKey, userId);
    pipeline.expire(activeKey, CacheTTL.VERY_LONG * 2);
    pipeline.pfadd(platformKey, userId);
    pipeline.expire(platformKey, CacheTTL.VERY_LONG * 2);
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
      avgResponseMs: r.avgSessionMins, // re-using field for response time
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
  ): Promise<Array<{ characterId: string; characterName: string; avatarUrl: string | null; value: number }>> {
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
      select: { id: true, name: true, avatarUrl: true, avgRating: true },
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
}

export const analyticsService = new AnalyticsService();
