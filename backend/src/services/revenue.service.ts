import { prisma } from '../utils/db.js';
import { env } from '../config/index.js';
import { createChildLogger } from '../utils/logger.js';
import type { CreatorEarning } from '@prisma/client';

const logger = createChildLogger('revenue-service');

// ============================================================================
// TYPES
// ============================================================================

export interface EarningsSummary {
  totalEarned: number; // Stars (lifetime)
  unpaidBalance: number; // Stars (available to withdraw)
  pendingWithdrawal: number; // Stars (in-progress withdrawals)
  totalWithdrawn: number; // Stars (already paid out)
  characterCount: number;
  lastPayout: Date | null;
}

export interface CharacterEarnings {
  characterId: string;
  characterName: string;
  grossRevenue: number;
  aiCosts: number;
  infraCosts: number;
  netRevenue: number;
  creatorShare: number;
  messageCount: number;
  uniqueUsers: number;
}

export interface WithdrawalRequest {
  id: string;
  amount: number;
  status: string;
  createdAt: Date;
  completedAt: Date | null;
}

// ============================================================================
// SERVICE
// ============================================================================

class RevenueService {
  /**
   * Aggregate earnings for a specific character within a date range.
   * Calculates gross revenue from StarTransactions, costs from Messages,
   * then splits net profit 50/50 between creator and platform.
   */
  async aggregateCharacterEarnings(
    characterId: string,
    periodStart: Date,
    periodEnd: Date,
  ): Promise<CreatorEarning | null> {
    const character = await prisma.character.findUnique({
      where: { id: characterId },
      select: { id: true, creatorId: true, name: true },
    });
    if (!character) return null;

    // 1. Gross revenue: completed energy purchases for this character in period
    const revenueAgg = await prisma.starTransaction.aggregate({
      where: {
        characterId,
        type: 'ENERGY_PURCHASE',
        status: 'COMPLETED',
        completedAt: { gte: periodStart, lt: periodEnd },
      },
      _sum: { starsAmount: true },
    });
    const grossStars = revenueAgg._sum.starsAmount ?? 0;

    // 2. Message stats + costs for this character in period
    const messageAgg = await prisma.message.aggregate({
      where: {
        characterId,
        isFromUser: false,
        createdAt: { gte: periodStart, lt: periodEnd },
      },
      _sum: { aiCost: true, ttsCost: true, imageCost: true },
      _count: true,
    });

    const userCountResult = await prisma.message.findMany({
      where: {
        characterId,
        isFromUser: true,
        createdAt: { gte: periodStart, lt: periodEnd },
      },
      select: { userId: true },
      distinct: ['userId'],
    });

    const messageCount = messageAgg._count;
    const uniqueUsers = userCountResult.length;

    // 3. Calculate costs (convert USD costs to Stars)
    const rate = env.STARS_USD_RATE; // USD per Star
    const aiCostUsd =
      Number(messageAgg._sum.aiCost ?? 0) +
      Number(messageAgg._sum.ttsCost ?? 0) +
      Number(messageAgg._sum.imageCost ?? 0);
    const infraCostUsd = messageCount * env.INFRASTRUCTURE_COST_PER_MESSAGE;

    // Convert to Stars (round up to not undercount costs)
    const aiCostStars = rate > 0 ? Math.ceil(aiCostUsd / rate) : 0;
    const infraCostStars = rate > 0 ? Math.ceil(infraCostUsd / rate) : 0;

    // 4. Net revenue and split
    const netRevenue = Math.max(0, grossStars - aiCostStars - infraCostStars);
    const creatorShare = Math.floor(netRevenue * env.CREATOR_REVENUE_SHARE);
    const platformShare = netRevenue - creatorShare;

    // 5. Upsert earning record
    const earning = await prisma.creatorEarning.upsert({
      where: {
        characterId_periodStart_periodEnd: {
          characterId,
          periodStart,
          periodEnd,
        },
      },
      create: {
        creatorId: character.creatorId,
        characterId,
        periodStart,
        periodEnd,
        grossRevenue: grossStars,
        aiCosts: aiCostStars,
        infraCosts: infraCostStars,
        netRevenue,
        creatorShare,
        platformShare,
        messageCount,
        uniqueUsers,
      },
      update: {
        grossRevenue: grossStars,
        aiCosts: aiCostStars,
        infraCosts: infraCostStars,
        netRevenue,
        creatorShare,
        platformShare,
        messageCount,
        uniqueUsers,
      },
    });

    return earning;
  }

