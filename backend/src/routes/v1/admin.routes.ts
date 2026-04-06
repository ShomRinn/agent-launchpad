import { Router, type IRouter, type Request, type Response, type NextFunction } from 'express';
import { z } from 'zod';
import { prisma } from '../../utils/db.js';
import { sendSuccess, sendError, ErrorCodes } from '../../utils/response.js';
import { validate } from '../../middleware/validate.js';
import { authenticateJwt } from '../../middleware/telegramAuth.js';
import { analyticsService } from '../../services/analytics.service.js';
import { botRunner } from '../../services/bot-runner.service.js';
import { env } from '../../config/index.js';
import { createChildLogger } from '../../utils/logger.js';

const logger = createChildLogger('admin-routes');
const router: IRouter = Router();

// ============================================================================
// MIDDLEWARE
// ============================================================================

const adminTelegramIds = new Set(
  env.ADMIN_TELEGRAM_IDS
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean),
);

function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  if (!req.user) {
    sendError(res, ErrorCodes.UNAUTHORIZED, 'Auth required', 401);
    return;
  }
  if (!adminTelegramIds.has(req.user.telegramId.toString())) {
    sendError(res, ErrorCodes.FORBIDDEN, 'Admin access required', 403);
    return;
  }
  next();
}

router.use(authenticateJwt, requireAdmin);

// ============================================================================
// PLATFORM OVERVIEW
// ============================================================================

/**
 * GET /api/v1/admin/stats
 * Platform-wide statistics.
 */
router.get('/stats', async (_req: Request, res: Response) => {
  try {
    const [stats, runnerStats] = await Promise.all([
      analyticsService.getPlatformStats(),
      botRunner.getStats(),
    ]);

    const [pendingReviews, totalReports] = await Promise.all([
      prisma.character.count({ where: { status: 'IN_REVIEW' } }),
      prisma.auditLog.count({ where: { action: 'REPORT' } }),
    ]);

    sendSuccess(res, { ...stats, bots: runnerStats, pendingReviews, totalReports });
  } catch (error) {
    logger.error({ error }, 'Failed to get admin stats');
    sendError(res, ErrorCodes.INTERNAL_ERROR, 'Failed to get stats', 500);
  }
});

// ============================================================================
// USER MANAGEMENT
// ============================================================================

/**
 * GET /api/v1/admin/users
 * List users with search and filters.
 */
router.get('/users', async (req: Request, res: Response) => {
  try {
    const page = Math.max(1, Number(req.query.page ?? 1));
    const limit = Math.min(100, Math.max(1, Number(req.query.limit ?? 50)));
    const search = req.query.search as string | undefined;
    const filter = req.query.filter as string | undefined;

    const where: Record<string, unknown> = {};
    if (search) {
      where.OR = [
        { username: { contains: search, mode: 'insensitive' } },
        { firstName: { contains: search, mode: 'insensitive' } },
      ];
    }
    if (filter === 'banned') where.isBanned = true;
    if (filter === 'creators') where.isCreator = true;
    if (filter === 'plus') where.isPlus = true;

    const [users, total] = await Promise.all([
      prisma.user.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
        select: {
          id: true,
          telegramId: true,
          username: true,
          firstName: true,
          avatarUrl: true,
          isPlus: true,
          isCreator: true,
          isBanned: true,
          banReason: true,
          createdAt: true,
          lastActiveAt: true,
          _count: { select: { messages: true, characters: true } },
        },
      }),
      prisma.user.count({ where }),
    ]);

    sendSuccess(res, {
      users: users.map((u) => ({
        ...u,
        telegramId: u.telegramId.toString(),
        messageCount: u._count.messages,
        characterCount: u._count.characters,
      })),
      pagination: { page, limit, total, hasMore: page * limit < total },
    });
  } catch (error) {
    logger.error({ error }, 'Failed to list users');
    sendError(res, ErrorCodes.INTERNAL_ERROR, 'Failed to list users', 500);
  }
});

/**
 * POST /api/v1/admin/users/:id/ban
 */
router.post('/users/:id/ban', async (req: Request<{ id: string }>, res: Response) => {
  try {
    const { reason } = req.body ?? {};

    const user = await prisma.user.update({
      where: { id: req.params.id },
      data: { isBanned: true, banReason: reason ?? 'Banned by admin' },
      select: { id: true, username: true, isBanned: true },
    });

    await prisma.auditLog.create({
      data: {
        userId: req.user!.id,
        action: 'BAN_USER',
        entityType: 'user',
        entityId: req.params.id,
        newValue: { reason },
      },
    });

    sendSuccess(res, user);
  } catch (error) {
    logger.error({ error }, 'Failed to ban user');
    sendError(res, ErrorCodes.INTERNAL_ERROR, 'Failed to ban user', 500);
  }
});

