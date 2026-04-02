import { Router, type IRouter, type Request, type Response } from 'express';
import { z } from 'zod';
import { authService, AuthError, AuthErrorCode } from '../../services/auth.service.js';
import { sendSuccess, sendError, ErrorCodes } from '../../utils/response.js';
import { validate } from '../../middleware/validate.js';
import { authenticateJwt } from '../../middleware/telegramAuth.js';
import { redisAuthRateLimiter } from '../../middleware/rateLimit.js';
import { createChildLogger } from '../../utils/logger.js';
import { isDev } from '../../config/index.js';

const logger = createChildLogger('auth-routes');
const router: IRouter = Router();

// Validation schemas
const loginSchema = z.object({
  initData: z.string().min(1, 'initData is required'),
});

const deviceInfoSchema = z.object({
  platform: z.string().optional(),
  version: z.string().optional(),
  userAgent: z.string().optional(),
});

/**
 * Map AuthError to HTTP response
 */
function handleAuthError(res: Response, error: AuthError): void {
  const errorCodeMap: Record<AuthErrorCode, string> = {
    [AuthErrorCode.INVALID_INIT_DATA]: ErrorCodes.INVALID_TOKEN,
    [AuthErrorCode.EXPIRED_INIT_DATA]: ErrorCodes.TOKEN_EXPIRED,
    [AuthErrorCode.MISSING_USER_DATA]: ErrorCodes.INVALID_TOKEN,
    [AuthErrorCode.USER_BANNED]: ErrorCodes.FORBIDDEN,
    [AuthErrorCode.SESSION_EXPIRED]: ErrorCodes.TOKEN_EXPIRED,
    [AuthErrorCode.INVALID_TOKEN]: ErrorCodes.INVALID_TOKEN,
    [AuthErrorCode.TOO_MANY_SESSIONS]: ErrorCodes.RATE_LIMITED,
    [AuthErrorCode.RATE_LIMITED]: ErrorCodes.RATE_LIMITED,
  };

  sendError(res, errorCodeMap[error.code] ?? ErrorCodes.UNAUTHORIZED, error.message, error.statusCode);
}

/**
 * POST /api/v1/auth/login
 * Authenticate with Telegram initData and get JWT token
 */
