import { Router, type IRouter, type Request, type Response } from 'express';
import { z } from 'zod';
import { prisma } from '../../utils/db.js';
import { sendSuccess, sendError, sendPaginated, ErrorCodes } from '../../utils/response.js';
import { validate } from '../../middleware/validate.js';
import { authenticateJwt } from '../../middleware/telegramAuth.js';
import { canViewRestricted } from '../../utils/content-gate.js';
import { userService, DAILY_FREE_ENERGY, PLUS_DAILY_ENERGY } from '../../services/user.service.js';
import { energyService } from '../../services/energy.service.js';
import { createChildLogger } from '../../utils/logger.js';
import { parseLimit, parsePage } from '../../utils/pagination.js';
import { sessionService } from '../../services/cache/session.service.js';

const logger = createChildLogger('users-routes');
const router: IRouter = Router();

// All routes require authentication
router.use(authenticateJwt);

// Validation schemas
// restrictedContentEnabled is deliberately absent: it is written only by the age
// declaration route below, so it cannot be set without an answer behind it.
const updateProfileSchema = z.object({
  notificationsEnabled: z.boolean().optional(),
  languageCode: z.string().length(2).optional(),
  creatorBio: z.string().max(500).optional(),
});

const becomeCreatorSchema = z.object({
  bio: z.string().min(10).max(500),
});

// NOTE: express query values are always strings (or arrays). Casting them to
// `{ page?: number; limit?: number }` was a lie that reached Prisma as
// `take: "20"` and 500'd on any explicit ?limit=. Use the parsers in
// utils/pagination.ts instead.

/**
 * GET /api/v1/users/me/profile
 * Get full user profile with computed fields
 */
router.get('/me/profile', async (req: Request, res: Response) => {
  try {
    if (!req.user) {
      sendError(res, ErrorCodes.UNAUTHORIZED, 'Not authenticated', 401);
      return;
    }

    const profile = await userService.getUserProfile(req.user.id);

    if (!profile) {
      sendError(res, ErrorCodes.NOT_FOUND, 'User not found', 404);
      return;
    }

    sendSuccess(res, { profile });
  } catch (error) {
    logger.error({ error }, 'Failed to get profile');
    sendError(res, ErrorCodes.INTERNAL_ERROR, 'Failed to get profile', 500);
  }
});

/**
 * GET /api/v1/users/me/stats
 * Get detailed user statistics
 */
router.get('/me/stats', async (req: Request, res: Response) => {
  try {
    if (!req.user) {
      sendError(res, ErrorCodes.UNAUTHORIZED, 'Not authenticated', 401);
      return;
    }

    const stats = await userService.getUserStats(req.user.id);

    if (!stats) {
      sendError(res, ErrorCodes.NOT_FOUND, 'User not found', 404);
      return;
    }

    sendSuccess(res, { stats });
  } catch (error) {
    logger.error({ error }, 'Failed to get stats');
    sendError(res, ErrorCodes.INTERNAL_ERROR, 'Failed to get stats', 500);
  }
});

/**
 * GET /api/v1/users/me/energy
 * Get current user's global energy balance
 */
router.get('/me/energy', async (req: Request, res: Response) => {
  try {
    if (!req.user) {
      sendError(res, ErrorCodes.UNAUTHORIZED, 'Not authenticated', 401);
      return;
    }

    // Reset energy if needed
    if (userService.shouldResetEnergy(req.user)) {
      await userService.resetDailyEnergy(req.user.id);
    }

    // Recalculate after potential reset
    const dailyEnergyRemaining = userService.calculateDailyEnergyRemaining(req.user);
    const dailyLimit = req.user.isPlus ? PLUS_DAILY_ENERGY : DAILY_FREE_ENERGY;

    sendSuccess(res, {
      energy: {
        available: dailyEnergyRemaining + req.user.bonusEnergy,
        daily: {
          used: req.user.dailyEnergyUsed,
          limit: dailyLimit,
          remaining: dailyEnergyRemaining,
        },
        bonus: req.user.bonusEnergy,
        resetsAt: req.user.energyResetAt,
        isPlus: req.user.isPlus,
      },
    });
  } catch (error) {
    logger.error({ error }, 'Failed to get energy');
    sendError(res, ErrorCodes.INTERNAL_ERROR, 'Failed to get energy balance', 500);
  }
});

/**
 * GET /api/v1/users/me/energy/:characterId
 * Get energy balance for a specific character
 */
