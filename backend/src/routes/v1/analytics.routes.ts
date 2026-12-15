import { Router, type IRouter, type Request, type Response } from 'express';
import { canViewRestricted } from '../../utils/content-gate.js';
import { sendSuccess, sendError, ErrorCodes } from '../../utils/response.js';
import { authenticateJwt, optionalAuth } from '../../middleware/telegramAuth.js';
import { analyticsService } from '../../services/analytics.service.js';
import { prisma } from '../../utils/db.js';
import { createChildLogger } from '../../utils/logger.js';
import { parseLimit } from '../../utils/pagination.js';

const logger = createChildLogger('analytics-routes');
const router: IRouter = Router();

// Helper to parse time range strings to day counts
const parseDays = (range: string, defaults: Record<string, number> = {}): number => {
  const map: Record<string, number> = { '24h': 1, '7d': 7, '30d': 30, '90d': 90, 'all': 365, ...defaults };
  return map[range] ?? 30;
};

// ============================================================================
// CHARACTER ANALYTICS (creator-only)
// ============================================================================

/**
 * GET /api/v1/characters/:id/analytics
 * Get analytics for a specific character.
 */
router.get('/characters/:id/analytics', authenticateJwt, async (req: Request<{ id: string }>, res: Response) => {
  try {
    const { id } = req.params;
    const days = parseDays(String(req.query.range ?? '30d'));

    // Verify ownership
    const character = await prisma.character.findUnique({
      where: { id },
      select: { creatorId: true },
    });
    if (!character) {
      sendError(res, ErrorCodes.NOT_FOUND, 'Character not found', 404);
      return;
    }
    if (character.creatorId !== req.user!.id) {
      sendError(res, ErrorCodes.FORBIDDEN, 'Not your character', 403);
      return;
    }

    const [analytics, realtime, ratingTrend, topUsers, growth, recentActivity] = await Promise.all([
      analyticsService.getCharacterAnalytics(id, days),
      analyticsService.getRealtimeStats(id),
      analyticsService.getRatingTrend(id),
      analyticsService.getTopUsers(id, 10),
      analyticsService.getGrowthComparison(id, days),
      analyticsService.getRecentActivity(id, 15),
    ]);

    sendSuccess(res, { analytics, realtime, ratingTrend, topUsers, growth, recentActivity });
  } catch (error) {
    logger.error({ error }, 'Failed to get character analytics');
    sendError(res, ErrorCodes.INTERNAL_ERROR, 'Failed to get analytics', 500);
  }
});

/**
 * GET /api/v1/characters/:id/analytics/activity
 * Get recent activity feed for a character.
 */
router.get('/characters/:id/analytics/activity', authenticateJwt, async (req: Request<{ id: string }>, res: Response) => {
  try {
    const { id } = req.params;
    const limit = parseLimit(req.query.limit, { def: 30, max: 50 });

    const character = await prisma.character.findUnique({
      where: { id },
      select: { creatorId: true },
    });
    if (!character) {
      sendError(res, ErrorCodes.NOT_FOUND, 'Character not found', 404);
      return;
    }
    if (character.creatorId !== req.user!.id) {
      sendError(res, ErrorCodes.FORBIDDEN, 'Not your character', 403);
      return;
    }

    const activity = await analyticsService.getRecentActivity(id, limit);
    sendSuccess(res, { characterId: id, activity });
  } catch (error) {
    logger.error({ error }, 'Failed to get activity feed');
    sendError(res, ErrorCodes.INTERNAL_ERROR, 'Failed to get activity feed', 500);
  }
});

/**
 * GET /api/v1/characters/:id/analytics/hourly
 * Get hourly message/user breakdown for today (or a specific date).
 */
router.get('/characters/:id/analytics/hourly', authenticateJwt, async (req: Request<{ id: string }>, res: Response) => {
  try {
    const { id } = req.params;

    // Verify ownership
    const character = await prisma.character.findUnique({
      where: { id },
      select: { creatorId: true },
    });
    if (!character) {
      sendError(res, ErrorCodes.NOT_FOUND, 'Character not found', 404);
      return;
    }
    if (character.creatorId !== req.user!.id) {
      sendError(res, ErrorCodes.FORBIDDEN, 'Not your character', 403);
      return;
    }

    const dateParam = req.query.date ? new Date(String(req.query.date)) : undefined;
    const hourly = await analyticsService.getHourlyBreakdown(id, dateParam);
    sendSuccess(res, { characterId: id, hours: hourly });
  } catch (error) {
    logger.error({ error }, 'Failed to get hourly analytics');
    sendError(res, ErrorCodes.INTERNAL_ERROR, 'Failed to get hourly analytics', 500);
  }
});

