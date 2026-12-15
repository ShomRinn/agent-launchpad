import { Router, type IRouter, type Request, type Response } from 'express';
import { z } from 'zod';
import multer from 'multer';
import { prisma } from '../../utils/db.js';
import { canViewRestricted, maskRestricted } from '../../utils/content-gate.js';
import { sendSuccess, sendError, sendPaginated, ErrorCodes } from '../../utils/response.js';
import { validate } from '../../middleware/validate.js';
import { authenticateJwt, optionalAuth, requireCreator } from '../../middleware/telegramAuth.js';
import { characterCache, type CachedCharacter } from '../../services/cache/character.cache.js';
import { createChildLogger } from '../../utils/logger.js';
import { Genre, CharacterStatus, AccessLevel, Visibility, type Prisma } from '@prisma/client';
import { validateCharacter, validateForPublish } from '../../services/character.service.js';
import {
  uploadAvatar,
  deleteAvatar,
  validateImageInput,
  generateGradientAvatar,
} from '../../services/image.service.js';
import { uploadFile, generateKey } from '../../utils/storage.js';
import { analyticsService } from '../../services/analytics.service.js';
import { botService } from '../../services/bot.service.js';
import { decrypt } from '../../utils/encryption.js';
import { env } from '../../config/index.js';

const logger = createChildLogger('characters-routes');
const router: IRouter = Router();

// ============================================================================
// SEARCH HELPERS
// ============================================================================

/**
 * Highlight search terms in text by wrapping matches with <mark> tags.
 * Returns null if text is null/undefined.
 */
function highlightMatches(text: string | null | undefined, search: string): string | null {
  if (!text || !search) return text ?? null;
  const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(`(${escaped})`, 'gi');
  return text.replace(regex, '<mark>$1</mark>');
}

/**
 * Create a snippet around the first match in long text.
 * Returns up to `maxLen` characters centered on the match.
 */
function createSnippet(text: string | null | undefined, search: string, maxLen = 150): string | null {
  if (!text || !search) return null;
  const lowerText = text.toLowerCase();
  const lowerSearch = search.toLowerCase();
  const idx = lowerText.indexOf(lowerSearch);
  if (idx === -1) return null;

  const start = Math.max(0, idx - Math.floor((maxLen - search.length) / 2));
  const end = Math.min(text.length, start + maxLen);
  let snippet = text.slice(start, end);
  if (start > 0) snippet = '...' + snippet;
  if (end < text.length) snippet = snippet + '...';
  return highlightMatches(snippet, search);
}

// ============================================================================
// VALIDATION SCHEMAS
// ============================================================================

const listQuerySchema = z.object({
  // Pagination — supports both offset and cursor
  page: z.coerce.number().min(1).optional(),
  cursor: z.string().optional(),
  limit: z.coerce.number().min(1).max(50).default(20),
  // Search & filters
  search: z.string().max(100).optional(),
  genres: z.string().optional(), // comma-separated
  languages: z.string().optional(), // comma-separated, e.g. "en,ru"
  accessLevel: z.nativeEnum(AccessLevel).optional(),
  hasVoice: z.coerce.boolean().optional(),
  hasPhoto: z.coerce.boolean().optional(),
  isAgeRestricted: z.coerce.boolean().optional(),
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
  isAgeRestricted: z.boolean().default(false),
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
  isAgeRestricted: z.boolean().optional(),
  topicsToAvoid: z.array(z.string()).optional(),
  hasVoice: z.boolean().optional(),
  voiceStyle: z.string().optional().nullable(),
  hasPhoto: z.boolean().optional(),
  artStyle: z.string().optional().nullable(),
  accessLevel: z.nativeEnum(AccessLevel).optional(),
  visibility: z.nativeEnum(Visibility).optional(),
});

/**
 * GET /api/v1/characters/check-name
 * Check if a character name is available for the current user.
 */
