import { Router, type IRouter, type Request, type Response } from 'express';
import { z } from 'zod';
import { prisma } from '../../utils/db.js';
import { sendSuccess, sendError, ErrorCodes } from '../../utils/response.js';
import { authenticateJwt, isAdminTelegramId, requireAdmin } from '../../middleware/telegramAuth.js';
import { validate } from '../../middleware/validate.js';
import { analyticsService } from '../../services/analytics.service.js';
import { botRunner } from '../../services/bot-runner.service.js';
import { userService } from '../../services/user.service.js';
import { createChildLogger } from '../../utils/logger.js';
import { parseLimit, parsePage } from '../../utils/pagination.js';

const logger = createChildLogger('admin-routes');
const router: IRouter = Router();

// ============================================================================
// MIDDLEWARE
// ============================================================================

// ============================================================================
// VALIDATION SCHEMAS
// ============================================================================
//
// Every admin route took free-form input. These are privileged actions — ban,
// suspend, feature, resolve — so an unvalidated body reached Prisma and the
// audit log verbatim.

const reasonBody = {
  body: z.object({
    reason: z.string().trim().min(1).max(500).optional(),
  }),
};

const featureBody = {
  body: z.object({
    featured: z.boolean().optional(),
  }),
};

const resolveReportBody = {
  body: z.object({
    action: z.enum(['DISMISSED', 'CONTENT_REMOVED', 'USER_BANNED', 'CHARACTER_SUSPENDED']).optional(),
    note: z.string().trim().max(1000).optional(),
  }),
};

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
      prisma.report.count({ where: { status: 'PENDING' } }),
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
    const page = parsePage(req.query.page);
    const limit = parseLimit(req.query.limit, { def: 50, max: 100 });
    const search = req.query.search as string | undefined;
    const filter = req.query.filter as string | undefined;

    const where: Record<string, unknown> = {};
    if (search) {
      const or: Record<string, unknown>[] = [
        { username: { contains: search, mode: 'insensitive' } },
        { firstName: { contains: search, mode: 'insensitive' } },
      ];

      // The console's search box offers "username or Telegram id" and could
      // only ever match the first two: telegramId is a BigInt, so `contains`
      // cannot express it, and an operator searching the id printed on every
      // row got nothing back and concluded the account did not exist.
      //
      // The bound has to be numeric rather than a digit-count regex — int8's
      // maximum is 19 digits, so a 19-digit string can still overflow and turn
      // the lookup into the 500 this guard exists to avoid.
      // BigInt(...) rather than a literal: the frontend tsconfig also sees this
      // file and targets below ES2020, where a BigInt literal will not compile.
      const INT8_MAX = BigInt('9223372036854775807');
      const digits = /^\d+$/.test(search.trim()) ? search.trim() : null;
      if (digits && BigInt(digits) <= INT8_MAX) {
        or.push({ telegramId: BigInt(digits) });
      }

      where.OR = or;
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
 *
 * Refuses to ban an operator. `authenticateJwt` rejects a banned account
 * (telegramAuth.ts) before `requireAdmin` ever runs, so an operator who lands
 * here on their own id — or on a colleague's — locks that account out of the
 * console permanently: /unban is behind the same middleware that just refused
 * them, and the only way back is direct database access. The resolve endpoint
 * has carried this guard since the report resolutions were made real; this is
 * the same rule on the path an operator is far more likely to press.
 */
router.post('/users/:id/ban', validate(reasonBody), async (req: Request<{ id: string }>, res: Response) => {
  try {
    const { reason } = req.body ?? {};

    const target = await prisma.user.findUnique({
      where: { id: req.params.id },
      select: { id: true, telegramId: true },
    });

    if (!target) {
      sendError(res, ErrorCodes.NOT_FOUND, 'User not found', 404);
      return;
    }

    if (isAdminTelegramId(target.telegramId)) {
      sendError(
        res,
        ErrorCodes.FORBIDDEN,
        'That account belongs to an operator. Remove them from ADMIN_TELEGRAM_IDS first.',
        403,
      );
      return;
    }

    const user = await prisma.user.update({
      where: { id: req.params.id },
      data: { isBanned: true, banReason: reason ?? 'Banned by admin' },
      select: { id: true, username: true, isBanned: true },
    });

    // Writing the flag is not the ban. Live sessions keep working and the bot
    // reads users through a Redis-cached lookup, so without this the account
    // carries on for the cache TTL.
    await userService.revokeAccess(req.params.id);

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

    // Same reason as the ban: the cached row still says banned otherwise, and
    // the user would stay locked out of the bot for the rest of the TTL.
    await userService.revokeAccess(req.params.id);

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
    const page = parsePage(req.query.page);
    const limit = parseLimit(req.query.limit, { def: 20, max: 50 });

    // No page parameter at any layer meant queue item 51 was unreachable —
    // not just from the console, but from curl. The other two list endpoints
    // have taken a page from the start.
    const [characters, total] = await Promise.all([
      prisma.character.findMany({
      where: { status: 'IN_REVIEW' },
      orderBy: { updatedAt: 'asc' },
      skip: (page - 1) * limit,
      take: limit,
      select: {
        id: true,
        name: true,
        tagline: true,
        avatarUrl: true,
        isAgeRestricted: true,
        status: true,
        createdAt: true,
        // Why it is here, and whether anything is still open against it. A
        // card that says "reported" with zero open reports is the signal that
        // an automatic restore could not fire and an operator should approve.
        reviewReason: true,
        creator: { select: { id: true, username: true, firstName: true } },
        _count: { select: { reports: { where: { status: 'PENDING' } } } },
      },
      }),
      prisma.character.count({ where: { status: 'IN_REVIEW' } }),
    ]);

    sendSuccess(res, {
      characters: characters.map(({ _count, ...c }) => ({
        ...c,
        pendingReports: _count.reports,
      })),
      pagination: { page, limit, total, hasMore: page * limit < total },
    });
  } catch (error) {
    logger.error({ error }, 'Failed to get moderation queue');
    sendError(res, ErrorCodes.INTERNAL_ERROR, 'Failed to get queue', 500);
  }
});

/**
 * GET /api/v1/admin/characters/:id
 *
 * Everything a moderation decision needs. Approve is the console's only
 * publishing action and it validates nothing, and the queue card carried a
 * name, a tagline and an 18+ boolean — so an 18+ persona was approved off a
 * one-line summary of itself. This serves the prompt the character will
 * actually run.
 *
 * Registered here on purpose: Express matches in registration order, and
 * /characters/queue above must keep winning over this :id route. Putting this
 * any earlier makes the moderation queue resolve with id='queue'.
 *
 * A separate admin route rather than an admin bypass inside the public
 * GET /characters/:id, which 404s a non-PUBLISHED character for a non-owner
 * and gates systemPrompt behind an isOwner check — a bypass would mean two new
 * branches in a public authorization path.
 */
router.get('/characters/:id', async (req: Request<{ id: string }>, res: Response) => {
  try {
    const character = await prisma.character.findUnique({
      where: { id: req.params.id },
      select: {
        id: true,
        name: true,
        tagline: true,
        description: true,
        systemPrompt: true,
        welcomeMessage: true,
        avatarUrl: true,
        personalityTags: true,
        topicsToAvoid: true,
        genres: true,
        languages: true,
        isAgeRestricted: true,
        accessLevel: true,
        visibility: true,
        status: true,
        reviewReason: true,
        createdAt: true,
        publishedAt: true,
        creator: { select: { id: true, username: true, firstName: true } },
        _count: { select: { reports: { where: { status: 'PENDING' } } } },
      },
    });

    if (!character || character.status === 'DELETED') {
      sendError(res, ErrorCodes.NOT_FOUND, 'Character not found', 404);
      return;
    }

    const { _count, ...rest } = character;
    sendSuccess(res, { character: { ...rest, pendingReports: _count.reports } });
  } catch (error) {
    logger.error({ error }, 'Failed to load character for review');
    sendError(res, ErrorCodes.INTERNAL_ERROR, 'Failed to load character', 500);
  }
});

/**
 * POST /api/v1/admin/characters/:id/approve
 */
router.post('/characters/:id/approve', async (req: Request<{ id: string }>, res: Response) => {
  try {
    const character = await prisma.character.update({
      where: { id: req.params.id },
      data: { status: 'PUBLISHED', publishedAt: new Date(), reviewReason: null },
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
router.post('/characters/:id/reject', validate(reasonBody), async (req: Request<{ id: string }>, res: Response) => {
  try {
    const { reason } = req.body ?? {};

    const character = await prisma.character.update({
      where: { id: req.params.id },
      data: { status: 'REJECTED', reviewReason: null },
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
router.post('/characters/:id/feature', validate(featureBody), async (req: Request<{ id: string }>, res: Response) => {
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
router.post('/characters/:id/suspend', validate(reasonBody), async (req: Request<{ id: string }>, res: Response) => {
  try {
    const { reason } = req.body ?? {};

    const character = await prisma.character.update({
      where: { id: req.params.id },
      // IN_REVIEW, not PAUSED: PAUSED is on the publish allowlist, so the
      // creator lifted an operator's suspension in one call. See the same
      // change on the CHARACTER_SUSPENDED resolution below.
      data: { status: 'IN_REVIEW', reviewReason: 'OPERATOR_SUSPENSION' },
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
    const page = parsePage(req.query.page);
    const limit = parseLimit(req.query.limit, { def: 20, max: 50 });
    const status = req.query.status as string | undefined;

    const where = status === 'pending'
      ? { status: 'PENDING' as const }
      : status === 'resolved'
        ? { status: 'RESOLVED' as const }
        : {};

    const [reports, total] = await Promise.all([
      prisma.report.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
        include: {
          character: {
            select: {
              id: true,
              name: true,
              status: true,
              // The USER_BANNED resolution bans this account, so the card the
              // button sits on has to name it. The queue card has shown its
              // owner from the start; the report card never did.
              creator: { select: { id: true, username: true, firstName: true } },
            },
          },
          reporter: { select: { id: true, username: true } },
        },
      }),
      prisma.report.count({ where }),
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
 * Resolve a report, and carry out the resolution.
 *
 * This used to stamp the report and stop. An operator pressing "Ban user" got
 * a report labelled USER_BANNED, the card vanished from the queue, and the
 * user carried on unbanned — the audit trail asserted an action that never
 * happened, which is worse than no button at all. Each resolution now does
 * what it says, in one transaction with the report update, so a failure to
 * apply it cannot leave the report claiming otherwise.
 *
 *   DISMISSED           nothing beyond closing the report
 *   CONTENT_REMOVED     character -> REJECTED (taken out of the catalog)
 *   CHARACTER_SUSPENDED character -> PAUSED (same state /suspend uses)
 *   USER_BANNED         creator banned, and the reported character paused
 *
 * PAUSED and REJECTED both stop the bot: message-handler serves PUBLISHED and
 * DRAFT only.
 */
router.post('/reports/:id/resolve', validate(resolveReportBody), async (req: Request<{ id: string }>, res: Response) => {
  try {
    const { action, note } = req.body ?? {};
    const resolution = action ?? 'DISMISSED';

    const report = await prisma.report.findUnique({
      where: { id: req.params.id },
      include: { character: { select: { id: true, name: true, creatorId: true } } },
    });

    if (!report) {
      sendError(res, ErrorCodes.NOT_FOUND, 'Report not found', 404);
      return;
    }

    // Re-resolving would re-apply the side effects — a second "Ban user" on an
    // already-closed report would silently re-ban someone an operator had just
    // unbanned.
    if (report.status === 'RESOLVED') {
      sendError(res, ErrorCodes.VALIDATION_ERROR, 'Report is already resolved', 409);
      return;
    }

    const creator = await prisma.user.findUnique({
      where: { id: report.character.creatorId },
      select: { id: true, telegramId: true, username: true },
    });

    // One click must never be able to lock every operator out of the console.
    if (resolution === 'USER_BANNED' && creator && isAdminTelegramId(creator.telegramId)) {
      sendError(
        res,
        ErrorCodes.FORBIDDEN,
        'That character belongs to an operator. Remove them from ADMIN_TELEGRAM_IDS first.',
        403,
      );
      return;
    }

    const adminId = req.user!.id;
    const reason = note?.trim() || `Report resolved as ${resolution}`;

    const resolved = await prisma.$transaction(async (tx) => {
      const updated = await tx.report.update({
        where: { id: report.id },
        data: {
          status: 'RESOLVED',
          resolution: resolution as never,
          resolutionNote: note ?? null,
          resolvedById: adminId,
          resolvedAt: new Date(),
        },
      });

      const audit = (audAction: string, entityType: string, entityId: string): Promise<unknown> =>
        tx.auditLog.create({
          data: {
            userId: adminId,
            action: audAction,
            entityType,
            entityId,
            newValue: { reason, reportId: report.id },
          },
        });

      // Dismissing the last report has to undo what the reports did. A
      // character is pulled into review automatically once it collects
      // REPORTS_BEFORE_REVIEW pending reports, and review is dark — the bot
      // serves PUBLISHED and DRAFT only. Without this, three throwaway
      // accounts take a character offline and an operator dismissing all three
      // as bogus leaves it exactly as dark as the brigade did.
      //
      // Both the status and the reason live in the updateMany WHERE, so the
      // transition is re-checked atomically against a concurrent operator
      // action, and only a character the *reports* put here comes back:
      // PUBLISH_REVIEW was never live, OPERATOR_SUSPENSION is an operator
      // judgement, and NULL is an unstamped or creator-edited row.
      //
      // publishedAt is deliberately untouched — the catalog orders by it, and
      // a restore is not a new publication.
      if (resolution === 'DISMISSED') {
        const stillOpen = await tx.report.count({
          where: { characterId: report.characterId, status: 'PENDING' },
        });

        if (stillOpen === 0) {
          const { count } = await tx.character.updateMany({
            where: {
              id: report.characterId,
              status: 'IN_REVIEW',
              reviewReason: 'REPORT_THRESHOLD',
            },
            data: { status: 'PUBLISHED', reviewReason: null },
          });
          if (count > 0) await audit('RESTORE_CHARACTER', 'character', report.characterId);
        }
      }

      if (resolution === 'CONTENT_REMOVED' || resolution === 'CHARACTER_SUSPENDED') {
        await tx.character.update({
          where: { id: report.characterId },
          // A suspension the creator can undo is not a suspension. PAUSED is
          // on the publish allowlist, so with review not required — the
          // default — the creator republished in one call while the report sat
          // closed and the audit log kept saying SUSPEND_CHARACTER. IN_REVIEW
          // is off that allowlist, equally dark to the bot, and already has a
          // rendered lift path: it is what the queue tab shows.
          data:
            resolution === 'CONTENT_REMOVED'
              ? { status: 'REJECTED', reviewReason: null }
              : { status: 'IN_REVIEW', reviewReason: 'OPERATOR_SUSPENSION' },
        });
        await audit(
          resolution === 'CONTENT_REMOVED' ? 'REMOVE_CHARACTER' : 'SUSPEND_CHARACTER',
          'character',
          report.characterId,
        );
      }

      if (resolution === 'USER_BANNED') {
        // Pause the reported character too: a banned creator whose character
        // is still PUBLISHED keeps serving users, which is the gap that made
        // the unapplied ban dangerous rather than merely untidy.
        //
        // PAUSED here, not IN_REVIEW like the suspension above. A banned
        // creator is refused before they reach /publish, so PAUSED is not
        // escapable while the ban stands — and routing it to IN_REVIEW would
        // drop a banned creator's reported character into a queue whose only
        // verbs are Approve, which republishes it, and Reject.
        await tx.character.update({
          where: { id: report.characterId },
          data: { status: 'PAUSED' },
        });
        await tx.user.update({
          where: { id: report.character.creatorId },
          data: { isBanned: true, banReason: reason },
        });
        await audit('BAN_USER', 'user', report.character.creatorId);
        await audit('SUSPEND_CHARACTER', 'character', report.characterId);
      }

      return updated;
    });

    // After the commit, not inside it: revokeAccess writes to Redis, which no
    // database transaction can roll back. The ban itself stays in the
    // transaction with the report closure, which is the invariant this
    // endpoint exists to hold.
    if (resolution === 'USER_BANNED') {
      await userService.revokeAccess(report.character.creatorId);
    }

    sendSuccess(res, resolved);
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
    const page = parsePage(req.query.page);
    const limit = parseLimit(req.query.limit, { def: 50, max: 100 });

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
