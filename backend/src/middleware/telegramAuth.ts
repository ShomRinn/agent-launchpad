import type { Request, Response, NextFunction } from 'express';
import { validateAndParseInitData, type TelegramUser } from '../utils/telegram.js';
import { verifyToken, type JwtPayload } from '../utils/jwt.js';
import { sendError, ErrorCodes } from '../utils/response.js';
import { createChildLogger } from '../utils/logger.js';
import { prisma } from '../utils/db.js';
import { sessionService } from '../services/cache/session.service.js';
import { env } from '../config/index.js';
import type { User } from '@prisma/client';

const logger = createChildLogger('telegram-auth');

// Extend Express Request type
declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: User;
      telegramUser?: TelegramUser;
      jwtPayload?: JwtPayload;
      sessionToken?: string;
    }
  }
}

/**
 * Extract token from Authorization header
 */
function extractBearerToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith('Bearer ')) {
    return null;
  }
  return authHeader.slice(7);
}

/**
 * Extract Telegram initData from header
 */
function extractInitData(req: Request): string | null {
  // Check custom header first
  const initDataHeader = req.headers['x-telegram-init-data'];
  if (typeof initDataHeader === 'string' && initDataHeader.length > 0) {
    return initDataHeader;
  }

  // Check query parameter (for WebSocket connections)
  const initDataQuery = req.query.initData;
  if (typeof initDataQuery === 'string' && initDataQuery.length > 0) {
    return initDataQuery;
  }

  return null;
}

/**
 * Middleware to authenticate requests via JWT token
 * Use this for API calls after initial authentication
 */
export function authenticateJwt(req: Request, res: Response, next: NextFunction): void {
  const token = extractBearerToken(req);

  if (!token) {
    sendError(res, ErrorCodes.UNAUTHORIZED, 'Authentication required', 401);
    return;
  }

  const payload = verifyToken(token);

  if (!payload) {
    sendError(res, ErrorCodes.INVALID_TOKEN, 'Invalid or expired token', 401);
    return;
  }

  req.jwtPayload = payload;

  // The session store is keyed by the opaque session token carried in the
  // `sessionId` claim — NOT by the bearer JWT. This used to assign the JWT
  // itself, so logout deleted a key that never existed, `isCurrent` could
  // never be true, and "revoke other sessions" matched nothing and revoked
  // the caller's own. Signature validity alone also meant a stolen token
  // stayed good for its full 7 days with no kill switch but banning.
  if (!payload.sessionId) {
    sendError(res, ErrorCodes.INVALID_TOKEN, 'Token predates session binding', 401);
    return;
  }
  req.sessionToken = payload.sessionId;

  Promise.all([loadUser(payload.userId), sessionService.getSession(payload.sessionId)])
    .then(([user, session]) => {
      if (!session) {
        // Revoked, or expired out of Redis.
        sendError(res, ErrorCodes.INVALID_TOKEN, 'Session is no longer valid', 401);
        return;
      }

      if (!user) {
        sendError(res, ErrorCodes.UNAUTHORIZED, 'User not found', 401);
        return;
      }

      if (user.isBanned) {
        sendError(res, ErrorCodes.FORBIDDEN, 'Account suspended', 403);
        return;
      }

      // Keeps lastActiveAt meaningful. Fire-and-forget: it must not add
      // latency to, or fail, the request.
      void sessionService.touchSession(payload.sessionId as string).catch(() => {});

      req.user = user;
      next();
    })
    .catch((error) => {
      logger.error({ error }, 'Failed to load user');
      sendError(res, ErrorCodes.INTERNAL_ERROR, 'Authentication error', 500);
    });
}

/**
 * Middleware to authenticate requests via Telegram initData
 * Use this for initial authentication from Mini App
 */
export async function authenticateTelegram(req: Request, res: Response, next: NextFunction): Promise<void> {
  const initData = extractInitData(req);

  if (!initData) {
    sendError(res, ErrorCodes.UNAUTHORIZED, 'Telegram initData required', 401);
    return;
  }

  // 1 hour, matching the login path. This is currently mounted on no routes,
  // but a 24-hour replay window sitting in a middleware called
  // `authenticateTelegram` is a trap for whoever wires it up next.
  const { valid, data, error } = await validateAndParseInitData(initData, {
    maxAgeSeconds: 3600,
  });

  if (!valid || !data?.user) {
    logger.warn({ error }, 'Invalid Telegram initData');
    sendError(res, ErrorCodes.INVALID_TOKEN, error ?? 'Invalid initData', 401);
    return;
  }

  req.telegramUser = data.user;

  next();
}

/**
 * Optional authentication - populates user if token present, but doesn't require it
 */
export function optionalAuth(req: Request, res: Response, next: NextFunction): void {
  const token = extractBearerToken(req);

  if (!token) {
    next();
    return;
  }

  const payload = verifyToken(token);

  if (!payload) {
    next();
    return;
  }

  req.jwtPayload = payload;
  req.sessionToken = token;

  loadUser(payload.userId)
    .then((user) => {
      if (user && !user.isBanned) {
        req.user = user;
      }
      next();
    })
    .catch((error) => {
      logger.error({ error }, 'Failed to load user in optional auth');
      next();
    });
}