  /**
   * Aggregate earnings for ALL published characters for a period.
   * Designed to run as a daily/weekly scheduled job.
   */
  async aggregateAllEarnings(periodStart: Date, periodEnd: Date): Promise<number> {
    // Find characters with revenue in this period
    const charsWithRevenue = await prisma.starTransaction.findMany({
      where: {
        type: 'ENERGY_PURCHASE',
        status: 'COMPLETED',
        characterId: { not: null },
        completedAt: { gte: periodStart, lt: periodEnd },
      },
      select: { characterId: true },
      distinct: ['characterId'],
    });

    // Also find characters with messages in this period
    const charsWithMessages = await prisma.message.findMany({
      where: {
        createdAt: { gte: periodStart, lt: periodEnd },
      },
      select: { characterId: true },
      distinct: ['characterId'],
    });

    // Merge unique character IDs
    const characterIds = new Set<string>();
    for (const r of charsWithRevenue) if (r.characterId) characterIds.add(r.characterId);
    for (const m of charsWithMessages) characterIds.add(m.characterId);

    const activeCharacters = Array.from(characterIds).map((id) => ({ id }));

    let processed = 0;
    for (const char of activeCharacters) {
      try {
        await this.aggregateCharacterEarnings(char.id, periodStart, periodEnd);
        processed++;
      } catch (error) {
        logger.error({ error, characterId: char.id }, 'Failed to aggregate earnings');
      }
    }

    if (processed > 0) {
      logger.info(
        { processed, periodStart: periodStart.toISOString(), periodEnd: periodEnd.toISOString() },
        'Earnings aggregation completed',
      );
    }

    return processed;
  }

  /**
   * Run daily earnings aggregation for yesterday.
   */
  async aggregateYesterdaysEarnings(): Promise<number> {
    const now = new Date();
    const periodEnd = new Date(now);
    periodEnd.setUTCHours(0, 0, 0, 0);

    const periodStart = new Date(periodEnd);
    periodStart.setUTCDate(periodStart.getUTCDate() - 1);

    return this.aggregateAllEarnings(periodStart, periodEnd);
  }

  // ========================================================================
  // CREATOR QUERIES
  // ========================================================================

  /**
   * Get earnings summary for a creator.
   */
  async getCreatorSummary(creatorId: string): Promise<EarningsSummary> {
    // Total earned (all time)
    const totalAgg = await prisma.creatorEarning.aggregate({
      where: { creatorId },
      _sum: { creatorShare: true },
    });
    const totalEarned = Number(totalAgg._sum.creatorShare ?? 0);

    // Total withdrawn
    const withdrawnAgg = await prisma.starTransaction.aggregate({
      where: {
        userId: creatorId,
        type: 'CREATOR_PAYOUT',
        status: 'COMPLETED',
      },
      _sum: { starsAmount: true },
    });
    const totalWithdrawn = withdrawnAgg._sum.starsAmount ?? 0;

    // Pending withdrawals
    const pendingAgg = await prisma.starTransaction.aggregate({
      where: {
        userId: creatorId,
        type: 'CREATOR_PAYOUT',
        status: 'PENDING',
      },
      _sum: { starsAmount: true },
    });
    const pendingWithdrawal = pendingAgg._sum.starsAmount ?? 0;

    const unpaidBalance = Math.max(0, totalEarned - totalWithdrawn - pendingWithdrawal);

    // Character count
    const characterCount = await prisma.character.count({
      where: { creatorId, status: 'PUBLISHED' },
    });

    // Last payout
    const lastPayout = await prisma.starTransaction.findFirst({
      where: { userId: creatorId, type: 'CREATOR_PAYOUT', status: 'COMPLETED' },
      orderBy: { completedAt: 'desc' },
      select: { completedAt: true },
    });

    return {
      totalEarned,
      unpaidBalance,
      pendingWithdrawal,
      totalWithdrawn,
      characterCount,
      lastPayout: lastPayout?.completedAt ?? null,
    };
  }