router.get('/me/energy/:characterId', async (req: Request<{ characterId: string }>, res: Response) => {
  try {
    if (!req.user) {
      sendError(res, ErrorCodes.UNAUTHORIZED, 'Not authenticated', 401);
      return;
    }

    const { characterId } = req.params;

    // Verify character exists
    const character = await prisma.character.findUnique({
      where: { id: characterId },
      select: { id: true, name: true },
    });

    if (!character) {
      sendError(res, ErrorCodes.NOT_FOUND, 'Character not found', 404);
      return;
    }

    const balance = await energyService.getEnergyBalance(req.user.id, characterId);

    if (!balance) {
      sendError(res, ErrorCodes.NOT_FOUND, 'Energy balance not found', 404);
      return;
    }

    sendSuccess(res, {
      energy: {
        characterId,
        characterName: character.name,
        characterEnergy: balance.characterEnergy,
        dailyEnergyRemaining: balance.dailyEnergyRemaining,
        bonusEnergy: balance.bonusEnergy,
        totalAvailable: balance.totalAvailable,
        canSendMessage: balance.canSendMessage,
      },
    });
  } catch (error) {
    logger.error({ error }, 'Failed to get character energy');
    sendError(res, ErrorCodes.INTERNAL_ERROR, 'Failed to get energy balance', 500);
  }
});

/**
 * GET /api/v1/users/me/energy-all
 * Get all character energy balances for current user
 */
router.get('/me/energy-all', async (req: Request, res: Response) => {
  try {
    if (!req.user) {
      sendError(res, ErrorCodes.UNAUTHORIZED, 'Not authenticated', 401);
      return;
    }

    const characterEnergies = await energyService.getAllCharacterEnergies(req.user.id);
    const dailyEnergyRemaining = userService.calculateDailyEnergyRemaining(req.user);
    const dailyLimit = req.user.isPlus ? PLUS_DAILY_ENERGY : DAILY_FREE_ENERGY;

    sendSuccess(res, {
      global: {
        daily: {
          used: req.user.dailyEnergyUsed,
          limit: dailyLimit,
          remaining: dailyEnergyRemaining,
        },
        bonus: req.user.bonusEnergy,
        resetsAt: req.user.energyResetAt,
      },
      characters: characterEnergies,
    });
  } catch (error) {
    logger.error({ error }, 'Failed to get all energies');
    sendError(res, ErrorCodes.INTERNAL_ERROR, 'Failed to get energy balances', 500);
  }
});

/**
 * PUT /api/v1/users/me
 * Update current user's profile
 */
router.put(
  '/me',
  validate({ body: updateProfileSchema }),
  async (req: Request, res: Response) => {
    try {
      if (!req.user) {
        sendError(res, ErrorCodes.UNAUTHORIZED, 'Not authenticated', 401);
        return;
      }

      const updates = req.body as z.infer<typeof updateProfileSchema>;

      const user = await userService.updateProfile(req.user.id, updates);

      sendSuccess(res, {
        user: {
          id: user.id,
          username: user.username,
          firstName: user.firstName,
          lastName: user.lastName,
          avatarUrl: user.avatarUrl,
          languageCode: user.languageCode,
          isPlus: user.isPlus,
          isCreator: user.isCreator,
          restrictedContentEnabled: user.restrictedContentEnabled,
          creatorBio: user.creatorBio,
        },
      });
    } catch (error) {
      logger.error({ error }, 'Failed to update profile');
      sendError(res, ErrorCodes.INTERNAL_ERROR, 'Failed to update profile', 500);
    }
  }
);

const ageDeclarationSchema = z.object({
  isAgeRestricted: z.boolean(),
});

/**
 * POST /api/v1/users/me/age-declaration
 *
 * Records the user's answer to "are you 18 or older". Replaces
 * /restricted-content/enable and /disable, which took no body at all and so let a
 * client switch the flag on without anyone being asked anything.
 *
 * z.boolean(), not z.literal(true): "no" is an answer and has to be
 * recordable, otherwise the app asks again on every launch.
 */
router.post('/me/age-declaration', validate({ body: ageDeclarationSchema }), async (req: Request, res: Response) => {
  try {
    if (!req.user) {
      sendError(res, ErrorCodes.UNAUTHORIZED, 'Not authenticated', 401);
      return;
    }

    const { isAgeRestricted } = req.body as { isAgeRestricted: boolean };
    const user = await userService.recordAgeDeclaration(req.user.id, isAgeRestricted);

    sendSuccess(res, {
      restrictedContentEnabled: user.restrictedContentEnabled,
      ageDeclaredAt: user.ageDeclaredAt,
    });
  } catch (error) {
    logger.error({ error }, 'Failed to record age declaration');
    sendError(res, ErrorCodes.INTERNAL_ERROR, 'Failed to record age declaration', 500);
  }
});

