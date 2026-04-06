import { Router, type IRouter, type Request, type Response } from 'express';
import { sendSuccess, sendError, ErrorCodes } from '../../utils/response.js';
import { authenticateJwt, optionalAuth, requireCreator } from '../../middleware/telegramAuth.js';
import { analyticsService } from '../../services/analytics.service.js';
import { prisma } from '../../utils/db.js';
import { createChildLogger } from '../../utils/logger.js';

const logger = createChildLogger('analytics-routes');
const router: IRouter = Router();

// ============================================================================
// CHARACTER ANALYTICS
// ============================================================================

/**
 * GET /api/v1/characters/:id/analytics
 * Get analytics for a specific character.
 * Creator-only: must own the character.
 */
router.get('/characters/:id/analytics', authenticateJwt, async (req: Request<{ id: string }>, res: Response) => {
  try {
    const { id } = req.params;
    const range = String(req.query.range ?? '30d');

    // Parse range
    const daysMap: Record<string, number> = { '24h': 1, '7d': 7, '30d': 30, '90d': 90, 'all': 365 };
    const days = daysMap[range] ?? 30;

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

    const [analytics, realtime, ratingTrend, topUsers] = await Promise.all([
      analyticsService.getCharacterAnalytics(id, days),
      analyticsService.getRealtimeStats(id),
      analyticsService.getRatingTrend(id),
      analyticsService.getTopUsers(id, 10),
    ]);

    sendSuccess(res, { analytics, realtime, ratingTrend, topUsers });
  } catch (error) {
    logger.error({ error }, 'Failed to get character analytics');
    sendError(res, ErrorCodes.INTERNAL_ERROR, 'Failed to get analytics', 500);
  }
});

// ============================================================================
// TOP CHARACTERS
// ============================================================================

/**
 * GET /api/v1/analytics/top
 * Get top characters by metric.
 */
router.get('/analytics/top', optionalAuth, async (req: Request, res: Response) => {
  try {
    const metric = (req.query.metric as string) ?? 'messages';
    const range = String(req.query.range ?? '7d');
    const limit = Math.min(Number(req.query.limit ?? 20), 50);

    const daysMap: Record<string, number> = { '24h': 1, '7d': 7, '30d': 30 };
    const days = daysMap[range] ?? 7;

    const validMetrics = ['messages', 'revenue', 'users', 'rating'] as const;
    const m = validMetrics.includes(metric as typeof validMetrics[number])
      ? (metric as typeof validMetrics[number])
      : 'messages';

    const top = await analyticsService.getTopCharacters(m, days, limit);
    sendSuccess(res, { characters: top, metric: m, range });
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
 * Get aggregated performance across all creator's characters.
 */
router.get('/analytics/creator', authenticateJwt, async (req: Request, res: Response) => {
  try {
    if (!req.user!.isCreator) {
      sendError(res, ErrorCodes.FORBIDDEN, 'Creator access required', 403);
      return;
    }

    const range = String(req.query.range ?? '30d');
    const daysMap: Record<string, number> = { '7d': 7, '30d': 30, '90d': 90 };
    const days = daysMap[range] ?? 30;

    const performance = await analyticsService.getCreatorPerformance(req.user!.id, days);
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
 * Get platform-wide statistics (public subset).
 */
router.get('/analytics/platform', optionalAuth, async (_req: Request, res: Response) => {
  try {
    const stats = await analyticsService.getPlatformStats();
    sendSuccess(res, stats);
  } catch (error) {
    logger.error({ error }, 'Failed to get platform stats');
    sendError(res, ErrorCodes.INTERNAL_ERROR, 'Failed to get platform stats', 500);
  }
});

export default router;