router.get('/check-name', authenticateJwt, async (req: Request, res: Response) => {
  try {
    if (!req.user) {
      sendError(res, ErrorCodes.UNAUTHORIZED, 'Not authenticated', 401);
      return;
    }

    const name = (req.query.name as string)?.trim();
    const excludeId = req.query.excludeId as string | undefined;

    if (!name || name.length < 2) {
      sendSuccess(res, { available: true });
      return;
    }

    const existing = await prisma.character.findFirst({
      where: {
        creatorId: req.user.id,
        name,
        status: { not: CharacterStatus.DELETED },
      },
      select: { id: true },
    });

    const available = !existing || (excludeId ? existing.id === excludeId : false);
    sendSuccess(res, { available });
  } catch (error) {
    logger.error({ error }, 'Failed to check character name');
    sendError(res, ErrorCodes.INTERNAL_ERROR, 'Failed to check name', 500);
  }
});

/**
 * GET /api/v1/characters
 * List public characters with advanced search, filtering, and pagination.
 *
 * Supports both offset-based (?page=2&limit=20) and cursor-based (?cursor=<id>&limit=20)
 * pagination. When `cursor` is provided, offset params are ignored.
 *
 * Search covers name, tagline, and description (case-insensitive).
 * When a search term is present, results include `highlights` with matched snippets.
 */
