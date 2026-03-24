import { Router, type IRouter, type Request, type Response } from 'express';
import { z } from 'zod';
import { prisma } from '../../utils/db.js';
import { sendSuccess, sendError, sendPaginated, ErrorCodes } from '../../utils/response.js';
import { validate } from '../../middleware/validate.js';
import { authenticateJwt, optionalAuth, requireCreator } from '../../middleware/telegramAuth.js';
import { characterCache, type CachedCharacter } from '../../services/cache/character.cache.js';
import { createChildLogger } from '../../utils/logger.js';
import { Genre, CharacterStatus, AccessLevel, Visibility, type Prisma } from '@prisma/client';

const logger = createChildLogger('characters-routes');
const router: IRouter = Router();

// Validation schemas
const listQuerySchema = z.object({
  page: z.coerce.number().min(1).default(1),
  limit: z.coerce.number().min(1).max(50).default(20),
  search: z.string().optional(),
  genres: z.string().optional(), // comma-separated
  accessLevel: z.nativeEnum(AccessLevel).optional(),
  hasVoice: z.coerce.boolean().optional(),
  hasPhoto: z.coerce.boolean().optional(),
  isAdult: z.coerce.boolean().optional(),
  sortBy: z.enum(['popular', 'rating', 'newest', 'messages']).default('popular'),
});

const createCharacterSchema = z.object({
  name: z.string().min(2).max(50),
  tagline: z.string().min(10).max(150),
  description: z.string().max(2000).optional(),
  systemPrompt: z.string().min(50).max(4000),
  welcomeMessage: z.string().min(10).max(1000),
  creativity: z.number().min(0).max(1).default(0.7),
  genres: z.array(z.nativeEnum(Genre)).min(1).max(3),
  languages: z.array(z.string().length(2)).min(1).default(['en']),
  isAdult: z.boolean().default(false),
  topicsToAvoid: z.array(z.string()).default([]),
  hasVoice: z.boolean().default(false),
  voiceStyle: z.string().optional(),
  hasPhoto: z.boolean().default(false),
  artStyle: z.string().optional(),
  accessLevel: z.nativeEnum(AccessLevel).default(AccessLevel.FREE),
  visibility: z.nativeEnum(Visibility).default(Visibility.PUBLIC),
});

const updateCharacterSchema = z.object({
  name: z.string().min(2).max(50).optional(),
  tagline: z.string().min(10).max(150).optional(),
  description: z.string().max(2000).optional().nullable(),
  systemPrompt: z.string().min(50).max(4000).optional(),
  welcomeMessage: z.string().min(10).max(1000).optional(),
  creativity: z.number().min(0).max(1).optional(),
  genres: z.array(z.nativeEnum(Genre)).min(1).max(3).optional(),
  languages: z.array(z.string().length(2)).min(1).optional(),
  isAdult: z.boolean().optional(),
  topicsToAvoid: z.array(z.string()).optional(),
  hasVoice: z.boolean().optional(),
  voiceStyle: z.string().optional().nullable(),
  hasPhoto: z.boolean().optional(),
  artStyle: z.string().optional().nullable(),
  accessLevel: z.nativeEnum(AccessLevel).optional(),
  visibility: z.nativeEnum(Visibility).optional(),
});

/**
 * GET /api/v1/characters
 * List public characters with filters
 */
