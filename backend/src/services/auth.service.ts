import { prisma } from '../utils/db.js';
import {
  validateAndParseInitData,
  getAvatarUrl,
  type TelegramUser,
} from '../utils/telegram.js';
import { generateToken, verifyToken, type JwtPayload } from '../utils/jwt.js';
import { sessionService, type SessionData, type DeviceInfo } from './cache/session.service.js';
import { redis } from '../utils/redis.js';
import { CacheKeys } from './cache/keys.js';
import { createChildLogger } from '../utils/logger.js';
import { DEFAULT_FREE_ENERGY } from './user.service.js';
import type { User } from '@prisma/client';

export type { DeviceInfo };

const logger = createChildLogger('auth-service');

// Auth error types
export class AuthError extends Error {
  constructor(
    message: string,
    public code: AuthErrorCode,
    public statusCode: number = 401
  ) {
    super(message);
    this.name = 'AuthError';
  }
}

export enum AuthErrorCode {
  INVALID_INIT_DATA = 'INVALID_INIT_DATA',
  EXPIRED_INIT_DATA = 'EXPIRED_INIT_DATA',
  MISSING_USER_DATA = 'MISSING_USER_DATA',
  USER_BANNED = 'USER_BANNED',
  SESSION_EXPIRED = 'SESSION_EXPIRED',
  INVALID_TOKEN = 'INVALID_TOKEN',
  TOO_MANY_SESSIONS = 'TOO_MANY_SESSIONS',
  RATE_LIMITED = 'RATE_LIMITED',
}

export interface LoginResult {
  accessToken: string;
  user: AuthUser;
  session: SessionData;
  isNewUser: boolean;
}

export interface AuthUser {
  id: string;
  telegramId: string;
  username: string | null;
  firstName: string;
  lastName: string | null;
  avatarUrl: string | null;
  languageCode: string;
  isPlus: boolean;
  plusExpiresAt: Date | null;
  isCreator: boolean;
  creatorVerified: boolean;
  isAdultEnabled: boolean;
  createdAt: Date;
}

class AuthService {
  private readonly MAX_SESSIONS_PER_USER = 5;
  private readonly MAX_LOGIN_ATTEMPTS = 10;
  private readonly LOGIN_ATTEMPT_WINDOW = 300; // 5 minutes

  /**
   * Authenticate user with Telegram initData
   */
  async loginWithTelegram(
    initData: string,
    deviceInfo?: DeviceInfo,
    options: { maxAgeSeconds?: number } = {}
  ): Promise<LoginResult> {
    // Validate and parse initData
    const { valid, data, error } = validateAndParseInitData(initData, {
      maxAgeSeconds: options.maxAgeSeconds ?? 86400, // 24 hours default
    });

    if (!valid || !data) {
      throw new AuthError(
        error ?? 'Invalid initData',
        data ? AuthErrorCode.EXPIRED_INIT_DATA : AuthErrorCode.INVALID_INIT_DATA
      );
    }

    if (!data.user) {
      throw new AuthError('No user data in initData', AuthErrorCode.MISSING_USER_DATA);
    }

    const telegramUser = data.user;

    // Check rate limiting
    await this.checkLoginRateLimit(telegramUser.id.toString());

    // Find or create user
    const { user, isNewUser } = await this.findOrCreateUser(telegramUser);

    // Check if banned
    if (user.isBanned) {
      throw new AuthError('Account suspended', AuthErrorCode.USER_BANNED, 403);
    }

    // Enforce session limit
    await this.enforceSessionLimit(user.id);

    // Create session
    const { token: sessionToken, session } = await sessionService.createSession({
      userId: user.id,
      telegramId: telegramUser.id.toString(),
      username: telegramUser.username,
      firstName: telegramUser.first_name,
      isPlus: user.isPlus,
      isCreator: user.isCreator,
      deviceInfo: deviceInfo
        ? {
            platform: deviceInfo.platform,
            version: deviceInfo.version,
            userAgent: deviceInfo.userAgent,
            ipAddress: deviceInfo.ipAddress,
          }
        : undefined,
    });

    // Generate JWT
    const accessToken = generateToken({
      userId: user.id,
      telegramId: telegramUser.id.toString(),
      sessionId: sessionToken,
    });

    // Record successful login
    await this.recordLoginAttempt(telegramUser.id.toString(), true);

    logger.info(
      { userId: user.id, telegramId: telegramUser.id, isNewUser },
      'User authenticated'
    );

    return {
      accessToken,
      user: this.mapUserToAuthUser(user),
      session,
      isNewUser,
    };
  }