/**
 * GET /api/v1/users/me/favorites
 * Get user's favorite characters with pagination
 */
router.get('/me/favorites', async (req: Request, res: Response) => {
  try {
    if (!req.user) {
      sendError(res, ErrorCodes.UNAUTHORIZED, 'Not authenticated', 401);
      return;
    }

    const page = parsePage(req.query.page);
    const limit = parseLimit(req.query.limit, { def: 20, max: 100 });

    const result = await userService.getUserFavorites(req.user.id, page, limit, canViewRestricted(req.user));

    sendPaginated(res, result.favorites, {
      page: result.page,
      limit: result.limit,
      total: result.total,
    });
  } catch (error) {
    logger.error({ error }, 'Failed to get favorites');
    sendError(res, ErrorCodes.INTERNAL_ERROR, 'Failed to get favorites', 500);
  }
});

/**
 * GET /api/v1/users/me/transactions
 * Get user's transaction history
 */
router.get('/me/transactions', async (req: Request, res: Response) => {
  try {
    if (!req.user) {
      sendError(res, ErrorCodes.UNAUTHORIZED, 'Not authenticated', 401);
      return;
    }

    const page = parsePage(req.query.page);
    const limit = parseLimit(req.query.limit, { def: 20, max: 100 });
    const skip = (page - 1) * limit;

    const [transactions, total] = await Promise.all([
      prisma.starTransaction.findMany({
        where: { userId: req.user.id },
        orderBy: { createdAt: 'desc' },
        take: limit,
        skip,
      }),
      prisma.starTransaction.count({
        where: { userId: req.user.id },
      }),
    ]);

    // Get character names for transactions with characterId
    const characterIds = transactions
      .map((t) => t.characterId)
      .filter((id): id is string => id !== null);

    const characters = characterIds.length > 0
      ? await prisma.character.findMany({
          where: { id: { in: characterIds } },
          select: { id: true, name: true },
        })
      : [];

    const characterMap = new Map(characters.map((c) => [c.id, c.name]));

    sendPaginated(
      res,
      transactions.map((t) => ({
        id: t.id,
        type: t.type,
        status: t.status,
        starsAmount: t.starsAmount,
        energyAmount: t.energyAmount,
        characterId: t.characterId,
        characterName: t.characterId ? characterMap.get(t.characterId) ?? null : null,
        createdAt: t.createdAt,
        completedAt: t.completedAt,
      })),
      { page, limit, total }
    );
  } catch (error) {
    logger.error({ error }, 'Failed to get transactions');
    sendError(res, ErrorCodes.INTERNAL_ERROR, 'Failed to get transactions', 500);
  }
});

/**
 * POST /api/v1/users/me/become-creator
 * Apply for creator status
 */
router.post(
  '/me/become-creator',
  validate({ body: becomeCreatorSchema }),
  async (req: Request, res: Response) => {
    try {
      if (!req.user) {
        sendError(res, ErrorCodes.UNAUTHORIZED, 'Not authenticated', 401);
        return;
      }

      if (req.user.isCreator) {
        sendError(res, ErrorCodes.CONFLICT, 'Already a creator', 409);
        return;
      }

      const { bio } = req.body as z.infer<typeof becomeCreatorSchema>;

      const user = await userService.applyForCreator(req.user.id, bio);

      sendSuccess(res, {
        message: 'Creator status granted',
        user: {
          isCreator: user.isCreator,
          creatorVerified: user.creatorVerified,
          creatorBio: user.creatorBio,
        },
      });
    } catch (error) {
      logger.error({ error }, 'Failed to become creator');
      sendError(res, ErrorCodes.INTERNAL_ERROR, 'Failed to become creator', 500);
    }
  }
);

/**
 * GET /api/v1/users/me/energy-prices
 * Get energy purchase price tiers
 */
router.get('/me/energy-prices', async (_req: Request, res: Response) => {
  try {
    const tiers = energyService.getEnergyPriceTiers();

    sendSuccess(res, { tiers });
  } catch (error) {
    logger.error({ error }, 'Failed to get energy prices');
    sendError(res, ErrorCodes.INTERNAL_ERROR, 'Failed to get energy prices', 500);
  }
});