router.get(
  '/',
  optionalAuth,
  validate({ query: listQuerySchema }),
  async (req: Request, res: Response) => {
    try {
      const query = req.query as unknown as z.infer<typeof listQuerySchema>;
      const page = query.page;
      const limit = query.limit;

      // Parse genres
      const genres = query.genres?.split(',').filter((g): g is Genre =>
        Object.values(Genre).includes(g as Genre)
      );

      // Build where clause
      const where: Prisma.CharacterWhereInput = {
        status: CharacterStatus.PUBLISHED,
        visibility: Visibility.PUBLIC,
      };

      // Filter adult content
      if (!req.user?.isAdultEnabled) {
        where.isAdult = false;
      } else if (query.isAdult !== undefined) {
        where.isAdult = query.isAdult;
      }

      if (genres && genres.length > 0) {
        where.genres = { hasSome: genres };
      }

      if (query.accessLevel) {
        where.accessLevel = query.accessLevel;
      }

      if (query.hasVoice !== undefined) {
        where.hasVoice = query.hasVoice;
      }

      if (query.hasPhoto !== undefined) {
        where.hasPhoto = query.hasPhoto;
      }

      if (query.search) {
        where.OR = [
          { name: { contains: query.search, mode: 'insensitive' } },
          { tagline: { contains: query.search, mode: 'insensitive' } },
        ];
      }

      // Build orderBy
      let orderBy: Prisma.CharacterOrderByWithRelationInput | Prisma.CharacterOrderByWithRelationInput[];
      switch (query.sortBy) {
        case 'rating':
          orderBy = { avgRating: 'desc' };
          break;
        case 'newest':
          orderBy = { publishedAt: 'desc' };
          break;
        case 'messages':
          orderBy = { totalMessages: 'desc' };
          break;
        case 'popular':
        default:
          orderBy = [{ totalUsers: 'desc' }, { totalMessages: 'desc' }];
      }

      // Query database
      const [characters, total] = await Promise.all([
        prisma.character.findMany({
          where,
          orderBy,
          skip: (page - 1) * limit,
          take: limit,
          include: {
            creator: {
              select: { username: true },
            },
          },
        }),
        prisma.character.count({ where }),
      ]);

      // Map to response format
      const mapped = characters.map((c) => ({
        id: c.id,
        name: c.name,
        tagline: c.tagline,
        avatarUrl: c.avatarUrl,
        gradientIndex: c.gradientIndex,
        creatorUsername: c.creator.username,
        genres: c.genres,
        languages: c.languages,
        isAdult: c.isAdult,
        hasVoice: c.hasVoice,
        hasPhoto: c.hasPhoto,
        accessLevel: c.accessLevel,
        avgRating: c.avgRating,
        reviewCount: c.reviewCount,
        totalMessages: c.totalMessages,
        totalUsers: c.totalUsers,
      }));

      sendPaginated(res, mapped, { page, limit, total });
    } catch (error) {
      logger.error({ error }, 'Failed to list characters');
      sendError(res, ErrorCodes.INTERNAL_ERROR, 'Failed to list characters', 500);
    }
  }
);

/**
 * GET /api/v1/characters/trending
 * Get trending characters
 */
router.get('/trending', optionalAuth, async (req: Request, res: Response) => {
  try {
    // Try cache first
    let trending = await characterCache.getTrendingCharacters();

    if (!trending) {
      // Query database
      const where: Prisma.CharacterWhereInput = {
        status: CharacterStatus.PUBLISHED,
        visibility: Visibility.PUBLIC,
      };

      if (!req.user?.isAdultEnabled) {
        where.isAdult = false;
      }

      const characters = await prisma.character.findMany({
        where,
        orderBy: [{ totalMessages: 'desc' }, { avgRating: 'desc' }],
        take: 10,
        include: {
          creator: { select: { username: true } },
        },
      });

      trending = characters.map((c): CachedCharacter => ({
        id: c.id,
        name: c.name,
        tagline: c.tagline,
        description: c.description,
        avatarUrl: c.avatarUrl,
        gradientIndex: c.gradientIndex,
        creatorId: c.creatorId,
        creatorUsername: c.creator.username ?? undefined,
        botUsername: c.botUsername,
        genres: c.genres,
        languages: c.languages,
        isAdult: c.isAdult,
        hasVoice: c.hasVoice,
        hasPhoto: c.hasPhoto,
        accessLevel: c.accessLevel,
        status: c.status,
        totalMessages: c.totalMessages,
        totalUsers: c.totalUsers,
        totalFavorites: c.totalFavorites,
        avgRating: c.avgRating,
        reviewCount: c.reviewCount,
        publishedAt: c.publishedAt?.toISOString() ?? null,
      }));

      // Cache result
      await characterCache.setTrendingCharacters(trending);
    }

    sendSuccess(res, { characters: trending });
  } catch (error) {
    logger.error({ error }, 'Failed to get trending characters');
    sendError(res, ErrorCodes.INTERNAL_ERROR, 'Failed to get trending characters', 500);
  }
});

