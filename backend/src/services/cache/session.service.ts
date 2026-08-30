import { redis } from '../../utils/redis.js';
import { CacheKeys, CacheTTL } from './keys.js';
import { createChildLogger } from '../../utils/logger.js';
import crypto from 'crypto';

const logger = createChildLogger('session-service');

export interface DeviceInfo {
  platform?: string;
  version?: string;
  userAgent?: string;
  ipAddress?: string;
}

export interface SessionData {
  userId: string;
  telegramId: string;
  username?: string;
  firstName: string;
  isPlus: boolean;
  isCreator: boolean;
  createdAt: number;
  lastActiveAt: number;
  expiresAt: number;
  deviceInfo?: DeviceInfo;
}

export interface CreateSessionInput {
  userId: string;
  telegramId: string;
  username?: string;
  firstName: string;
  isPlus: boolean;
  isCreator: boolean;
  deviceInfo?: DeviceInfo;
}

class SessionService {
  /**
   * Create a new session for a user
   */
  async createSession(input: CreateSessionInput): Promise<{ token: string; session: SessionData }> {
    const token = this.generateToken();
    const now = Date.now();

    const session: SessionData = {
      ...input,
      createdAt: now,
      lastActiveAt: now,
      expiresAt: now + CacheTTL.SESSION * 1000,
    };

    // Store session by token
    const tokenKey = CacheKeys.sessionByToken(token);
    await redis.setex(tokenKey, CacheTTL.SESSION, JSON.stringify(session));

    // Store reference from userId to token (for listing/invalidating sessions)
    const userSessionKey = CacheKeys.session(input.userId);
    await redis.sadd(userSessionKey, token);
    await redis.expire(userSessionKey, CacheTTL.SESSION);

    logger.info({ userId: input.userId }, 'Session created');

    return { token, session };
  }

  /**
   * Get session by token
   */
  async getSession(token: string): Promise<SessionData | null> {
    const key = CacheKeys.sessionByToken(token);
    const data = await redis.get(key);

    if (!data) {
      return null;
    }

    try {
      const session = JSON.parse(data) as SessionData;

      // Check if expired
      if (session.expiresAt < Date.now()) {
        await this.invalidateSession(token);
        return null;
      }

      return session;
    } catch (error) {
      logger.error({ error, token }, 'Failed to parse session data');
      return null;
    }
  }

  /**
   * Update session activity timestamp
   */
  async touchSession(token: string): Promise<void> {
    const session = await this.getSession(token);
    if (!session) return;

    session.lastActiveAt = Date.now();

    const key = CacheKeys.sessionByToken(token);
    const ttl = await redis.ttl(key);

    if (ttl > 0) {
      // XX: write only if the key still exists. A plain SETEX here reads the
      // TTL and writes afterwards, so a concurrent logout landing in between
      // would be undone — the write RESURRECTS the session it just deleted.
      await redis.set(key, JSON.stringify(session), 'EX', ttl, 'XX');
    }
  }

  /**
   * Refresh session - extend expiration
   */
  async refreshSession(token: string): Promise<SessionData | null> {
    const session = await this.getSession(token);
    if (!session) return null;

    const now = Date.now();
    session.lastActiveAt = now;
    session.expiresAt = now + CacheTTL.SESSION * 1000;

    const key = CacheKeys.sessionByToken(token);
    await redis.setex(key, CacheTTL.SESSION, JSON.stringify(session));

    // Extend user sessions set
    const userSessionKey = CacheKeys.session(session.userId);
    await redis.expire(userSessionKey, CacheTTL.SESSION);

    logger.debug({ userId: session.userId }, 'Session refreshed');

    return session;
  }

  /**
   * Update session data (e.g., when user upgrades to Plus)
   */
  async updateSession(
    token: string,
    updates: Partial<Pick<SessionData, 'isPlus' | 'isCreator' | 'username'>>
  ): Promise<SessionData | null> {
    const session = await this.getSession(token);
    if (!session) return null;

    const updatedSession: SessionData = {
      ...session,
      ...updates,
      lastActiveAt: Date.now(),
    };

    const key = CacheKeys.sessionByToken(token);
    const ttl = await redis.ttl(key);

    if (ttl > 0) {
      await redis.setex(key, ttl, JSON.stringify(updatedSession));
    }

    return updatedSession;
  }

  /**
   * Invalidate a specific session
   */
  async invalidateSession(token: string): Promise<void> {
    const session = await this.getSession(token);

    // Remove token
    const tokenKey = CacheKeys.sessionByToken(token);
    await redis.del(tokenKey);

    // Remove from user's session set
    if (session) {
      const userSessionKey = CacheKeys.session(session.userId);
      await redis.srem(userSessionKey, token);
    }

    logger.info('Session invalidated');
  }

  /**
   * Invalidate all sessions for a user (logout everywhere)
   */
  async invalidateAllUserSessions(userId: string): Promise<number> {
    const userSessionKey = CacheKeys.session(userId);
    const tokens = await redis.smembers(userSessionKey);

    if (tokens.length === 0) {
      return 0;
    }

    // Delete all session tokens
    const pipeline = redis.pipeline();
    for (const token of tokens) {
      pipeline.del(CacheKeys.sessionByToken(token));
    }
    pipeline.del(userSessionKey);
    await pipeline.exec();

    logger.info({ userId, count: tokens.length }, 'All user sessions invalidated');

    return tokens.length;
  }

  /**
   * Get all active sessions for a user
   */
  async getUserSessions(userId: string): Promise<SessionData[]> {
    const userSessionKey = CacheKeys.session(userId);
    const tokens = await redis.smembers(userSessionKey);

    const sessions: SessionData[] = [];

    for (const token of tokens) {
      const session = await this.getSession(token);
      if (session) {
        sessions.push(session);
      } else {
        // Clean up invalid token
        await redis.srem(userSessionKey, token);
      }
    }

    return sessions;
  }

  /**
   * Count active sessions for a user
   */
  async countUserSessions(userId: string): Promise<number> {
    const userSessionKey = CacheKeys.session(userId);
    return redis.scard(userSessionKey);
  }

  /**
   * Generate a secure random token
   */
  private generateToken(): string {
    return crypto.randomBytes(32).toString('base64url');
  }
}

export const sessionService = new SessionService();