/**
 * Require user to be a creator — auto-promotes on first use
 */
export function requireCreator(req: Request, res: Response, next: NextFunction): void {
  if (!req.user) {
    sendError(res, ErrorCodes.UNAUTHORIZED, 'Authentication required', 401);
    return;
  }

  if (!req.user.isCreator) {
    // Auto-promote to creator
    prisma.user.update({
      where: { id: req.user.id },
      data: { isCreator: true },
    })
      .then((updated) => {
        req.user = updated;
        next();
      })
      .catch((error) => {
        logger.error({ error }, 'Failed to auto-promote user to creator');
        sendError(res, ErrorCodes.INTERNAL_ERROR, 'Failed to enable creator access', 500);
      });
    return;
  }

  next();
}

/**
 * Require user to have Plus subscription
 */
export function requirePlus(req: Request, res: Response, next: NextFunction): void {
  if (!req.user) {
    sendError(res, ErrorCodes.UNAUTHORIZED, 'Authentication required', 401);
    return;
  }

  if (!req.user.isPlus) {
    sendError(res, ErrorCodes.PAYMENT_REQUIRED, 'Plus subscription required', 402);
    return;
  }

  // Check if Plus has expired
  if (req.user.plusExpiresAt && req.user.plusExpiresAt < new Date()) {
    sendError(res, ErrorCodes.SUBSCRIPTION_EXPIRED, 'Plus subscription expired', 402);
    return;
  }

  next();
}

/**
 * Require verified creator status
 */
export function requireVerifiedCreator(req: Request, res: Response, next: NextFunction): void {
  if (!req.user) {
    sendError(res, ErrorCodes.UNAUTHORIZED, 'Authentication required', 401);
    return;
  }

  if (!req.user.isCreator || !req.user.creatorVerified) {
    sendError(res, ErrorCodes.FORBIDDEN, 'Verified creator status required', 403);
    return;
  }

  next();
}

/**
 * Check if user can access 18+ content
 */
export function requireRestrictedEnabled(req: Request, res: Response, next: NextFunction): void {
  if (!req.user) {
    sendError(res, ErrorCodes.UNAUTHORIZED, 'Authentication required', 401);
    return;
  }

  if (!req.user.restrictedContentEnabled) {
    sendError(res, ErrorCodes.FORBIDDEN, '18+ content access not enabled', 403);
    return;
  }

  next();
}

/**
 * Load user from database
 */
async function loadUser(userId: string): Promise<User | null> {
  return prisma.user.findUnique({
    where: { id: userId },
  });
}

// ============================================================================
// AUTHORIZATION
// ============================================================================

const adminTelegramIds = new Set(
  env.ADMIN_TELEGRAM_IDS.split(',')
    .map((id) => id.trim())
    .filter(Boolean),
);

/**
 * Restrict a route to the Telegram ids listed in ADMIN_TELEGRAM_IDS.
 *
 * Note the default is an empty list, so an unconfigured deployment denies
 * everyone rather than admitting everyone.
 */
/** True when this Telegram id is listed in ADMIN_TELEGRAM_IDS. */
export function isAdminTelegramId(telegramId: bigint | string): boolean {
  return adminTelegramIds.has(telegramId.toString());
}

export function requireAdmin(req: Request, res: Response, next: NextFunction): void {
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

/**
 * Require the caller to own the character named by a route param.
 *
 * `requireCreator` is NOT an authorization check — it auto-promotes any
 * authenticated user to creator. Routes that act on a specific character need
 * this as well, or any user can drive another creator's bot by pasting an id
 * from the public catalog.
 *
 * Reads the id from `:id`, falling back to `:characterId`.
 */
export function requireCharacterOwner(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  if (!req.user) {
    sendError(res, ErrorCodes.UNAUTHORIZED, 'Authentication required', 401);
    return;
  }

  const params = req.params as Record<string, string | undefined>;
  const characterId = params.id ?? params.characterId;
  if (!characterId) {
    sendError(res, ErrorCodes.VALIDATION_ERROR, 'Character id is required', 400);
    return;
  }

  const callerId = req.user.id;

  prisma.character
    .findUnique({ where: { id: characterId }, select: { creatorId: true, status: true } })
    .then((character) => {
      if (!character || character.status === 'DELETED') {
        sendError(res, ErrorCodes.NOT_FOUND, 'Character not found', 404);
        return;
      }
      if (character.creatorId !== callerId) {
        // Same 404 shape as a missing character, so this can't be used to probe
        // which ids exist beyond what the public catalog already shows.
        sendError(res, ErrorCodes.NOT_FOUND, 'Character not found', 404);
        return;
      }
      next();
    })
    .catch((error) => {
      logger.error({ error, characterId }, 'Ownership check failed');
      sendError(res, ErrorCodes.INTERNAL_ERROR, 'Authorization check failed', 500);
    });
}

/**
 * Update user's last active timestamp
 */
export async function updateLastActive(userId: string): Promise<void> {
  try {
    await prisma.user.update({
      where: { id: userId },
      data: { lastActiveAt: new Date() },
    });
  } catch (error) {
    logger.error({ error, userId }, 'Failed to update lastActiveAt');
  }
}