  /**
   * Verify JWT token and return session
   */
  async verifyAccessToken(token: string): Promise<{
    payload: JwtPayload;
    session: SessionData;
    user: User;
  }> {
    const payload = verifyToken(token);
    if (!payload) {
      throw new AuthError('Invalid token', AuthErrorCode.INVALID_TOKEN);
    }

    // Verify session exists
    if (!payload.sessionId) {
      throw new AuthError('Invalid token structure', AuthErrorCode.INVALID_TOKEN);
    }

    const session = await sessionService.getSession(payload.sessionId);
    if (!session) {
      throw new AuthError('Session expired', AuthErrorCode.SESSION_EXPIRED);
    }

    // Get user from database
    const user = await prisma.user.findUnique({
      where: { id: payload.userId },
    });

    if (!user) {
      throw new AuthError('User not found', AuthErrorCode.INVALID_TOKEN);
    }

    if (user.isBanned) {
      await sessionService.invalidateSession(payload.sessionId);
      throw new AuthError('Account suspended', AuthErrorCode.USER_BANNED, 403);
    }

    // Touch session to update last active
    await sessionService.touchSession(payload.sessionId);

    return { payload, session, user };
  }

  /**
   * Refresh access token
   */
  async refreshAccessToken(currentToken: string): Promise<{
    accessToken: string;
    session: SessionData;
  }> {
    const payload = verifyToken(currentToken);
    if (!payload?.sessionId) {
      throw new AuthError('Invalid token', AuthErrorCode.INVALID_TOKEN);
    }

    const session = await sessionService.refreshSession(payload.sessionId);
    if (!session) {
      throw new AuthError('Session expired', AuthErrorCode.SESSION_EXPIRED);
    }

    const accessToken = generateToken({
      userId: session.userId,
      telegramId: session.telegramId,
      sessionId: payload.sessionId,
    });

    return { accessToken, session };
  }

  /**
   * Logout - invalidate current session
   */
  async logout(sessionToken: string): Promise<void> {
    await sessionService.invalidateSession(sessionToken);
    logger.debug('User logged out');
  }

  /**
   * Logout all sessions
   */
  async logoutAll(userId: string): Promise<number> {
    const count = await sessionService.invalidateAllUserSessions(userId);
    logger.info({ userId, count }, 'All sessions invalidated');
    return count;
  }

  /**
   * Get all active sessions for user
   */
  async getUserSessions(userId: string): Promise<(SessionData & { id: string })[]> {
    const sessions = await sessionService.getUserSessions(userId);
    const userSessionKey = CacheKeys.session(userId);
    const tokens = await redis.smembers(userSessionKey);

    // Map sessions with their token IDs
    const sessionsWithIds: (SessionData & { id: string })[] = [];

    for (const token of tokens) {
      const session = await sessionService.getSession(token);
      if (session) {
        sessionsWithIds.push({
          ...session,
          id: token,
        });
      }
    }

    return sessionsWithIds;
  }

  /**
   * Revoke a specific session
   */
  async revokeSession(userId: string, sessionId: string): Promise<boolean> {
    const session = await sessionService.getSession(sessionId);

    // Check if session exists and belongs to user
    if (!session || session.userId !== userId) {
      return false;
    }

    await sessionService.invalidateSession(sessionId);
    logger.info({ userId, sessionId }, 'Session revoked');
    return true;
  }

  /**
   * Revoke all sessions except the current one
   */
  async revokeOtherSessions(userId: string, currentSessionId?: string): Promise<number> {
    const userSessionKey = CacheKeys.session(userId);
    const tokens = await redis.smembers(userSessionKey);

    let count = 0;
    for (const token of tokens) {
      if (token !== currentSessionId) {
        await sessionService.invalidateSession(token);
        count++;
      }
    }

    logger.info({ userId, count, currentSessionId }, 'Other sessions revoked');
    return count;
  }

  /**
   * Update session activity (heartbeat)
   */
  async updateSessionActivity(sessionId: string): Promise<void> {
    await sessionService.touchSession(sessionId);
  }

  /**
   * Update session when user status changes (e.g., becomes Plus)
   */
  async syncUserSessionStatus(userId: string, updates: { isPlus?: boolean; isCreator?: boolean }): Promise<void> {
    const sessions = await sessionService.getUserSessions(userId);

    for (const session of sessions) {
      // Get the session token from the user's session set
      const userSessionKey = CacheKeys.session(userId);
      const tokens = await redis.smembers(userSessionKey);

      for (const token of tokens) {
        await sessionService.updateSession(token, updates);
      }
    }
  }

  /**
   * Find or create user from Telegram data
   */
  private async findOrCreateUser(
    telegramUser: TelegramUser
  ): Promise<{ user: User; isNewUser: boolean }> {
    const telegramId = BigInt(telegramUser.id);

    let user = await prisma.user.findUnique({
      where: { telegramId },
    });

    if (!user) {
      // Create new user with welcome bonus energy
      user = await prisma.user.create({
        data: {
          telegramId,
          username: telegramUser.username,
          firstName: telegramUser.first_name,
          lastName: telegramUser.last_name,
          avatarUrl: getAvatarUrl(telegramUser),
          languageCode: telegramUser.language_code ?? 'en',
          bonusEnergy: DEFAULT_FREE_ENERGY, // 50 free messages for new users
        },
      });

      logger.info({ userId: user.id, telegramId: telegramUser.id }, 'New user created');
      return { user, isNewUser: true };
    }

    // Update existing user's Telegram info
    user = await prisma.user.update({
      where: { id: user.id },
      data: {
        username: telegramUser.username,
        firstName: telegramUser.first_name,
        lastName: telegramUser.last_name,
        avatarUrl: getAvatarUrl(telegramUser) ?? user.avatarUrl,
        languageCode: telegramUser.language_code ?? user.languageCode,
        lastActiveAt: new Date(),
      },
    });

    return { user, isNewUser: false };
  }