/**
 * POST /api/v1/characters
 * Create a new character (requires creator status)
 */
router.post(
  '/',
  authenticateJwt,
  requireCreator,
  validate({ body: createCharacterSchema }),
  async (req: Request, res: Response) => {
    try {
      if (!req.user) {
        sendError(res, ErrorCodes.UNAUTHORIZED, 'Not authenticated', 401);
        return;
      }

      const data = req.body as z.infer<typeof createCharacterSchema>;

      // Check for duplicate name
      const existing = await prisma.character.findUnique({
        where: {
          creatorId_name: {
            creatorId: req.user.id,
            name: data.name,
          },
        },
      });

      if (existing) {
        sendError(res, ErrorCodes.ALREADY_EXISTS, 'Character with this name already exists', 409);
        return;
      }

      // Create character
      const character = await prisma.character.create({
        data: {
          ...data,
          creatorId: req.user.id,
          status: CharacterStatus.DRAFT,
        },
      });

      // Invalidate creator's character cache
      await characterCache.invalidateCreatorCharacters(req.user.id);

      sendSuccess(res, { character }, 201);
    } catch (error) {
      logger.error({ error }, 'Failed to create character');
      sendError(res, ErrorCodes.INTERNAL_ERROR, 'Failed to create character', 500);
    }
  }
);

/**
 * GET /api/v1/characters/my
 * Get current user's characters (creator only)
 * NOTE: Must be registered BEFORE /:id to avoid being caught by the param route.
 */
router.get('/my', authenticateJwt, requireCreator, async (req: Request, res: Response) => {
  try {
    if (!req.user) {
      sendError(res, ErrorCodes.UNAUTHORIZED, 'Not authenticated', 401);
      return;
    }

    const characters = await prisma.character.findMany({
      where: {
        creatorId: req.user.id,
        status: { not: CharacterStatus.DELETED },
      },
      orderBy: { createdAt: 'desc' },
      include: {
        botInstance: {
          select: { status: true },
        },
      },
    });

    sendSuccess(res, {
      characters: characters.map((c) => ({
        id: c.id,
        name: c.name,
        tagline: c.tagline,
        avatarUrl: c.avatarUrl,
        gradientIndex: c.gradientIndex,
        status: c.status,
        accessLevel: c.accessLevel,
        visibility: c.visibility,
        avgRating: c.avgRating,
        reviewCount: c.reviewCount,
        totalMessages: c.totalMessages,
        totalUsers: c.totalUsers,
        totalRevenue: c.totalRevenue,
        hasVoice: c.hasVoice,
        hasPhoto: c.hasPhoto,
        botStatus: c.botInstance?.status ?? 'OFFLINE',
        createdAt: c.createdAt,
        publishedAt: c.publishedAt,
      })),
    });
  } catch (error) {
    logger.error({ error }, 'Failed to get my characters');
    sendError(res, ErrorCodes.INTERNAL_ERROR, 'Failed to get characters', 500);
  }
});

/**
 * GET /api/v1/characters/:id
 * Get character details
 */