/**
 * GET /api/v1/characters/:id/analytics/monthly
 * Get monthly aggregated analytics for a character.
 */
router.get('/characters/:id/analytics/monthly', authenticateJwt, async (req: Request<{ id: string }>, res: Response) => {
  try {
    const { id } = req.params;
    const months = parseLimit(req.query.months, { def: 12, max: 24 });

    // Verify ownership
    const character = await prisma.character.findUnique({
      where: { id },
      select: { creatorId: true },
    });
    if (!character) {
      sendError(res, ErrorCodes.NOT_FOUND, 'Character not found', 404);
      return;
    }
    if (character.creatorId !== req.user!.id) {
      sendError(res, ErrorCodes.FORBIDDEN, 'Not your character', 403);
      return;
    }

    const monthly = await analyticsService.getMonthlyAggregation(id, months);
    sendSuccess(res, { characterId: id, months: monthly });
  } catch (error) {
    logger.error({ error }, 'Failed to get monthly analytics');
    sendError(res, ErrorCodes.INTERNAL_ERROR, 'Failed to get monthly analytics', 500);
  }
});

// ============================================================================
// TOP CHARACTERS
// ============================================================================

/**
 * GET /api/v1/analytics/top
 * Get top characters by metric (cached).
 */
router.get('/analytics/top', optionalAuth, async (req: Request, res: Response) => {
  try {
    const metric = (req.query.metric as string) ?? 'messages';
    const range = String(req.query.range ?? '7d');
    const limit = parseLimit(req.query.limit, { def: 20, max: 50 });

    const daysMap: Record<string, number> = { '24h': 1, '7d': 7, '30d': 30 };
    const days = daysMap[range] ?? 7;

    const validMetrics = ['messages', 'revenue', 'users', 'rating'] as const;
    const m = validMetrics.includes(metric as typeof validMetrics[number])
      ? (metric as typeof validMetrics[number])
      : 'messages';

    const top = await analyticsService.getCachedTopCharacters(m, days, limit);

    // Masked in the route, not the service: getCachedTopCharacters sits behind
    // one global 15-minute key, so filtering inside it would cache a gated
    // view for every caller.
    const viewerCanViewRestricted = canViewRestricted(req.user);
    sendSuccess(res, {
      characters: top.map((c) => ({
        ...c,
        avatarUrl: c.isAgeRestricted && !viewerCanViewRestricted ? null : c.avatarUrl,
        restrictedLocked: c.isAgeRestricted && !viewerCanViewRestricted,
      })),
      metric: m,
      range,
    });
  } catch (error) {
    logger.error({ error }, 'Failed to get top characters');
    sendError(res, ErrorCodes.INTERNAL_ERROR, 'Failed to get top characters', 500);
  }
});

// ============================================================================
// CREATOR PERFORMANCE
// ============================================================================

/**
 * GET /api/v1/analytics/creator
 * Get aggregated performance across all creator's characters (cached).
 */
router.get('/analytics/creator', authenticateJwt, async (req: Request, res: Response) => {
  try {
    const range = String(req.query.range ?? '30d');
    const daysMap: Record<string, number> = { '7d': 7, '30d': 30, '90d': 90 };
    const days = daysMap[range] ?? 30;

    const performance = await analyticsService.getCachedCreatorPerformance(req.user!.id, days);
    sendSuccess(res, performance);
  } catch (error) {
    logger.error({ error }, 'Failed to get creator performance');
    sendError(res, ErrorCodes.INTERNAL_ERROR, 'Failed to get creator performance', 500);
  }
});

// ============================================================================
// PLATFORM STATS
// ============================================================================

/**
 * GET /api/v1/analytics/platform
 * Get platform-wide statistics (cached).
 */
router.get('/analytics/platform', optionalAuth, async (_req: Request, res: Response) => {
  try {
    const stats = await analyticsService.getCachedPlatformStats();
    sendSuccess(res, stats);
  } catch (error) {
    logger.error({ error }, 'Failed to get platform stats');
    sendError(res, ErrorCodes.INTERNAL_ERROR, 'Failed to get platform stats', 500);
  }
});

/**
 * GET /api/v1/analytics/platform/growth
 * Get platform-wide growth comparison.
 */
router.get('/analytics/platform/growth', optionalAuth, async (req: Request, res: Response) => {
  try {
    const range = String(req.query.range ?? '7d');
    const daysMap: Record<string, number> = { '7d': 7, '30d': 30 };
    const days = daysMap[range] ?? 7;

    const growth = await analyticsService.getPlatformGrowth(days);
    sendSuccess(res, growth);
  } catch (error) {
    logger.error({ error }, 'Failed to get platform growth');
    sendError(res, ErrorCodes.INTERNAL_ERROR, 'Failed to get platform growth', 500);
  }
});

export default router;