router.post(
  '/login',
  redisAuthRateLimiter,
  validate({ body: loginSchema }),
  async (req: Request, res: Response) => {
    try {
      const { initData } = req.body as z.infer<typeof loginSchema>;

      // Extract device info from headers or body
      const deviceInfo = {
        platform: req.headers['x-platform'] as string | undefined,
        version: req.headers['x-app-version'] as string | undefined,
        userAgent: req.headers['user-agent'],
        ipAddress: (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() || req.ip,
      };

      const result = await authService.loginWithTelegram(initData, deviceInfo, {
        maxAgeSeconds: 86400, // 24 hours
      });

      logger.info(
        { userId: result.user.id, isNewUser: result.isNewUser },
        'User login successful'
      );

      sendSuccess(res, {
        accessToken: result.accessToken,
        user: result.user,
        isNewUser: result.isNewUser,
      });
    } catch (error) {
      if (error instanceof AuthError) {
        logger.warn({ code: error.code }, 'Login failed: %s', error.message);
        handleAuthError(res, error);
        return;
      }

      logger.error({ error }, 'Login failed with unexpected error');
      sendError(res, ErrorCodes.INTERNAL_ERROR, 'Login failed', 500);
    }
  }
);

/**
 * POST /api/v1/auth/refresh
 * Refresh access token
 */
router.post(
  '/refresh',
  redisAuthRateLimiter,
  authenticateJwt,
  async (req: Request, res: Response) => {
    try {
      if (!req.sessionToken) {
        sendError(res, ErrorCodes.UNAUTHORIZED, 'Invalid session', 401);
        return;
      }

      // Get the current token from Authorization header
      const authHeader = req.headers.authorization;
      const currentToken = authHeader?.startsWith('Bearer ')
        ? authHeader.substring(7)
        : null;

      if (!currentToken) {
        sendError(res, ErrorCodes.UNAUTHORIZED, 'No token provided', 401);
        return;
      }

      const result = await authService.refreshAccessToken(currentToken);

      sendSuccess(res, {
        accessToken: result.accessToken,
      });
    } catch (error) {
      if (error instanceof AuthError) {
        handleAuthError(res, error);
        return;
      }

      logger.error({ error }, 'Token refresh failed');
      sendError(res, ErrorCodes.INTERNAL_ERROR, 'Refresh failed', 500);
    }
  }
);

/**
 * POST /api/v1/auth/logout
 * Invalidate current session
 */
router.post('/logout', authenticateJwt, async (req: Request, res: Response) => {
  try {
    if (req.sessionToken) {
      await authService.logout(req.sessionToken);
    }

    sendSuccess(res, { message: 'Logged out successfully' });
  } catch (error) {
    logger.error({ error }, 'Logout failed');
    sendError(res, ErrorCodes.INTERNAL_ERROR, 'Logout failed', 500);
  }
});

/**
 * POST /api/v1/auth/logout-all
 * Invalidate all sessions for current user
 */
router.post('/logout-all', authenticateJwt, async (req: Request, res: Response) => {
  try {
    if (!req.user) {
      sendError(res, ErrorCodes.UNAUTHORIZED, 'Not authenticated', 401);
      return;
    }

    const count = await authService.logoutAll(req.user.id);

    sendSuccess(res, {
      message: 'All sessions invalidated',
      sessionsInvalidated: count,
    });
  } catch (error) {
    logger.error({ error }, 'Logout all failed');
    sendError(res, ErrorCodes.INTERNAL_ERROR, 'Logout failed', 500);
  }
});

/**
 * GET /api/v1/auth/me
 * Get current user info
 */
router.get('/me', authenticateJwt, async (req: Request, res: Response) => {
  try {
    if (!req.user) {
      sendError(res, ErrorCodes.UNAUTHORIZED, 'Not authenticated', 401);
      return;
    }

    sendSuccess(res, {
      user: {
        id: req.user.id,
        telegramId: req.user.telegramId.toString(),
        username: req.user.username,
        firstName: req.user.firstName,
        lastName: req.user.lastName,
        avatarUrl: req.user.avatarUrl,
        languageCode: req.user.languageCode,
        isPlus: req.user.isPlus,
        plusExpiresAt: req.user.plusExpiresAt,
        isCreator: req.user.isCreator,
        creatorVerified: req.user.creatorVerified,
        isAdultEnabled: req.user.isAdultEnabled,
        createdAt: req.user.createdAt,
        dailyEnergyUsed: req.user.dailyEnergyUsed,
        bonusEnergy: req.user.bonusEnergy,
      },
    });
  } catch (error) {
    logger.error({ error }, 'Get user failed');
    sendError(res, ErrorCodes.INTERNAL_ERROR, 'Failed to get user', 500);
  }
});

/**
 * GET /api/v1/auth/sessions
 * Get all active sessions for current user
 */
router.get('/sessions', authenticateJwt, async (req: Request, res: Response) => {
  try {
    if (!req.user) {
      sendError(res, ErrorCodes.UNAUTHORIZED, 'Not authenticated', 401);
      return;
    }

    const sessions = await authService.getUserSessions(req.user.id);
    const currentSessionId = req.sessionToken || null;

    sendSuccess(res, {
      sessions: sessions.map((s) => ({
        id: s.id,
        deviceName: s.deviceInfo?.userAgent?.split(' ')[0] || 'Unknown Device',
        deviceType: s.deviceInfo?.platform || null,
        ipAddress: s.deviceInfo?.ipAddress || null,
        lastActiveAt: new Date(s.lastActiveAt).toISOString(),
        createdAt: new Date(s.createdAt).toISOString(),
        isCurrent: s.id === currentSessionId,
      })),
      currentSessionId,
    });
  } catch (error) {
    logger.error({ error }, 'Get sessions failed');
    sendError(res, ErrorCodes.INTERNAL_ERROR, 'Failed to get sessions', 500);
  }
});

/**
 * DELETE /api/v1/auth/sessions/:sessionId
 * Revoke a specific session
 */
router.delete('/sessions/:sessionId', authenticateJwt, async (req: Request<{ sessionId: string }>, res: Response) => {
  try {
    if (!req.user) {
      sendError(res, ErrorCodes.UNAUTHORIZED, 'Not authenticated', 401);
      return;
    }

    const { sessionId } = req.params;

    // Don't allow revoking current session via this endpoint
    if (sessionId === req.sessionToken) {
      sendError(res, ErrorCodes.BAD_REQUEST, 'Cannot revoke current session. Use logout instead.', 400);
      return;
    }

    const success = await authService.revokeSession(req.user.id, sessionId);

    if (!success) {
      sendError(res, ErrorCodes.NOT_FOUND, 'Session not found', 404);
      return;
    }

    sendSuccess(res, { message: 'Session revoked' });
  } catch (error) {
    logger.error({ error }, 'Revoke session failed');
    sendError(res, ErrorCodes.INTERNAL_ERROR, 'Failed to revoke session', 500);
  }
});

/**
 * DELETE /api/v1/auth/sessions
 * Revoke all sessions except current
 */
router.delete('/sessions', authenticateJwt, async (req: Request, res: Response) => {
  try {
    if (!req.user) {
      sendError(res, ErrorCodes.UNAUTHORIZED, 'Not authenticated', 401);
      return;
    }

    const count = await authService.revokeOtherSessions(req.user.id, req.sessionToken || undefined);

    sendSuccess(res, {
      message: 'Other sessions revoked',
      sessionsRevoked: count,
    });
  } catch (error) {
    logger.error({ error }, 'Revoke other sessions failed');
    sendError(res, ErrorCodes.INTERNAL_ERROR, 'Failed to revoke sessions', 500);
  }
});

/**
 * POST /api/v1/auth/activity
 * Record session activity (heartbeat)
 */
router.post('/activity', authenticateJwt, async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.sessionToken) {
      sendError(res, ErrorCodes.UNAUTHORIZED, 'Not authenticated', 401);
      return;
    }

    await authService.updateSessionActivity(req.sessionToken);

    sendSuccess(res, { recorded: true });
  } catch (error) {
    logger.error({ error }, 'Record activity failed');
    sendError(res, ErrorCodes.INTERNAL_ERROR, 'Failed to record activity', 500);
  }
});