router.get('/:id', optionalAuth, async (req: Request<{ id: string }>, res: Response) => {
  try {
    const { id } = req.params;

    const character = await prisma.character.findUnique({
      where: { id },
      include: {
        creator: {
          select: { id: true, username: true, avatarUrl: true, creatorVerified: true },
        },
        botInstance: {
          select: { status: true, lastHeartbeat: true },
        },
      },
    });

    if (!character || character.status === CharacterStatus.DELETED) {
      sendError(res, ErrorCodes.NOT_FOUND, 'Character not found', 404);
      return;
    }

    const isOwner = req.user?.id === character.creatorId;

    // Non-published characters are only visible to their creator
    if (character.status !== CharacterStatus.PUBLISHED && !isOwner) {
      sendError(res, ErrorCodes.NOT_FOUND, 'Character not found', 404);
      return;
    }

    // Check visibility — PRIVATE characters are creator-only, UNLISTED are accessible by direct link
    if (character.visibility === Visibility.PRIVATE && !isOwner) {
      sendError(res, ErrorCodes.NOT_FOUND, 'Character not found', 404);
      return;
    }

    // Check adult content
    if (character.isAdult && !req.user?.isAdultEnabled) {
      sendError(res, ErrorCodes.FORBIDDEN, 'Adult content access not enabled', 403);
      return;
    }

    // Check if user has favorited
    let isFavorited = false;
    if (req.user) {
      const favorite = await prisma.favorite.findUnique({
        where: {
          userId_characterId: {
            userId: req.user.id,
            characterId: id,
          },
        },
      });
      isFavorited = !!favorite;
    }

    sendSuccess(res, {
      character: {
        id: character.id,
        name: character.name,
        tagline: character.tagline,
        description: character.description,
        avatarUrl: character.avatarUrl,
        gradientIndex: character.gradientIndex,
        creator: character.creator,
        botUsername: character.botUsername,
        welcomeMessage: character.welcomeMessage,
        genres: character.genres,
        languages: character.languages,
        isAdult: character.isAdult,
        hasVoice: character.hasVoice,
        hasPhoto: character.hasPhoto,
        accessLevel: character.accessLevel,
        status: character.status,
        avgRating: character.avgRating,
        reviewCount: character.reviewCount,
        totalMessages: character.totalMessages,
        totalUsers: character.totalUsers,
        totalFavorites: character.totalFavorites,
        publishedAt: character.publishedAt,
        botStatus: character.botInstance?.status ?? 'OFFLINE',
        isFavorited,
      },
    });
  } catch (error) {
    logger.error({ error }, 'Failed to get character');
    sendError(res, ErrorCodes.INTERNAL_ERROR, 'Failed to get character', 500);
  }
});

/**
 * PUT /api/v1/characters/:id
 * Update a character (creator only)
 */
router.put(
  '/:id',
  authenticateJwt,
  requireCreator,
  validate({ body: updateCharacterSchema }),
  async (req: Request<{ id: string }>, res: Response) => {
    try {
      if (!req.user) {
        sendError(res, ErrorCodes.UNAUTHORIZED, 'Not authenticated', 401);
        return;
      }

      const { id } = req.params;
      const data = req.body as z.infer<typeof updateCharacterSchema>;

      // Find character and verify ownership
      const character = await prisma.character.findUnique({ where: { id } });

      if (!character) {
        sendError(res, ErrorCodes.NOT_FOUND, 'Character not found', 404);
        return;
      }

      if (character.creatorId !== req.user.id) {
        sendError(res, ErrorCodes.FORBIDDEN, 'You can only edit your own characters', 403);
        return;
      }

      if (character.status === CharacterStatus.DELETED) {
        sendError(res, ErrorCodes.NOT_FOUND, 'Character not found', 404);
        return;
      }

      // Check name uniqueness if name is being changed
      if (data.name && data.name !== character.name) {
        const existing = await prisma.character.findUnique({
          where: {
            creatorId_name: {
              creatorId: req.user.id,
              name: data.name,
            },
          },
        });

        if (existing) {
          sendError(res, ErrorCodes.ALREADY_EXISTS, 'Character with this name already exists', 409);
          return;
        }
      }

      // If character is published and critical fields change, revert to draft
      const criticalFields = ['systemPrompt', 'isAdult', 'hasVoice', 'hasPhoto'] as const;
      let statusOverride: CharacterStatus | undefined;
      if (character.status === CharacterStatus.PUBLISHED) {
        const hasCriticalChange = criticalFields.some(
          (field) => data[field] !== undefined && data[field] !== (character as Record<string, unknown>)[field]
        );
        if (hasCriticalChange) {
          statusOverride = CharacterStatus.DRAFT;
        }
      }

      const updated = await prisma.character.update({
        where: { id },
        data: {
          ...data,
          ...(statusOverride ? { status: statusOverride } : {}),
        },
      });

      // Invalidate caches
      await Promise.all([
        characterCache.invalidateCharacter(id),
        characterCache.invalidateCreatorCharacters(req.user.id),
        characterCache.invalidateAllLists(),
      ]);

      sendSuccess(res, {
        character: updated,
        ...(statusOverride ? { notice: 'Character reverted to draft due to critical field changes. Please re-publish.' } : {}),
      });
    } catch (error) {
      logger.error({ error }, 'Failed to update character');
      sendError(res, ErrorCodes.INTERNAL_ERROR, 'Failed to update character', 500);
    }
  }
);

