import { prisma } from '../utils/db.js';
import { env } from '../config/index.js';
import { createChildLogger } from '../utils/logger.js';
import type { CreatorEarning } from '@prisma/client';

const logger = createChildLogger('revenue-service');

/**
 * Creator payouts are not implemented.
 *
 * processWithdrawal has never had a caller and its Fragment transfer is
 * commented out — it marks the transaction COMPLETED and blanket-flips every
 * unpaid CreatorEarning row with no amount bound, having moved no Stars. The
 * Withdraw button was live regardless, so each request minted a PENDING row
 * that the invoice sweep then destroyed.
 *
 * Earnings keep accruing either way. Flip this on with the payout state
 * machine (REMEDIATION.md D3), not before.
 */
const PAYOUTS_ENABLED = false;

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
  /** Minimum Stars required to request a withdrawal — surfaced to disable the UI button. */
  minWithdrawal: number;
  /**
   * False until the payout pipeline exists. Earnings keep accruing; they just
   * cannot be cashed out yet. Surfaced so the UI can say so instead of
   * offering a button that always errors.
   */
  payoutsEnabled: boolean;
}

export interface CharacterEarnings {
  characterId: string;
  characterName: string;
  /** True when the character has been soft-deleted. Earnings remain owed. */
  isDeleted: boolean;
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

export type EnergySource = 'character' | 'daily' | 'bonus';

export interface AttributePaidMessageInput {
  characterId: string;
  userId: string;
  source: EnergySource;
  /** ⚡ deducted for this message (1, 30, 15, …). */
  energyConsumed: number;
  /** USD cost of the AI calls that produced the message (LLM + TTS + image). */
  apiCostUsd: number;
}

class RevenueService {
  // ==========================================================================
  // PER-MESSAGE ATTRIBUTION (paid energy only)
  // ==========================================================================

  /**
   * Attribute revenue for one user message that consumed paid energy.
   *
   * Source `'daily'` means the message rode on the free daily allotment — no
   * revenue, no creator share, no platform share. Free messages are the
   * platform's user-acquisition cost.
   *
   * Sources `'bonus'` and `'character'` come from paid pools (subscription
   * grants or one-off energy packs). The user has already paid for these
   * Stars and the platform has already received them; the only thing left to
   * do is split the realised profit between the bot's creator and the
   * platform every time a unit of paid energy is *spent*.
   *
   * Maths per ⚡ consumed (defaults):
   *   gross    = $0.013/⭐ ÷ 5⚡/⭐ = $0.00260  (revenue platform received)
   *   referral = gross × 20%      = $0.00052
   *   apiCost  ≈ $0.0011 chat baseline (passed in for real costs)
   *   infra    = $0.0001/message  (fixed, INFRASTRUCTURE_COST_PER_MESSAGE)
   *   net      = max(0, gross − apiCost − referral − infra)
   *   creator  = net × CREATOR_REVENUE_SHARE (default 50%)
   *
   * Writes incrementally to today's CreatorEarning row (one row per
   * character per UTC day). Cheap upsert, no per-message audit row.
   */
  async attributePaidMessage(input: AttributePaidMessageInput): Promise<void> {
    if (input.source === 'daily') return; // free tier — nothing to attribute
    if (input.energyConsumed <= 0) return;

    const character = await prisma.character.findUnique({
      where: { id: input.characterId },
      select: { creatorId: true },
    });
    if (!character) return;

    const grossUsd =
      (input.energyConsumed * env.PLATFORM_STARS_USD_RATE) / env.ENERGY_PER_STAR;
    const infraUsd = env.INFRASTRUCTURE_COST_PER_MESSAGE;
    // Net = what's left to split after real costs. Referral is NOT deducted
    // here — Telegram Affiliates (when active for the bot) takes its 20% cut
    // upstream before the platform receives the Stars, so PLATFORM_STARS_USD_RATE
    // already reflects the post-affiliate rate for those users. For users
    // who didn't come via an affiliate, there is no referral payout at all.
    // Pre-deducting 20% always would silently shrink the creator's share for
    // referrals that never happened.
    const netUsd = Math.max(0, grossUsd - input.apiCostUsd - infraUsd);
    const creatorUsd = netUsd * env.CREATOR_REVENUE_SHARE;
    const platformUsd = netUsd - creatorUsd;

    // Stars (denominated at the platform-received rate so the number we store
    // is what a creator would actually receive from Fragment payout).
    const toStars = (usd: number): number => usd / env.PLATFORM_STARS_USD_RATE;

    const grossStars = toStars(grossUsd);
    const aiStars = toStars(input.apiCostUsd);
    const infraStars = toStars(infraUsd);
    const netStars = toStars(netUsd);
    const creatorStars = toStars(creatorUsd);
    const platformStars = toStars(platformUsd);

    const periodStart = new Date();
    periodStart.setUTCHours(0, 0, 0, 0);
    const periodEnd = new Date(periodStart);
    periodEnd.setUTCDate(periodEnd.getUTCDate() + 1);

    try {
      await prisma.creatorEarning.upsert({
        where: {
          characterId_periodStart_periodEnd: {
            characterId: input.characterId,
            periodStart,
            periodEnd,
          },
        },
        create: {
          creatorId: character.creatorId,
          characterId: input.characterId,
          periodStart,
          periodEnd,
          grossRevenue: grossStars,
          aiCosts: aiStars,
          infraCosts: infraStars,
          netRevenue: netStars,
          creatorShare: creatorStars,
          platformShare: platformStars,
          messageCount: 1,
          // uniqueUsers is hard to track incrementally — set to 1 on create
          // and leave alone on update. A separate daily job can backfill the
          // true distinct count from Message rows if needed.
          uniqueUsers: 1,
        },
        update: {
          grossRevenue: { increment: grossStars },
          aiCosts: { increment: aiStars },
          infraCosts: { increment: infraStars },
          netRevenue: { increment: netStars },
          creatorShare: { increment: creatorStars },
          platformShare: { increment: platformStars },
          messageCount: { increment: 1 },
        },
      });

      // Mirror the gross revenue onto Character.totalRevenue (denormalised
      // Stars counter used by the catalog and creator dashboard). Best-effort
      // — failure here doesn't invalidate the earning row.
      prisma.character
        .update({
          where: { id: input.characterId },
          data: { totalRevenue: { increment: grossStars } },
        })
        .catch(() => {});
    } catch (error) {
      logger.warn(
        { error, characterId: input.characterId, source: input.source },
        'Failed to attribute paid message',
      );
    }
  }