router.get(
  '/',
  optionalAuth,
  validate({ query: listQuerySchema }),
  async (req: Request, res: Response) => {
    try {
      const query = req.query as unknown as z.infer<typeof listQuerySchema>;
      const limit = query.limit;
      const search = query.search?.trim();
      const useCursor = !!query.cursor;

      // ── Filters ──────────────────────────────────────────────────────
      const where: Prisma.CharacterWhereInput = {
        status: CharacterStatus.PUBLISHED,
        visibility: Visibility.PUBLIC,
      };

      // 18+ content visibility — the platform is 18+ globally, so the
      // per-user opt-in gate was just hiding content from everyone by default.
      // We only honor the explicit ?isAgeRestricted= query filter if the caller wants
      // to narrow the listing one way or the other.
      if (query.isAgeRestricted !== undefined) {
        where.isAgeRestricted = query.isAgeRestricted;
      }

      // Genres (comma-separated)
      const genres = query.genres?.split(',').filter((g): g is Genre =>
        Object.values(Genre).includes(g as Genre)
      );
      if (genres && genres.length > 0) {
        where.genres = { hasSome: genres };
      }

      // Languages (comma-separated, e.g. "en,ru")
      const languages = query.languages?.split(',').map((l) => l.trim().toLowerCase()).filter(Boolean);
      if (languages && languages.length > 0) {
        where.languages = { hasSome: languages };
      }

      // Access level
      if (query.accessLevel) {
        where.accessLevel = query.accessLevel;
      }

      // Capabilities
      if (query.hasVoice !== undefined) {
        where.hasVoice = query.hasVoice;
      }
      if (query.hasPhoto !== undefined) {
        where.hasPhoto = query.hasPhoto;
      }

      // Full-text search on name, tagline, description
      if (search) {
        where.OR = [
          { name: { contains: search, mode: 'insensitive' } },
          { tagline: { contains: search, mode: 'insensitive' } },
          { description: { contains: search, mode: 'insensitive' } },
        ];
      }

      // ── Sorting ──────────────────────────────────────────────────────
      // Every sort includes `id` as tiebreaker for stable cursor pagination.
      let orderBy: Prisma.CharacterOrderByWithRelationInput[];
      switch (query.sortBy) {
        case 'rating':
          orderBy = [{ avgRating: 'desc' }, { id: 'asc' }];
          break;
        case 'newest':
          orderBy = [{ publishedAt: 'desc' }, { id: 'asc' }];
          break;
        case 'messages':
          orderBy = [{ totalMessages: 'desc' }, { id: 'asc' }];
          break;
        case 'popular':
        default:
          orderBy = [{ totalUsers: 'desc' }, { totalMessages: 'desc' }, { id: 'asc' }];
      }

      // ── Pagination ───────────────────────────────────────────────────
      let skip: number;
      let cursorObj: { id: string } | undefined;

      if (useCursor) {
        // Validate cursor exists before using it
        const cursorExists = await prisma.character.findUnique({
          where: { id: query.cursor! },
          select: { id: true },
        });
        if (!cursorExists) {
          sendError(res, ErrorCodes.BAD_REQUEST, 'Invalid cursor: character not found', 400);
          return;
        }
        cursorObj = { id: query.cursor! };
        skip = 1;
      } else {
        const page = query.page ?? 1;
        skip = (page - 1) * limit;
      }

      // ── Execute ──────────────────────────────────────────────────────
      const [characters, total] = await Promise.all([
        prisma.character.findMany({
          where,
          orderBy,
          take: limit,
          skip,
          cursor: cursorObj,
          include: {
            creator: { select: { username: true } },
          },
        }),
        prisma.character.count({ where }),
      ]);

      // ── Response mapping ─────────────────────────────────────────────
      // 18+ cards stay in the listing; their pictures do not, unless the
      // caller has answered the age question. See utils/content-gate.ts.
      const viewerCanViewRestricted = canViewRestricted(req.user);

      const mapped = characters.map((c) => {
        const item: Record<string, unknown> = {
          id: c.id,
          name: c.name,
          tagline: c.tagline,
          description: c.description,
          avatarUrl: c.avatarUrl,
          thumbnailUrl: c.thumbnailUrl,
          gradientIndex: c.gradientIndex,
          creatorUsername: c.creator.username,
          genres: c.genres,
          languages: c.languages,
          isAgeRestricted: c.isAgeRestricted,
          hasVoice: c.hasVoice,
          hasPhoto: c.hasPhoto,
          accessLevel: c.accessLevel,
          avgRating: c.avgRating,
          reviewCount: c.reviewCount,
          totalMessages: c.totalMessages,
          totalUsers: c.totalUsers,
        };

        // Search result highlighting
        if (search) {
          item.highlights = {
            name: highlightMatches(c.name, search),
            tagline: highlightMatches(c.tagline, search),
            description: createSnippet(c.description, search),
          };
        }

        return maskRestricted(
          item as unknown as { isAgeRestricted: boolean; avatarUrl: string | null; thumbnailUrl: string | null },
          viewerCanViewRestricted,
        ) as unknown as Record<string, unknown>;
      });

      // ── Cursor for next page ─────────────────────────────────────────
      const lastChar = characters.length === limit ? characters[characters.length - 1] : undefined;
      const nextCursor = lastChar?.id ?? null;

      if (useCursor) {
        sendPaginated(res, mapped, { limit, total, nextCursor });
      } else {
        sendPaginated(res, mapped, { page: query.page ?? 1, limit, total, nextCursor });
      }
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

      // 18+ opt-in was removed from listings — the platform is 18+
      // globally so the per-user gate gave no value and just hid the catalog.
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
        thumbnailUrl: c.thumbnailUrl,
        gradientIndex: c.gradientIndex,
        creatorId: c.creatorId,
        creatorUsername: c.creator.username ?? undefined,
        botUsername: c.botUsername,
        genres: c.genres,
        languages: c.languages,
        isAgeRestricted: c.isAgeRestricted,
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

    // Masked here rather than in the query: CacheKeys.trendingCharacters() is
    // one global key with no per-user variance, so a gated read must not be
    // what gets cached.
    const viewerCanViewRestricted = canViewRestricted(req.user);
    sendSuccess(res, {
      characters: trending.map((c) => maskRestricted(c, viewerCanViewRestricted)),
    });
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

      // Run content & business rule validation
      const validation = await validateCharacter(data, req.user.id);
      if (!validation.valid) {
        sendError(res, ErrorCodes.VALIDATION_ERROR, 'Character validation failed', 400, validation.errors);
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
        thumbnailUrl: c.thumbnailUrl,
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

    // The detail page stays reachable for an 18+ character. What an ungated
    // caller does not get is the imagery and the route into a conversation:
    // restrictedLocked below tells the client to draw a placeholder and send the
    // user to the age question. The bot enforces the conversation itself,
    // because a deep link reaches it without the Mini App ever loading.
    const viewerCanViewRestricted = isOwner || canViewRestricted(req.user);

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

    // Track view (fire-and-forget)
    analyticsService.trackCharacterView(id, req.user?.id).catch(() => {});

    const restrictedLocked = character.isAgeRestricted && !viewerCanViewRestricted;

    sendSuccess(res, {
      character: {
        id: character.id,
        name: character.name,
        tagline: character.tagline,
        description: character.description,
        avatarUrl: restrictedLocked ? null : character.avatarUrl,
        thumbnailUrl: restrictedLocked ? null : character.thumbnailUrl,
        restrictedLocked,
        gradientIndex: character.gradientIndex,
        creator: character.creator,
        botUsername: character.botUsername,
        welcomeMessage: character.welcomeMessage,
        genres: character.genres,
        languages: character.languages,
        isAgeRestricted: character.isAgeRestricted,
        hasVoice: character.hasVoice,
        hasPhoto: character.hasPhoto,
        accessLevel: character.accessLevel,
        visibility: character.visibility,
        status: character.status,
        avgRating: character.avgRating,
        reviewCount: character.reviewCount,
        totalMessages: character.totalMessages,
        totalUsers: character.totalUsers,
        totalFavorites: character.totalFavorites,
        publishedAt: character.publishedAt,
        botStatus: character.botInstance?.status ?? 'OFFLINE',
        isFavorited,
        // Include editable fields for the owner
        ...(isOwner ? {
          systemPrompt: character.systemPrompt,
          creativity: character.creativity,
          personalityTags: character.personalityTags,
          voiceStyle: character.voiceStyle,
          artStyle: character.artStyle,
          topicsToAvoid: character.topicsToAvoid,
          hasBotToken: !!character.botToken,
        } : {}),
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

      // Run content & business rule validation (handles name uniqueness too)
      const validation = await validateCharacter(data, req.user.id, id);
      if (!validation.valid) {
        sendError(res, ErrorCodes.VALIDATION_ERROR, 'Character validation failed', 400, validation.errors);
        return;
      }

      // If character is published and critical fields change, revert to draft
      const criticalFields = ['systemPrompt', 'isAgeRestricted', 'hasVoice', 'hasPhoto'] as const;
      const hasCriticalChange = criticalFields.some(
        (field) => data[field] !== undefined && data[field] !== (character as Record<string, unknown>)[field]
      );

      let statusOverride: CharacterStatus | undefined;
      if (character.status === CharacterStatus.PUBLISHED && hasCriticalChange) {
        statusOverride = CharacterStatus.DRAFT;
      }

      // A critical edit while the character is held in review means the
      // content that was reported is no longer the content on the row, so the
      // automatic restore must not fire. Clearing the reason leaves it
      // IN_REVIEW — still unpublishable by the creator, still in the queue,
      // but now something an operator has to look at. Deliberately not a
      // revert to DRAFT: DRAFT is on the publish allowlist, which would hand
      // the creator a way out of review.
      const clearsReportReview =
        character.status === CharacterStatus.IN_REVIEW && hasCriticalChange;

      const updated = await prisma.character.update({
        where: { id },
        data: {
          ...data,
          ...(statusOverride ? { status: statusOverride } : {}),
          ...(clearsReportReview ? { reviewReason: null } : {}),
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
      const errMsg = error instanceof Error ? error.message : String(error);
      logger.error({ error, message: errMsg }, 'Failed to update character');
      sendError(res, ErrorCodes.INTERNAL_ERROR, `Failed to update character: ${errMsg}`, 500);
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

      // Free up unique slots so the user can reuse the same name and bot
      // for a fresh character. The deleted suffix keeps the original name
      // recoverable if needed; bot_token/id/username are cleared outright.
      await prisma.character.update({
        where: { id },
        data: {
          status: CharacterStatus.DELETED,
          // Truncate the NAME, not the whole string: `.slice(0, 50)` on the
          // joined value dropped the id entirely for names of 41+ chars, so
          // the unique slot was never freed and deleting a second character
          // with the same name hit P2002 — surfaced as a 500 by the generic
          // catch, since nothing in this codebase handles P2002.
          name: `${character.name.slice(0, 50 - `__deleted_${id}`.length)}__deleted_${id}`,
          botToken: null,
          botId: null,
          botUsername: null,
        },
      });
      await prisma.botInstance.delete({ where: { characterId: id } }).catch(() => {});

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

      // PUBLISHED is in the allowlist so creators can edit a live character
      // and re-publish it — re-runs validation and bumps publishedAt, no-op on
      // status. ARCHIVED / DELETED are still rejected.
      const publishableStatuses: CharacterStatus[] = [
        CharacterStatus.DRAFT,
        CharacterStatus.PAUSED,
        CharacterStatus.PUBLISHED,
      ];
      if (!publishableStatuses.includes(character.status)) {
        sendError(
          res,
          ErrorCodes.BAD_REQUEST,
          `Cannot publish a character with status "${character.status}".`,
          400
        );
        return;
      }

      // Validate required fields and content for publishing
      const publishValidation = validateForPublish(character);
      const contentValidation = await validateCharacter(
        { systemPrompt: character.systemPrompt, welcomeMessage: character.welcomeMessage },
        req.user.id,
        id,
      );
      const allErrors = [...publishValidation.errors, ...contentValidation.errors];
      if (allErrors.length > 0) {
        sendError(res, ErrorCodes.VALIDATION_ERROR, 'Character is not ready for publishing', 400, allErrors);
        return;
      }

      // IN_REVIEW when review is required, otherwise straight to PUBLISHED.
      // Before this, nothing assigned IN_REVIEW anywhere at runtime, so the
      // admin queue could never contain anything.
      const nextStatus = env.REQUIRE_CHARACTER_REVIEW
        ? CharacterStatus.IN_REVIEW
        : CharacterStatus.PUBLISHED;

      const updated = await prisma.character.update({
        where: { id },
        data: {
          status: nextStatus,
          // Cleared on the PUBLISHED branch: a stale marker left on a live row
          // would later be read as the truth about why it is in review.
          reviewReason: nextStatus === CharacterStatus.IN_REVIEW ? 'PUBLISH_REVIEW' : null,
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

// ============================================================================
// REPORT CHARACTER
// ============================================================================

/**
 * POST /api/v1/characters/:id/report
 * Report a character for abuse.
 */
router.post('/:id/report', authenticateJwt, async (req: Request<{ id: string }>, res: Response) => {
  try {
    const { id } = req.params;
    const { category, description } = req.body ?? {};

    const validCategories = ['scam', 'impersonation', 'illegal', 'spam', 'other'];
    if (!category || !validCategories.includes(category)) {
      sendError(res, ErrorCodes.VALIDATION_ERROR, 'Invalid report category', 400);
      return;
    }

    const character = await prisma.character.findUnique({
      where: { id },
      select: { id: true, name: true, creatorId: true },
    });
    if (!character) {
      sendError(res, ErrorCodes.NOT_FOUND, 'Character not found', 404);
      return;
    }

    // Check for duplicate report from same user
    const existing = await prisma.report.findFirst({
      where: { reporterId: req.user!.id, characterId: id },
    });
    if (existing) {
      sendError(res, ErrorCodes.VALIDATION_ERROR, 'You already reported this character', 400);
      return;
    }

    // Reports live in their own table now, not as AuditLog JSON blobs — see
    // the Report model for why.
    await prisma.report.create({
      data: {
        reporterId: req.user!.id,
        characterId: id,
        reason: category,
        ...(description ? { detail: String(description).slice(0, 2000) } : {}),
      },
    });

    // Enough reports pulls a published character into the moderation queue.
    // Without this, reports piled up and nothing ever surfaced them.
    const pendingReports = await prisma.report.count({
      where: { characterId: id, status: 'PENDING' },
    });

    if (pendingReports >= env.REPORTS_BEFORE_REVIEW) {
      const { count } = await prisma.character.updateMany({
        where: { id, status: 'PUBLISHED' },
        // Stamped so dismissing the reports can put it back. Without a reason
        // recorded here, a brigade takes a character dark permanently: the
        // operator dismisses every report as bogus and IN_REVIEW cannot tell
        // "pulled in by reports" from "never reviewed".
        data: { status: 'IN_REVIEW', reviewReason: 'REPORT_THRESHOLD' },
      });
      if (count > 0) {
        logger.warn(
          { characterId: id, pendingReports },
          'Character pulled into review after reaching the report threshold',
        );
      }
    }

    logger.info({ characterId: id, category, userId: req.user!.id }, 'Character reported');
    sendSuccess(res, { reported: true, pendingReports });
  } catch (error) {
    logger.error({ error }, 'Failed to report character');
    sendError(res, ErrorCodes.INTERNAL_ERROR, 'Failed to submit report', 500);
  }
});

// ============================================================================
// AVATAR UPLOAD
// ============================================================================

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 }, // 5 MB
});

/**
 * POST /api/v1/characters/:id/avatar
 * Upload or replace character avatar image.
 * Accepts multipart/form-data with field name "avatar".
 * Processes into 400px (full) + 128px (thumbnail) WebP.
 */
router.post(
  '/:id/avatar',
  authenticateJwt,
  requireCreator,
  upload.single('avatar'),
  async (req: Request<{ id: string }>, res: Response) => {
    try {
      if (!req.user) {
        sendError(res, ErrorCodes.UNAUTHORIZED, 'Not authenticated', 401);
        return;
      }

      const { id } = req.params;

      // Check character ownership
      const character = await prisma.character.findUnique({ where: { id } });

      if (!character || character.status === CharacterStatus.DELETED) {
        sendError(res, ErrorCodes.NOT_FOUND, 'Character not found', 404);
        return;
      }

      if (character.creatorId !== req.user.id) {
        sendError(res, ErrorCodes.FORBIDDEN, 'You can only update your own characters', 403);
        return;
      }

      if (!req.file) {
        sendError(res, ErrorCodes.BAD_REQUEST, 'No image file provided. Send as multipart field "avatar"', 400);
        return;
      }

      // Validate image
      const validation = validateImageInput(req.file.buffer, req.file.mimetype);
      if (!validation.valid) {
        sendError(res, ErrorCodes.VALIDATION_ERROR, validation.error, 400);
        return;
      }

      // Delete old avatar if exists
      await deleteAvatar(character.avatarUrl, character.thumbnailUrl);

      // Process & upload new avatar
      const { avatarUrl, thumbnailUrl } = await uploadAvatar(id, req.file.buffer, req.file.mimetype);

      // Update character record
      const updated = await prisma.character.update({
        where: { id },
        data: { avatarUrl, thumbnailUrl },
      });

      // Invalidate caches
      await Promise.all([
        characterCache.invalidateCharacter(id),
        characterCache.invalidateCreatorCharacters(req.user.id),
      ]);

      // If a bot is registered, also push the new avatar as the bot's photo.
      // Non-fatal — avatar upload should still succeed if Telegram rejects.
      if (character.botToken) {
        botService
          .pushAvatarToTelegram(decrypt(character.botToken), id, avatarUrl)
          .catch((error) => {
            logger.warn({ error, characterId: id }, 'Failed to push avatar to bot (non-critical)');
          });
      }

      sendSuccess(res, {
        avatarUrl: updated.avatarUrl,
        thumbnailUrl: updated.thumbnailUrl,
      });
    } catch (error) {
      logger.error({ error }, 'Failed to upload avatar');
      sendError(res, ErrorCodes.INTERNAL_ERROR, 'Failed to upload avatar', 500);
    }
  },
);

/**
 * DELETE /api/v1/characters/:id/avatar
 * Remove character avatar (reverts to gradient default).
 */
router.delete(
  '/:id/avatar',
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

      if (!character || character.status === CharacterStatus.DELETED) {
        sendError(res, ErrorCodes.NOT_FOUND, 'Character not found', 404);
        return;
      }

      if (character.creatorId !== req.user.id) {
        sendError(res, ErrorCodes.FORBIDDEN, 'You can only update your own characters', 403);
        return;
      }

      // Delete files from storage
      await deleteAvatar(character.avatarUrl, character.thumbnailUrl);

      // Clear URLs in DB
      await prisma.character.update({
        where: { id },
        data: { avatarUrl: null, thumbnailUrl: null },
      });

      await Promise.all([
        characterCache.invalidateCharacter(id),
        characterCache.invalidateCreatorCharacters(req.user.id),
      ]);

      // Mirror the removal on the bot's Telegram profile if a bot is registered.
      if (character.botToken) {
        botService
          .clearTelegramAvatar(decrypt(character.botToken), id)
          .catch((error) => {
            logger.warn({ error, characterId: id }, 'Failed to clear bot photo (non-critical)');
          });
      }

      sendSuccess(res, { message: 'Avatar removed' });
    } catch (error) {
      logger.error({ error }, 'Failed to delete avatar');
      sendError(res, ErrorCodes.INTERNAL_ERROR, 'Failed to delete avatar', 500);
    }
  },
);

/**
 * POST /api/v1/characters/:id/avatar/generate
 * Generate a gradient-based avatar from character initials.
 * Useful for creating a default avatar without uploading.
 */
router.post(
  '/:id/avatar/generate',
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

      if (!character || character.status === CharacterStatus.DELETED) {
        sendError(res, ErrorCodes.NOT_FOUND, 'Character not found', 404);
        return;
      }

      if (character.creatorId !== req.user.id) {
        sendError(res, ErrorCodes.FORBIDDEN, 'You can only update your own characters', 403);
        return;
      }

      // Delete old avatar if exists
      await deleteAvatar(character.avatarUrl, character.thumbnailUrl);

      // Generate initials from name
      const initials = character.name
        .split(/\s+/)
        .slice(0, 2)
        .map((w) => w.charAt(0).toUpperCase())
        .join('');

      // Generate full and thumb sizes
      const [full, thumb] = await Promise.all([
        generateGradientAvatar(initials, character.gradientIndex, 400),
        generateGradientAvatar(initials, character.gradientIndex, 128),
      ]);

      const prefix = `avatars/${id}`;
      const [avatarUrl, thumbnailUrl] = await Promise.all([
        uploadFile(generateKey(prefix, '.webp'), full.buffer, full.contentType),
        uploadFile(generateKey(`${prefix}/thumb`, '.webp'), thumb.buffer, thumb.contentType),
      ]);

      const updated = await prisma.character.update({
        where: { id },
        data: { avatarUrl, thumbnailUrl },
      });

      await Promise.all([
        characterCache.invalidateCharacter(id),
        characterCache.invalidateCreatorCharacters(req.user.id),
      ]);

      sendSuccess(res, {
        avatarUrl: updated.avatarUrl,
        thumbnailUrl: updated.thumbnailUrl,
      });
    } catch (error) {
      logger.error({ error }, 'Failed to generate avatar');
      sendError(res, ErrorCodes.INTERNAL_ERROR, 'Failed to generate avatar', 500);
    }
  },
);

export default router;