/**
 * DELETE /api/v1/characters/:id
 * Soft delete a character (creator only)
 */
router.delete(
  '/:id',
  authenticateJwt,
  requireCreator,
  async (req: Request<{ id: string }>, res: Response) => {
    try {
      if (!req.user) {
        sendError(res, ErrorCodes.UNAUTHORIZED, 'Not authenticated', 401);
        return;
      }

      const { id } = req.params;

      const character = await prisma.character.findUnique({ where: { id } });

      if (!character) {
        sendError(res, ErrorCodes.NOT_FOUND, 'Character not found', 404);
        return;
      }

      if (character.creatorId !== req.user.id) {
        sendError(res, ErrorCodes.FORBIDDEN, 'You can only delete your own characters', 403);
        return;
      }

      if (character.status === CharacterStatus.DELETED) {
        sendError(res, ErrorCodes.NOT_FOUND, 'Character not found', 404);
        return;
      }

      await prisma.character.update({
        where: { id },
        data: { status: CharacterStatus.DELETED },
      });

      // Invalidate caches
      await Promise.all([
        characterCache.invalidateCharacter(id),
        characterCache.invalidateCreatorCharacters(req.user.id),
        characterCache.invalidateAllLists(),
      ]);

      sendSuccess(res, { message: 'Character deleted' });
    } catch (error) {
      logger.error({ error }, 'Failed to delete character');
      sendError(res, ErrorCodes.INTERNAL_ERROR, 'Failed to delete character', 500);
    }
  }
);

/**
 * POST /api/v1/characters/:id/publish
 * Publish a draft or paused character
 */
router.post(
  '/:id/publish',
  authenticateJwt,
  requireCreator,
  async (req: Request<{ id: string }>, res: Response) => {
    try {
      if (!req.user) {
        sendError(res, ErrorCodes.UNAUTHORIZED, 'Not authenticated', 401);
        return;
      }

      const { id } = req.params;

      const character = await prisma.character.findUnique({ where: { id } });

      if (!character) {
        sendError(res, ErrorCodes.NOT_FOUND, 'Character not found', 404);
        return;
      }

      if (character.creatorId !== req.user.id) {
        sendError(res, ErrorCodes.FORBIDDEN, 'You can only publish your own characters', 403);
        return;
      }

      const publishableStatuses: CharacterStatus[] = [CharacterStatus.DRAFT, CharacterStatus.PAUSED];
      if (!publishableStatuses.includes(character.status)) {
        sendError(
          res,
          ErrorCodes.BAD_REQUEST,
          `Cannot publish a character with status "${character.status}". Only DRAFT or PAUSED characters can be published.`,
          400
        );
        return;
      }

      // Validate required fields for publishing
      const missing: string[] = [];
      if (!character.name) missing.push('name');
      if (!character.tagline) missing.push('tagline');
      if (!character.systemPrompt) missing.push('systemPrompt');
      if (!character.welcomeMessage) missing.push('welcomeMessage');
      if (character.genres.length === 0) missing.push('genres');

      if (missing.length > 0) {
        sendError(
          res,
          ErrorCodes.VALIDATION_ERROR,
          `Character is missing required fields: ${missing.join(', ')}`,
          400,
          { missingFields: missing }
        );
        return;
      }

      const updated = await prisma.character.update({
        where: { id },
        data: {
          status: CharacterStatus.PUBLISHED,
          publishedAt: character.publishedAt ?? new Date(),
        },
      });

      // Invalidate caches
      await Promise.all([
        characterCache.invalidateCharacter(id),
        characterCache.invalidateCreatorCharacters(req.user.id),
        characterCache.invalidateAllLists(),
      ]);

      sendSuccess(res, { character: updated });
    } catch (error) {
      logger.error({ error }, 'Failed to publish character');
      sendError(res, ErrorCodes.INTERNAL_ERROR, 'Failed to publish character', 500);
    }
  }
);