/**
 * POST /api/v1/admin/users/:id/unban
 */
router.post('/users/:id/unban', async (req: Request<{ id: string }>, res: Response) => {
  try {
    const user = await prisma.user.update({
      where: { id: req.params.id },
      data: { isBanned: false, banReason: null },
      select: { id: true, username: true, isBanned: true },
    });

    await prisma.auditLog.create({
      data: {
        userId: req.user!.id,
        action: 'UNBAN_USER',
        entityType: 'user',
        entityId: req.params.id,
      },
    });

    sendSuccess(res, user);
  } catch (error) {
    logger.error({ error }, 'Failed to unban user');
    sendError(res, ErrorCodes.INTERNAL_ERROR, 'Failed to unban user', 500);
  }
});

// ============================================================================
// CHARACTER MODERATION
// ============================================================================

/**
 * GET /api/v1/admin/characters/queue
 * Characters pending moderation review.
 */
router.get('/characters/queue', async (req: Request, res: Response) => {
  try {
    const limit = Math.min(50, Number(req.query.limit ?? 20));

    const characters = await prisma.character.findMany({
      where: { status: 'IN_REVIEW' },
      orderBy: { updatedAt: 'asc' },
      take: limit,
      select: {
        id: true,
        name: true,
        tagline: true,
        avatarUrl: true,
        isAdult: true,
        status: true,
        createdAt: true,
        creator: { select: { id: true, username: true, firstName: true } },
      },
    });

    sendSuccess(res, { characters });
  } catch (error) {
    logger.error({ error }, 'Failed to get moderation queue');
    sendError(res, ErrorCodes.INTERNAL_ERROR, 'Failed to get queue', 500);
  }
});

/**
 * POST /api/v1/admin/characters/:id/approve
 */
router.post('/characters/:id/approve', async (req: Request<{ id: string }>, res: Response) => {
  try {
    const character = await prisma.character.update({
      where: { id: req.params.id },
      data: { status: 'PUBLISHED', publishedAt: new Date() },
      select: { id: true, name: true, status: true },
    });

    await prisma.auditLog.create({
      data: {
        userId: req.user!.id,
        action: 'APPROVE_CHARACTER',
        entityType: 'character',
        entityId: req.params.id,
      },
    });

    sendSuccess(res, character);
  } catch (error) {
    logger.error({ error }, 'Failed to approve character');
    sendError(res, ErrorCodes.INTERNAL_ERROR, 'Failed to approve', 500);
  }
});

/**
 * POST /api/v1/admin/characters/:id/reject
 */
router.post('/characters/:id/reject', async (req: Request<{ id: string }>, res: Response) => {
  try {
    const { reason } = req.body ?? {};

    const character = await prisma.character.update({
      where: { id: req.params.id },
      data: { status: 'REJECTED' },
      select: { id: true, name: true, status: true },
    });

    await prisma.auditLog.create({
      data: {
        userId: req.user!.id,
        action: 'REJECT_CHARACTER',
        entityType: 'character',
        entityId: req.params.id,
        newValue: { reason },
      },
    });

    sendSuccess(res, character);
  } catch (error) {
    logger.error({ error }, 'Failed to reject character');
    sendError(res, ErrorCodes.INTERNAL_ERROR, 'Failed to reject', 500);
  }
});

/**
 * POST /api/v1/admin/characters/:id/feature
 * Toggle featured status (not a DB field yet — uses system config).
 */
router.post('/characters/:id/feature', async (req: Request<{ id: string }>, res: Response) => {
  try {
    const characterId = req.params.id;
    const featured = req.body.featured !== false;

    await prisma.systemConfig.upsert({
      where: { key: 'featured_characters' },
      create: {
        key: 'featured_characters',
        value: featured ? [characterId] : [],
        description: 'List of featured character IDs',
      },
      update: {
        value: featured
          ? { push: characterId }
          : [], // Reset if unfeaturing (simplified)
      },
    });

    await prisma.auditLog.create({
      data: {
        userId: req.user!.id,
        action: featured ? 'FEATURE_CHARACTER' : 'UNFEATURE_CHARACTER',
        entityType: 'character',
        entityId: characterId,
      },
    });

    sendSuccess(res, { featured });
  } catch (error) {
    logger.error({ error }, 'Failed to feature character');
    sendError(res, ErrorCodes.INTERNAL_ERROR, 'Failed to update', 500);
  }
});

/**
 * POST /api/v1/admin/characters/:id/suspend
 * Suspend a character (for legal/fraud cases).
 */
