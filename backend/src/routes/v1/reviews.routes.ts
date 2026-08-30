import { Router, type IRouter, type Request, type Response } from 'express';
import { z } from 'zod';
import { prisma } from '../../utils/db.js';
import { sendSuccess, sendError, ErrorCodes } from '../../utils/response.js';
import { validate } from '../../middleware/validate.js';
import { authenticateJwt, optionalAuth } from '../../middleware/telegramAuth.js';
import { createChildLogger } from '../../utils/logger.js';
import { characterCache } from '../../services/cache/character.cache.js';
import { parseLimit, parsePage } from '../../utils/pagination.js';

const logger = createChildLogger('reviews-routes');
const router: IRouter = Router();

// ============================================================================
// VALIDATION
// ============================================================================

const submitReviewSchema = {
  body: z.object({
    rating: z.number().int().min(1).max(5),
    text: z.string().max(2000).optional(),
  }),
};

const editReviewSchema = {
  body: z.object({
    rating: z.number().int().min(1).max(5).optional(),
    text: z.string().max(2000).optional(),
  }),
};

// ============================================================================
// HELPERS
// ============================================================================

async function recalculateRating(characterId: string): Promise<void> {
  const agg = await prisma.review.aggregate({
    where: { characterId, isHidden: false },
    _avg: { rating: true },
    _count: true,
  });

  await prisma.character.update({
    where: { id: characterId },
    data: {
      avgRating: agg._avg.rating ?? 0,
      reviewCount: agg._count,
    },
  });

  // Bust caches so trending / catalog / detail reflect the new rating immediately
  await Promise.all([
    characterCache.invalidateCharacter(characterId),
    characterCache.invalidateAllLists(),
  ]);
}

function formatReview(review: {
  id: string;
  rating: number;
  text: string | null;
  helpfulCount: number;
  createdAt: Date;
  updatedAt: Date;
  user: { id: string; username: string | null; firstName: string; avatarUrl: string | null };
  votes?: { isHelpful: boolean }[];
}): {
  id: string;
  rating: number;
  text: string | null;
  helpfulCount: number;
  createdAt: Date;
  updatedAt: Date;
  user: { id: string; username: string | null; firstName: string; avatarUrl: string | null };
  userVote: boolean | null;
} {
  return {
    id: review.id,
    rating: review.rating,
    text: review.text,
    helpfulCount: review.helpfulCount,
    createdAt: review.createdAt,
    updatedAt: review.updatedAt,
    user: {
      id: review.user.id,
      username: review.user.username,
      firstName: review.user.firstName,
      avatarUrl: review.user.avatarUrl,
    },
    userVote: review.votes?.[0]?.isHelpful ?? null,
  };
}

// ============================================================================
// ENDPOINTS
// ============================================================================

/**
 * POST /api/v1/characters/:id/reviews
 * Submit a review for a character.
 */
router.post(
  '/characters/:id/reviews',
  authenticateJwt,
  validate(submitReviewSchema),
  async (req: Request<{ id: string }>, res: Response) => {
    try {
      const characterId = req.params.id;
      const userId = req.user!.id;
      const { rating, text } = req.body;

      // Check character exists and is published
      const character = await prisma.character.findUnique({
        where: { id: characterId },
        select: { id: true, status: true, creatorId: true },
      });
      if (!character || character.status !== 'PUBLISHED') {
        sendError(res, ErrorCodes.NOT_FOUND, 'Character not found', 404);
        return;
      }

      // Can't review your own character
      if (character.creatorId === userId) {
        sendError(res, ErrorCodes.VALIDATION_ERROR, "You can't review your own character", 400);
        return;
      }

      // Check for existing review (one per user per character)
      const existing = await prisma.review.findUnique({
        where: { userId_characterId: { userId, characterId } },
      });
      if (existing) {
        sendError(res, ErrorCodes.VALIDATION_ERROR, 'You already reviewed this character. Use edit instead.', 400);
        return;
      }

      const review = await prisma.review.create({
        data: { userId, characterId, rating, text: text ?? null },
        include: {
          user: { select: { id: true, username: true, firstName: true, avatarUrl: true } },
        },
      });

      await recalculateRating(characterId);

      sendSuccess(res, { review: formatReview(review) }, 201);
    } catch (error) {
      logger.error({ error }, 'Failed to submit review');
      sendError(res, ErrorCodes.INTERNAL_ERROR, 'Failed to submit review', 500);
    }
  },
);

/**
 * GET /api/v1/characters/:id/reviews
 * List reviews for a character with pagination.
 */
router.get(
  '/characters/:id/reviews',
  optionalAuth,
  async (req: Request<{ id: string }>, res: Response) => {
    try {
      const characterId = req.params.id;
      const page = parsePage(req.query.page);
      const limit = parseLimit(req.query.limit, { def: 20, max: 50 });
      const sort = (req.query.sort as string) ?? 'newest';

      const orderBy =
        sort === 'helpful' ? { helpfulCount: 'desc' as const } :
        sort === 'rating_high' ? { rating: 'desc' as const } :
        sort === 'rating_low' ? { rating: 'asc' as const } :
        { createdAt: 'desc' as const };

      const where = { characterId, isHidden: false };
      const skip = (page - 1) * limit;

      const [reviews, total] = await Promise.all([
        prisma.review.findMany({
          where,
          orderBy,
          skip,
          take: limit,
          include: {
            user: { select: { id: true, username: true, firstName: true, avatarUrl: true } },
            ...(req.user ? {
              votes: { where: { userId: req.user.id }, take: 1 },
            } : {}),
          },
        }),
        prisma.review.count({ where }),
      ]);

      // Rating distribution
      const distribution = await prisma.review.groupBy({
        by: ['rating'],
        where,
        _count: true,
      });
      const ratingDist: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
      for (const d of distribution) ratingDist[d.rating] = d._count;

      const formatted = reviews.map((r) => formatReview(r as Parameters<typeof formatReview>[0]));
      const hasMore = page * limit < total;

      sendSuccess(res, {
        reviews: formatted,
        ratingDistribution: ratingDist,
        pagination: { page, limit, total, hasMore },
      });
    } catch (error) {
      logger.error({ error }, 'Failed to list reviews');
      sendError(res, ErrorCodes.INTERNAL_ERROR, 'Failed to list reviews', 500);
    }
  },
);