/**
 * GET /api/v1/users/me/history
 * Get interaction history (characters the user has chatted with).
 */
router.get('/me/history', async (req: Request, res: Response) => {
  try {
    const page = parsePage(req.query.page);
    const limit = parseLimit(req.query.limit, { def: 20, max: 50 });
    const skip = (page - 1) * limit;

    // Get distinct characters the user has interacted with, ordered by most recent
    const interactions = await prisma.message.findMany({
      where: { userId: req.user!.id, isFromUser: true },
      select: { characterId: true, createdAt: true },
      orderBy: { createdAt: 'desc' },
      distinct: ['characterId'],
      skip,
      take: limit,
    });

    const characterIds = interactions.map((i) => i.characterId);
    const characters = await prisma.character.findMany({
      where: { id: { in: characterIds } },
      select: {
        id: true,
        name: true,
        tagline: true,
        avatarUrl: true,
        thumbnailUrl: true,
        gradientIndex: true,
        botUsername: true,
        isAgeRestricted: true,
      },
    });

    // Get message counts per character
    const msgCounts = await prisma.message.groupBy({
      by: ['characterId'],
      where: { userId: req.user!.id, isFromUser: true, characterId: { in: characterIds } },
      _count: true,
    });
    const countMap = new Map(msgCounts.map((m) => [m.characterId, m._count]));
    const charMap = new Map(characters.map((c) => [c.id, c]));

    const viewerCanViewRestricted = canViewRestricted(req.user);
    const history = interactions.map((i) => {
      const char = charMap.get(i.characterId);
      // Someone who answered "under 18" can still have 18+ characters in their
      // history from before they answered.
      const locked = !!char?.isAgeRestricted && !viewerCanViewRestricted;
      return {
        characterId: i.characterId,
        characterName: char?.name ?? 'Unknown',
        tagline: char?.tagline ?? '',
        avatarUrl: locked ? null : char?.avatarUrl ?? null,
        thumbnailUrl: locked ? null : char?.thumbnailUrl ?? null,
        restrictedLocked: locked,
        gradientIndex: char?.gradientIndex ?? 0,
        botUsername: char?.botUsername ?? null,
        messageCount: countMap.get(i.characterId) ?? 0,
        lastInteraction: i.createdAt,
      };
    });

    sendSuccess(res, { history });
  } catch (error) {
    logger.error({ error }, 'Failed to get interaction history');
    sendError(res, ErrorCodes.INTERNAL_ERROR, 'Failed to get history', 500);
  }
});

/**
 * DELETE /api/v1/users/me
 * Delete user account (GDPR compliance).
 */
router.delete('/me', async (req: Request, res: Response) => {
  try {
    const userId = req.user!.id;

    // StarTransaction and CreatorEarning are onDelete: Restrict — they are the
    // payment and payout record, and cascading them away with the account was
    // destroying financial history a hard delete can never justify.
    //
    // So: anonymise instead of deleting when money is attached. Everything
    // personal goes; the ledger rows keep their foreign key.
    const [payments, earnings] = await Promise.all([
      prisma.starTransaction.count({ where: { userId } }),
      prisma.creatorEarning.count({ where: { creatorId: userId } }),
    ]);

    if (payments > 0 || earnings > 0) {
      await prisma.user.update({
        where: { id: userId },
        data: {
          firstName: 'Deleted user',
          lastName: null,
          username: null,
          avatarUrl: null,
          isBanned: true,
          banReason: 'Account deleted by user',
          notificationsEnabled: false,
          // An age declaration is personal data about a person; it must not
          // survive their deletion. Clearing the flag with it keeps the pair
          // coherent for the row that stays behind.
          ageDeclaredAt: null,
          restrictedContentEnabled: false,
        },
      });

      await sessionService.invalidateAllUserSessions(userId);

      logger.info({ userId, payments, earnings }, 'User account anonymised (financial history retained)');
      sendSuccess(res, { deleted: true, anonymised: true });
      return;
    }

    await prisma.user.delete({ where: { id: userId } });

    logger.info({ userId }, 'User account deleted');
    sendSuccess(res, { deleted: true, anonymised: false });
  } catch (error) {
    logger.error({ error }, 'Failed to delete account');
    sendError(res, ErrorCodes.INTERNAL_ERROR, 'Failed to delete account', 500);
  }
});

export default router;