  /**
   * Get per-character earnings breakdown for a creator.
   */
  async getCharacterEarnings(
    creatorId: string,
    options: { limit?: number; offset?: number; periodStart?: Date; periodEnd?: Date } = {},
  ): Promise<CharacterEarnings[]> {
    const { limit = 20, offset = 0, periodStart, periodEnd } = options;

    const where: Record<string, unknown> = { creatorId };
    if (periodStart || periodEnd) {
      if (periodStart) where.periodStart = { gte: periodStart };
      if (periodEnd) where.periodEnd = { lte: periodEnd };
    }

    const earnings = await prisma.creatorEarning.groupBy({
      by: ['characterId'],
      where,
      _sum: {
        grossRevenue: true,
        aiCosts: true,
        infraCosts: true,
        netRevenue: true,
        creatorShare: true,
        messageCount: true,
      },
      _max: { uniqueUsers: true },
      orderBy: { _sum: { creatorShare: 'desc' } },
      skip: offset,
      take: limit,
    });

    // Get character names
    const characterIds = earnings.map((e) => e.characterId);
    const characters = await prisma.character.findMany({
      where: { id: { in: characterIds } },
      select: { id: true, name: true },
    });
    const nameMap = new Map(characters.map((c) => [c.id, c.name]));

    return earnings.map((e) => ({
      characterId: e.characterId,
      characterName: nameMap.get(e.characterId) ?? 'Unknown',
      grossRevenue: Number(e._sum.grossRevenue ?? 0),
      aiCosts: Number(e._sum.aiCosts ?? 0),
      infraCosts: Number(e._sum.infraCosts ?? 0),
      netRevenue: Number(e._sum.netRevenue ?? 0),
      creatorShare: Number(e._sum.creatorShare ?? 0),
      messageCount: e._sum.messageCount ?? 0,
      uniqueUsers: e._max.uniqueUsers ?? 0,
    }));
  }

  /**
   * Get earnings history for a creator (period-by-period).
   */
  async getEarningsHistory(
    creatorId: string,
    limit: number = 30,
    cursor?: string,
  ): Promise<{ earnings: CreatorEarning[]; nextCursor: string | null }> {
    const where: Record<string, unknown> = { creatorId };
    if (cursor) {
      where.periodEnd = { lt: new Date(cursor) };
    }

    const earnings = await prisma.creatorEarning.findMany({
      where,
      orderBy: { periodEnd: 'desc' },
      take: limit + 1,
      include: {
        character: { select: { name: true } },
      },
    });

    const hasMore = earnings.length > limit;
    if (hasMore) earnings.pop();

    const lastItem = hasMore ? earnings[earnings.length - 1] : null;
    const nextCursor = lastItem ? lastItem.periodEnd.toISOString() : null;

    return { earnings, nextCursor };
  }

  // ========================================================================
  // WITHDRAWALS
  // ========================================================================