/**
 * PUT /api/v1/reviews/:id
 * Edit your own review.
 */
router.put(
  '/reviews/:id',
  authenticateJwt,
  validate(editReviewSchema),
  async (req: Request<{ id: string }>, res: Response) => {
    try {
      const reviewId = req.params.id;
      const userId = req.user!.id;
      const { rating, text } = req.body;

      const review = await prisma.review.findUnique({
        where: { id: reviewId },
        select: { id: true, userId: true, characterId: true },
      });

      if (!review) {
        sendError(res, ErrorCodes.NOT_FOUND, 'Review not found', 404);
        return;
      }
      if (review.userId !== userId) {
        sendError(res, ErrorCodes.FORBIDDEN, 'Not your review', 403);
        return;
      }

      const updated = await prisma.review.update({
        where: { id: reviewId },
        data: {
          ...(rating !== undefined ? { rating } : {}),
          ...(text !== undefined ? { text } : {}),
        },
        include: {
          user: { select: { id: true, username: true, firstName: true, avatarUrl: true } },
        },
      });

      if (rating !== undefined) {
        await recalculateRating(review.characterId);
      }

      sendSuccess(res, { review: formatReview(updated) });
    } catch (error) {
      logger.error({ error }, 'Failed to edit review');
      sendError(res, ErrorCodes.INTERNAL_ERROR, 'Failed to edit review', 500);
    }
  },
);

/**
 * DELETE /api/v1/reviews/:id
 * Delete your own review.
 */
router.delete(
  '/reviews/:id',
  authenticateJwt,
  async (req: Request<{ id: string }>, res: Response) => {
    try {
      const reviewId = req.params.id;
      const userId = req.user!.id;

      const review = await prisma.review.findUnique({
        where: { id: reviewId },
        select: { id: true, userId: true, characterId: true },
      });

      if (!review) {
        sendError(res, ErrorCodes.NOT_FOUND, 'Review not found', 404);
        return;
      }
      if (review.userId !== userId) {
        sendError(res, ErrorCodes.FORBIDDEN, 'Not your review', 403);
        return;
      }

      await prisma.review.delete({ where: { id: reviewId } });
      await recalculateRating(review.characterId);

      sendSuccess(res, { deleted: true });
    } catch (error) {
      logger.error({ error }, 'Failed to delete review');
      sendError(res, ErrorCodes.INTERNAL_ERROR, 'Failed to delete review', 500);
    }
  },
);

/**
 * POST /api/v1/reviews/:id/helpful
 * Vote a review as helpful or not.
 */
router.post(
  '/reviews/:id/helpful',
  authenticateJwt,
  async (req: Request<{ id: string }>, res: Response) => {
    try {
      const reviewId = req.params.id;
      const userId = req.user!.id;
      const isHelpful = req.body.helpful !== false; // default true

      const review = await prisma.review.findUnique({
        where: { id: reviewId },
        select: { id: true, userId: true },
      });

      if (!review) {
        sendError(res, ErrorCodes.NOT_FOUND, 'Review not found', 404);
        return;
      }

      // Can't vote on your own review
      if (review.userId === userId) {
        sendError(res, ErrorCodes.VALIDATION_ERROR, "You can't vote on your own review", 400);
        return;
      }

      // Check existing vote
      const existing = await prisma.reviewVote.findUnique({
        where: { userId_reviewId: { userId, reviewId } },
      });

      if (existing) {
        if (existing.isHelpful === isHelpful) {
          // Remove vote (toggle off)
          await prisma.reviewVote.delete({ where: { id: existing.id } });
          await prisma.review.update({
            where: { id: reviewId },
            data: { helpfulCount: { increment: isHelpful ? -1 : 0 } },
          });
          sendSuccess(res, { voted: null });
          return;
        }
        // Change vote direction
        await prisma.reviewVote.update({
          where: { id: existing.id },
          data: { isHelpful },
        });
        await prisma.review.update({
          where: { id: reviewId },
          data: { helpfulCount: { increment: isHelpful ? 1 : -1 } },
        });
      } else {
        // New vote
        await prisma.reviewVote.create({
          data: { userId, reviewId, isHelpful },
        });
        if (isHelpful) {
          await prisma.review.update({
            where: { id: reviewId },
            data: { helpfulCount: { increment: 1 } },
          });
        }
      }

      sendSuccess(res, { voted: isHelpful });
    } catch (error) {
      logger.error({ error }, 'Failed to vote on review');
      sendError(res, ErrorCodes.INTERNAL_ERROR, 'Failed to vote', 500);
    }
  },
);

export default router;