/**
 * POST /api/v1/auth/verify
 * Verify if the current token is valid (useful for frontend checks)
 */
router.post('/verify', authenticateJwt, async (req: Request, res: Response) => {
  try {
    if (!req.user) {
      sendError(res, ErrorCodes.UNAUTHORIZED, 'Invalid token', 401);
      return;
    }

    sendSuccess(res, {
      valid: true,
      user: {
        id: req.user.id,
        telegramId: req.user.telegramId.toString(),
        username: req.user.username,
        isPlus: req.user.isPlus,
        isCreator: req.user.isCreator,
      },
    });
  } catch (error) {
    sendError(res, ErrorCodes.UNAUTHORIZED, 'Invalid token', 401);
  }
});

/**
 * POST /api/v1/auth/dev-login
 * Development-only endpoint that creates a test user without Telegram initData.
 * NOT available in production.
 */
if (isDev) {
  router.post('/dev-login', async (req: Request, res: Response) => {
    try {
      const result = await authService.devLogin({
        platform: 'web-dev',
        userAgent: req.headers['user-agent'],
        ipAddress: (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() || req.ip,
      });

      logger.info(
        { userId: result.user.id, isNewUser: result.isNewUser },
        'Dev login successful'
      );

      sendSuccess(res, {
        accessToken: result.accessToken,
        user: result.user,
        isNewUser: result.isNewUser,
      });
    } catch (error) {
      logger.error({ error }, 'Dev login failed');
      sendError(res, ErrorCodes.INTERNAL_ERROR, 'Dev login failed', 500);
    }
  });
}

export default router;