  /**
   * Request a withdrawal of creator earnings.
   * Creates a PENDING CREATOR_PAYOUT transaction.
   */
  async requestWithdrawal(
    creatorId: string,
    amount?: number,
  ): Promise<WithdrawalRequest> {
    const summary = await this.getCreatorSummary(creatorId);

    const withdrawAmount = amount ?? summary.unpaidBalance;

    if (withdrawAmount < env.MIN_WITHDRAWAL_STARS) {
      throw new RevenueError(
        `Minimum withdrawal is ${env.MIN_WITHDRAWAL_STARS} Stars. You have ${summary.unpaidBalance} available.`,
        'BELOW_MINIMUM',
      );
    }

    if (withdrawAmount > summary.unpaidBalance) {
      throw new RevenueError(
        `Insufficient balance. Available: ${summary.unpaidBalance} Stars.`,
        'INSUFFICIENT_BALANCE',
      );
    }

    // Check for existing pending withdrawal
    const existingPending = await prisma.starTransaction.findFirst({
      where: {
        userId: creatorId,
        type: 'CREATOR_PAYOUT',
        status: 'PENDING',
      },
    });
    if (existingPending) {
      throw new RevenueError(
        'You already have a pending withdrawal. Please wait for it to complete.',
        'PENDING_EXISTS',
      );
    }

    // Create payout transaction
    const transaction = await prisma.starTransaction.create({
      data: {
        userId: creatorId,
        type: 'CREATOR_PAYOUT',
        status: 'PENDING',
        starsAmount: withdrawAmount,
        metadata: {
          requestedAt: new Date().toISOString(),
        },
      },
    });

    logger.info({ creatorId, amount: withdrawAmount, txId: transaction.id }, 'Withdrawal requested');

    return {
      id: transaction.id,
      amount: withdrawAmount,
      status: transaction.status,
      createdAt: transaction.createdAt,
      completedAt: null,
    };
  }

  /**
   * Process a pending withdrawal (admin / cron job).
   * In production this would integrate with Fragment API for Star payouts.
   */
  async processWithdrawal(transactionId: string): Promise<void> {
    const transaction = await prisma.starTransaction.findUnique({
      where: { id: transactionId },
      include: { user: { select: { telegramId: true } } },
    });

    if (!transaction || transaction.type !== 'CREATOR_PAYOUT') {
      throw new RevenueError('Withdrawal not found', 'NOT_FOUND');
    }

    if (transaction.status !== 'PENDING') {
      throw new RevenueError('Withdrawal is not pending', 'INVALID_STATUS');
    }

    try {
      // In production: call Fragment API to transfer Stars
      // await fragmentPayout(transaction.user.telegramId, transaction.starsAmount);

      if (env.FRAGMENT_API_KEY) {
        logger.info(
          { txId: transactionId, amount: transaction.starsAmount },
          'Fragment payout would be sent here',
        );
      }

      // Mark as completed
      await prisma.starTransaction.update({
        where: { id: transactionId },
        data: {
          status: 'COMPLETED',
          completedAt: new Date(),
          metadata: {
            ...(transaction.metadata as Record<string, unknown> ?? {}),
            processedAt: new Date().toISOString(),
          },
        },
      });

      // Mark corresponding earnings as paid out
      await prisma.creatorEarning.updateMany({
        where: {
          creatorId: transaction.userId,
          isPaidOut: false,
        },
        data: {
          isPaidOut: true,
          paidOutAt: new Date(),
          payoutTxId: transactionId,
        },
      });

      logger.info({ txId: transactionId, amount: transaction.starsAmount }, 'Withdrawal processed');
    } catch (error) {
      await prisma.starTransaction.update({
        where: { id: transactionId },
        data: {
          status: 'FAILED',
          metadata: {
            ...(transaction.metadata as Record<string, unknown> ?? {}),
            failedAt: new Date().toISOString(),
            error: error instanceof Error ? error.message : 'Unknown error',
          },
        },
      });
      throw error;
    }
  }

  /**
   * Get withdrawal history for a creator.
   */
  async getWithdrawals(
    creatorId: string,
    limit: number = 20,
  ): Promise<WithdrawalRequest[]> {
    const transactions = await prisma.starTransaction.findMany({
      where: {
        userId: creatorId,
        type: 'CREATOR_PAYOUT',
      },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });

    return transactions.map((t) => ({
      id: t.id,
      amount: t.starsAmount,
      status: t.status,
      createdAt: t.createdAt,
      completedAt: t.completedAt,
    }));
  }
}

// ============================================================================
// ERROR CLASS
// ============================================================================

export class RevenueError extends Error {
  constructor(
    message: string,
    public code: string,
    public statusCode: number = 400,
  ) {
    super(message);
    this.name = 'RevenueError';
  }
}

export const revenueService = new RevenueService();