router.post('/characters/:id/suspend', async (req: Request<{ id: string }>, res: Response) => {
  try {
    const { reason } = req.body ?? {};

    const character = await prisma.character.update({
      where: { id: req.params.id },
      data: { status: 'PAUSED' },
      select: { id: true, name: true, status: true },
    });

    await prisma.auditLog.create({
      data: {
        userId: req.user!.id,
        action: 'SUSPEND_CHARACTER',
        entityType: 'character',
        entityId: req.params.id,
        newValue: { reason },
      },
    });

    sendSuccess(res, character);
  } catch (error) {
    logger.error({ error }, 'Failed to suspend character');
    sendError(res, ErrorCodes.INTERNAL_ERROR, 'Failed to suspend', 500);
  }
});

// ============================================================================
// REPORTS
// ============================================================================

/**
 * GET /api/v1/admin/reports
 * List abuse reports.
 */
router.get('/reports', async (req: Request, res: Response) => {
  try {
    const page = Math.max(1, Number(req.query.page ?? 1));
    const limit = Math.min(50, Number(req.query.limit ?? 20));
    const status = req.query.status as string | undefined;

    const where: Record<string, unknown> = { action: 'REPORT' };
    if (status === 'pending') {
      // Reports without a resolution
      where.newValue = { path: ['resolved'], equals: undefined };
    }

    const [reports, total] = await Promise.all([
      prisma.auditLog.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      prisma.auditLog.count({ where }),
    ]);

    sendSuccess(res, {
      reports,
      pagination: { page, limit, total, hasMore: page * limit < total },
    });
  } catch (error) {
    logger.error({ error }, 'Failed to list reports');
    sendError(res, ErrorCodes.INTERNAL_ERROR, 'Failed to list reports', 500);
  }
});

/**
 * POST /api/v1/admin/reports/:id/resolve
 * Resolve a report.
 */
router.post('/reports/:id/resolve', async (req: Request<{ id: string }>, res: Response) => {
  try {
    const { action, note } = req.body ?? {};

    const report = await prisma.auditLog.update({
      where: { id: req.params.id },
      data: {
        newValue: {
          resolved: true,
          resolvedBy: req.user!.id,
          resolvedAt: new Date().toISOString(),
          action: action ?? 'dismissed',
          note,
        },
      },
    });

    sendSuccess(res, report);
  } catch (error) {
    logger.error({ error }, 'Failed to resolve report');
    sendError(res, ErrorCodes.INTERNAL_ERROR, 'Failed to resolve', 500);
  }
});

// ============================================================================
// CREATOR VERIFICATION
// ============================================================================

/**
 * GET /api/v1/admin/creators/pending
 */
router.get('/creators/pending', async (_req: Request, res: Response) => {
  try {
    const creators = await prisma.user.findMany({
      where: { isCreator: true, creatorVerified: false },
      orderBy: { createdAt: 'asc' },
      select: {
        id: true,
        username: true,
        firstName: true,
        creatorBio: true,
        createdAt: true,
        _count: { select: { characters: true } },
      },
    });

    sendSuccess(res, {
      creators: creators.map((c) => ({
        ...c,
        characterCount: c._count.characters,
      })),
    });
  } catch (error) {
    logger.error({ error }, 'Failed to get pending creators');
    sendError(res, ErrorCodes.INTERNAL_ERROR, 'Failed to get creators', 500);
  }
});

/**
 * POST /api/v1/admin/creators/:id/verify
 */
router.post('/creators/:id/verify', async (req: Request<{ id: string }>, res: Response) => {
  try {
    const user = await prisma.user.update({
      where: { id: req.params.id },
      data: { creatorVerified: true },
      select: { id: true, username: true, creatorVerified: true },
    });

    await prisma.auditLog.create({
      data: {
        userId: req.user!.id,
        action: 'VERIFY_CREATOR',
        entityType: 'user',
        entityId: req.params.id,
      },
    });

    sendSuccess(res, user);
  } catch (error) {
    logger.error({ error }, 'Failed to verify creator');
    sendError(res, ErrorCodes.INTERNAL_ERROR, 'Failed to verify', 500);
  }
});

// ============================================================================
// AUDIT LOG
// ============================================================================

/**
 * GET /api/v1/admin/audit-log
 */
router.get('/audit-log', async (req: Request, res: Response) => {
  try {
    const page = Math.max(1, Number(req.query.page ?? 1));
    const limit = Math.min(100, Number(req.query.limit ?? 50));

    const [logs, total] = await Promise.all([
      prisma.auditLog.findMany({
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      prisma.auditLog.count(),
    ]);

    sendSuccess(res, {
      logs,
      pagination: { page, limit, total, hasMore: page * limit < total },
    });
  } catch (error) {
    logger.error({ error }, 'Failed to get audit log');
    sendError(res, ErrorCodes.INTERNAL_ERROR, 'Failed to get audit log', 500);
  }
});

export default router;