  // ==========================================================================
  // AGGREGATORS (kept as no-ops; attribution is now incremental)
  // ==========================================================================

  /**
   * @deprecated Earnings are now attributed per-message via
   * `attributePaidMessage`. This method used to overwrite a daily row with a
   * recomputed value that mis-attributed revenue (counted where Stars were
   * purchased, not where energy was consumed). Kept as a no-op so existing
   * callers don't crash.
   */
  async aggregateCharacterEarnings(
    _characterId: string,
    _periodStart: Date,
    _periodEnd: Date,
  ): Promise<CreatorEarning | null> {
    return null;
  }

  /** @deprecated see {@link attributePaidMessage}. */
  async aggregateAllEarnings(_periodStart: Date, _periodEnd: Date): Promise<number> {
    return 0;
  }

  /** @deprecated see {@link attributePaidMessage}. */
  async aggregateYesterdaysEarnings(): Promise<number> {
    return 0;
  }

  // ==========================================================================
  // UNIQUE-USERS BACKFILL
  // ==========================================================================

  /**
   * Recompute `uniqueUsers` for every CreatorEarning row in the given period.
   *
   * Per-message attribution can't deduplicate users incrementally — the
   * upsert path sets `uniqueUsers: 1` on first message of the day and leaves
   * it alone afterwards. This job re-runs the distinct count from the
   * `Message` table for each character's daily row.
   *
   * Cheap to run: one indexed COUNT DISTINCT per character with messages in
   * the window. Idempotent.
   */
  async backfillUniqueUsers(periodStart: Date, periodEnd: Date): Promise<number> {
    // Find every character that has a CreatorEarning row covering this period.
    // We only touch rows that already exist — no point counting users for
    // characters with no paid revenue this day.
    const rows = await prisma.creatorEarning.findMany({
      where: { periodStart, periodEnd },
      select: { id: true, characterId: true },
    });

    if (rows.length === 0) return 0;

    let updated = 0;
    for (const row of rows) {
      try {
        const distinct = await prisma.message.findMany({
          where: {
            characterId: row.characterId,
            isFromUser: true,
            createdAt: { gte: periodStart, lt: periodEnd },
          },
          select: { userId: true },
          distinct: ['userId'],
        });

        await prisma.creatorEarning.update({
          where: { id: row.id },
          data: { uniqueUsers: distinct.length },
        });
        updated++;
      } catch (error) {
        logger.error(
          { error, characterId: row.characterId },
          'Failed to backfill uniqueUsers',
        );
      }
    }

    if (updated > 0) {
      logger.info(
        {
          updated,
          periodStart: periodStart.toISOString(),
          periodEnd: periodEnd.toISOString(),
        },
        'uniqueUsers backfill completed',
      );
    }

    return updated;
  }