/**
 * POST /api/v1/characters/:id/unpublish
 * Take a published character offline (sets to PAUSED)
 */
router.post(
  '/:id/unpublish',
  authenticateJwt,
  requireCreator,
  async (req: Request<{ id: string }>, res: Response) => {
    try {
      if (!req.user) {
        sendError(res, ErrorCodes.UNAUTHORIZED, 'Not authenticated', 401);
        return;
      }

      const { id } = req.params;

      const character = await prisma.character.findUnique({ where: { id } });

      if (!character) {
        sendError(res, ErrorCodes.NOT_FOUND, 'Character not found', 404);
        return;
      }

      if (character.creatorId !== req.user.id) {
        sendError(res, ErrorCodes.FORBIDDEN, 'You can only unpublish your own characters', 403);
        return;
      }

      if (character.status !== CharacterStatus.PUBLISHED) {
        sendError(
          res,
          ErrorCodes.BAD_REQUEST,
          `Cannot unpublish a character with status "${character.status}". Only PUBLISHED characters can be unpublished.`,
          400
        );
        return;
      }

      const updated = await prisma.character.update({
        where: { id },
        data: { status: CharacterStatus.PAUSED },
      });

      // Invalidate caches
      await Promise.all([
        characterCache.invalidateCharacter(id),
        characterCache.invalidateCreatorCharacters(req.user.id),
        characterCache.invalidateAllLists(),
      ]);

      sendSuccess(res, { character: updated });
    } catch (error) {
      logger.error({ error }, 'Failed to unpublish character');
      sendError(res, ErrorCodes.INTERNAL_ERROR, 'Failed to unpublish character', 500);
    }
  }
);

/**
 * POST /api/v1/characters/:id/favorite
 * Toggle favorite status
 */
router.post('/:id/favorite', authenticateJwt, async (req: Request<{ id: string }>, res: Response) => {
  try {
    if (!req.user) {
      sendError(res, ErrorCodes.UNAUTHORIZED, 'Not authenticated', 401);
      return;
    }

    const { id } = req.params;

    // Check character exists
    const character = await prisma.character.findUnique({ where: { id } });
    if (!character || character.status !== CharacterStatus.PUBLISHED) {
      sendError(res, ErrorCodes.NOT_FOUND, 'Character not found', 404);
      return;
    }

    // Check if already favorited
    const existing = await prisma.favorite.findUnique({
      where: {
        userId_characterId: {
          userId: req.user.id,
          characterId: id,
        },
      },
    });

    if (existing) {
      // Remove favorite
      await prisma.favorite.delete({
        where: { id: existing.id },
      });

      // Update character count
      await prisma.character.update({
        where: { id },
        data: { totalFavorites: { decrement: 1 } },
      });

      sendSuccess(res, { favorited: false });
    } else {
      // Add favorite
      await prisma.favorite.create({
        data: {
          userId: req.user.id,
          characterId: id,
        },
      });

      // Update character count
      await prisma.character.update({
        where: { id },
        data: { totalFavorites: { increment: 1 } },
      });

      sendSuccess(res, { favorited: true });
    }

    // Invalidate cache
    await characterCache.invalidateCharacter(id);
  } catch (error) {
    logger.error({ error }, 'Failed to toggle favorite');
    sendError(res, ErrorCodes.INTERNAL_ERROR, 'Failed to update favorite', 500);
  }
});

export default router;