  /**
   * Enforce maximum sessions per user
   */
  private async enforceSessionLimit(userId: string): Promise<void> {
    const sessionCount = await sessionService.countUserSessions(userId);

    if (sessionCount >= this.MAX_SESSIONS_PER_USER) {
      // Get all sessions and remove the oldest ones
      const sessions = await sessionService.getUserSessions(userId);
      const sortedSessions = sessions.sort((a, b) => a.createdAt - b.createdAt);

      // Remove oldest sessions to make room
      const sessionsToRemove = sortedSessions.slice(
        0,
        sessionCount - this.MAX_SESSIONS_PER_USER + 1
      );

      const userSessionKey = CacheKeys.session(userId);
      const tokens = await redis.smembers(userSessionKey);

      for (const session of sessionsToRemove) {
        // Find and invalidate token for this session
        for (const token of tokens) {
          const tokenSession = await sessionService.getSession(token);
          if (tokenSession?.createdAt === session.createdAt) {
            await sessionService.invalidateSession(token);
            break;
          }
        }
      }

      logger.debug(
        { userId, removed: sessionsToRemove.length },
        'Old sessions removed due to limit'
      );
    }
  }

  /**
   * Check login rate limit
   */
  private async checkLoginRateLimit(telegramId: string): Promise<void> {
    const key = CacheKeys.loginAttempts(telegramId);
    const attempts = await redis.get(key);
    const count = attempts ? parseInt(attempts, 10) : 0;

    if (count >= this.MAX_LOGIN_ATTEMPTS) {
      throw new AuthError(
        'Too many login attempts, please try again later',
        AuthErrorCode.RATE_LIMITED,
        429
      );
    }
  }

  /**
   * Record login attempt
   */
  private async recordLoginAttempt(telegramId: string, success: boolean): Promise<void> {
    const key = CacheKeys.loginAttempts(telegramId);

    if (success) {
      // Reset on success
      await redis.del(key);
    } else {
      // Increment on failure
      const count = await redis.incr(key);
      if (count === 1) {
        await redis.expire(key, this.LOGIN_ATTEMPT_WINDOW);
      }
    }
  }

  /**
   * Development-only login that creates/finds a test user without Telegram initData.
   * Uses a fixed telegramId so the same dev user is reused across restarts.
   */
  async devLogin(deviceInfo?: DeviceInfo): Promise<LoginResult> {
    const DEV_TELEGRAM_ID = BigInt(999999999);

    let user = await prisma.user.findUnique({
      where: { telegramId: DEV_TELEGRAM_ID },
    });

    let isNewUser = false;

    if (!user) {
      user = await prisma.user.create({
        data: {
          telegramId: DEV_TELEGRAM_ID,
          username: 'dev_user',
          firstName: 'Dev',
          lastName: 'User',
          languageCode: 'en',
          isCreator: true,
          bonusEnergy: DEFAULT_FREE_ENERGY,
        },
      });
      isNewUser = true;
      logger.info({ userId: user.id }, 'Dev user created');
    }

    await this.enforceSessionLimit(user.id);

    const { token: sessionToken, session } = await sessionService.createSession({
      userId: user.id,
      telegramId: DEV_TELEGRAM_ID.toString(),
      username: 'dev_user',
      firstName: 'Dev',
      isPlus: user.isPlus,
      isCreator: user.isCreator,
      deviceInfo: deviceInfo
        ? {
            platform: deviceInfo.platform,
            version: deviceInfo.version,
            userAgent: deviceInfo.userAgent,
            ipAddress: deviceInfo.ipAddress,
          }
        : undefined,
    });

    const accessToken = generateToken({
      userId: user.id,
      telegramId: DEV_TELEGRAM_ID.toString(),
      sessionId: sessionToken,
    });

    return {
      accessToken,
      user: this.mapUserToAuthUser(user),
      session,
      isNewUser,
    };
  }

  /**
   * Map database User to AuthUser response
   */
  private mapUserToAuthUser(user: User): AuthUser {
    return {
      id: user.id,
      telegramId: user.telegramId.toString(),
      username: user.username,
      firstName: user.firstName,
      lastName: user.lastName,
      avatarUrl: user.avatarUrl,
      languageCode: user.languageCode,
      isPlus: user.isPlus,
      plusExpiresAt: user.plusExpiresAt,
      isCreator: user.isCreator,
      creatorVerified: user.creatorVerified,
      isAdultEnabled: user.isAdultEnabled,
      createdAt: user.createdAt,
    };
  }
}

export const authService = new AuthService();