  /**
   * Backfill yesterday's uniqueUsers counts. Designed to run once an hour or
   * once a day from a scheduler — re-runs are safe (UPDATE is idempotent).
   * Also backfills today's row so the dashboard isn't a full day stale.
   */
  async backfillYesterdayUniqueUsers(): Promise<number> {
    const todayStart = new Date();
    todayStart.setUTCHours(0, 0, 0, 0);
    const tomorrowStart = new Date(todayStart);
    tomorrowStart.setUTCDate(tomorrowStart.getUTCDate() + 1);

    const yesterdayStart = new Date(todayStart);
    yesterdayStart.setUTCDate(yesterdayStart.getUTCDate() - 1);

    const yest = await this.backfillUniqueUsers(yesterdayStart, todayStart);
    const today = await this.backfillUniqueUsers(todayStart, tomorrowStart);
    return yest + today;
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
      minWithdrawal: env.MIN_WITHDRAWAL_STARS,
      payoutsEnabled: PAYOUTS_ENABLED,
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

    // Resolve names. Deleted characters DO stay in the list — their earnings
    // are still owed to the creator and need to remain visible in the per-
    // character breakdown for accounting. We strip the internal
    // `__deleted_<id>` suffix and surface an isDeleted flag so the UI can
    // render them with a muted "(deleted)" label.
    const characterIds = earnings.map((e) => e.characterId);
    const characters = await prisma.character.findMany({
      where: { id: { in: characterIds } },
      select: { id: true, name: true, status: true },
    });
    const charMap = new Map(characters.map((c) => [c.id, c]));

    return earnings.map((e) => {
      const c = charMap.get(e.characterId);
      const isDeleted = c?.status === 'DELETED';
      // Soft-delete renames the row to `<original>__deleted_<id>`; strip it
      // back for display. Fall back to "Deleted character" if the original
      // name was already <50 chars and got fully replaced by the suffix.
      const displayName = c
        ? c.name.replace(/__deleted_[a-z0-9]+$/i, '').trim() || 'Deleted character'
        : 'Unknown';

      return {
        characterId: e.characterId,
        characterName: displayName,
        isDeleted,
        grossRevenue: Number(e._sum.grossRevenue ?? 0),
        aiCosts: Number(e._sum.aiCosts ?? 0),
        infraCosts: Number(e._sum.infraCosts ?? 0),
        netRevenue: Number(e._sum.netRevenue ?? 0),
        creatorShare: Number(e._sum.creatorShare ?? 0),
        messageCount: e._sum.messageCount ?? 0,
        uniqueUsers: e._max.uniqueUsers ?? 0,
      };
    });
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
        // Include status so the UI can label deleted bots without an extra round-trip.
        character: { select: { name: true, status: true } },
      },
    });

    // Strip the internal soft-delete suffix from displayed names.
    for (const e of earnings) {
      if (e.character.status === 'DELETED') {
        e.character.name =
          e.character.name.replace(/__deleted_[a-z0-9]+$/i, '').trim() || 'Deleted character';
      }
    }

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
    if (!PAYOUTS_ENABLED) {
      throw new RevenueError(
        'Payouts are not open yet. Your earnings keep accruing and nothing is lost.',
        'PAYOUTS_UNAVAILABLE',
        503,
      );
    }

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

    // There is no transfer here yet. Marking the transaction COMPLETED and
    // flipping every CreatorEarning to isPaidOut would tell a creator they had
    // been paid when no Stars moved — and the settlement below is a blanket
    // update with no amount bound, so it cannot be undone by inspection.
    if (!PAYOUTS_ENABLED) {
      throw new RevenueError(
        'Payout processing is not implemented — refusing to mark earnings as paid.',
        'PAYOUTS_UNAVAILABLE',
        503,
      );
    }

    try {
      // In production: call Fragment API to transfer Stars
      // await fragmentPayout(transaction.user.telegramId, transaction.starsAmount);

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
