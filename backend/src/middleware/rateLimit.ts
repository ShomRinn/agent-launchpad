import rateLimit from 'express-rate-limit';
import type { Request, Response, NextFunction } from 'express';
import { env } from '../config/index.js';
import { sendError, ErrorCodes } from '../utils/response.js';
import { redis } from '../utils/redis.js';
import { CacheKeys } from '../services/cache/keys.js';
import { createChildLogger } from '../utils/logger.js';
import { verifyToken } from '../utils/jwt.js';

const logger = createChildLogger('rate-limit');

/**
 * Telegram delivers every character bot's updates to this process, all from a
 * small set of Telegram IPs. Counting those against the same per-IP bucket as
 * browser traffic throttles the entire bot fleet as soon as it is busy. The
 * webhooks authenticate with a per-character HMAC secret and are rate-limited
 * upstream by Telegram itself.
 */
function isTelegramWebhook(req: Request): boolean {
  return req.path.startsWith('/api/v1/bots/webhook/') || req.path === '/api/v1/payments/webhook';
}

/**
 * Identify the caller for rate limiting.
 *
 * This runs before authenticateJwt, so `req.user` is not populated yet. It
 * used to read `req.telegramUserId`, a field nothing in the codebase ever
 * assigns — so every request fell through to the IP, and all users behind one
 * NAT (or the whole test suite) shared a single 100/60s bucket.
 *
 * Verifying the bearer token here is just an HMAC check, and it gives a real
 * per-user key. Anonymous traffic still falls back to the IP.
 */
function rateLimitKey(req: Request): string {
  const header = req.headers.authorization;
  if (header?.startsWith('Bearer ')) {
    const payload = verifyToken(header.slice(7));
    if (payload?.userId) return `user:${payload.userId}`;
  }
  return `ip:${req.ip ?? 'unknown'}`;
}

export const globalRateLimiter = rateLimit({
  windowMs: env.RATE_LIMIT_WINDOW_MS,
  max: env.RATE_LIMIT_MAX_REQUESTS,
  standardHeaders: true,
  legacyHeaders: false,
  skip: isTelegramWebhook,
  keyGenerator: rateLimitKey,
  handler: (_req: Request, res: Response): void => {
    sendError(res, ErrorCodes.RATE_LIMITED, 'Too many requests, please try again later', 429);
  },
});

// Stricter rate limit for auth endpoints (using express-rate-limit for simplicity)
export const authRateLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req: Request): string => {
    return req.ip ?? 'unknown';
  },
  handler: (_req: Request, res: Response): void => {
    sendError(res, ErrorCodes.RATE_LIMITED, 'Too many auth attempts, please try again later', 429);
  },
});

/**
 * The voice routes are unauthenticated and call a metered TTS provider on a
 * cache miss, so they need their own much tighter bucket than the global one.
 */
export const voiceRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: rateLimitKey,
  handler: (_req: Request, res: Response): void => {
    sendError(res, ErrorCodes.RATE_LIMITED, 'Too many voice requests, please try again later', 429);
  },
});

// Stricter rate limit for payment endpoints
export const paymentRateLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (_req: Request, res: Response): void => {
    sendError(res, ErrorCodes.RATE_LIMITED, 'Too many payment requests, please try again later', 429);
  },
});

/**
 * Redis-backed sliding window rate limiter for auth endpoints
 * More accurate than express-rate-limit for distributed systems
 */
export interface SlidingWindowRateLimiterOptions {
  windowMs: number;
  maxRequests: number;
  keyPrefix: string;
  message?: string;
}

export function createSlidingWindowRateLimiter(options: SlidingWindowRateLimiterOptions) {
  const { windowMs, maxRequests, keyPrefix, message = 'Too many requests' } = options;
  const windowSeconds = Math.ceil(windowMs / 1000);

  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const identifier = req.ip ?? 'unknown';
    const key = CacheKeys.rateLimit(identifier, keyPrefix);
    const now = Date.now();
    const windowStart = now - windowMs;

    try {
      // Use Redis sorted set for sliding window
      const pipeline = redis.pipeline();

      // Remove old entries outside the window
      pipeline.zremrangebyscore(key, 0, windowStart);

      // Count current requests in window
      pipeline.zcard(key);

      // Add current request
      pipeline.zadd(key, now, `${now}-${Math.random()}`);

      // Set expiry on the key
      pipeline.expire(key, windowSeconds);

      const results = await pipeline.exec();
      const requestCount = (results?.[1]?.[1] as number) ?? 0;

      // Set rate limit headers
      res.setHeader('X-RateLimit-Limit', maxRequests);
      res.setHeader('X-RateLimit-Remaining', Math.max(0, maxRequests - requestCount - 1));
      res.setHeader('X-RateLimit-Reset', Math.ceil((now + windowMs) / 1000));

      if (requestCount >= maxRequests) {
        logger.warn({ identifier, requestCount, maxRequests }, 'Rate limit exceeded');
        sendError(res, ErrorCodes.RATE_LIMITED, message, 429);
        return;
      }

      next();
    } catch (error) {
      // On Redis error, allow the request but log the error
      logger.error({ error }, 'Rate limiter error, allowing request');
      next();
    }
  };
}

/**
 * Redis-backed rate limiter specifically for login attempts
 * Tracks by Telegram ID extracted from initData
 */
export async function checkLoginRateLimit(
  telegramId: string,
  maxAttempts: number = 10,
  windowSeconds: number = 300
): Promise<{ allowed: boolean; remaining: number; resetAt: number }> {
  const key = CacheKeys.loginAttempts(telegramId);
  const now = Date.now();

  try {
    const count = await redis.get(key);
    const currentCount = count ? parseInt(count, 10) : 0;

    if (currentCount >= maxAttempts) {
      const ttl = await redis.ttl(key);
      return {
        allowed: false,
        remaining: 0,
        resetAt: now + ttl * 1000,
      };
    }

    return {
      allowed: true,
      remaining: maxAttempts - currentCount - 1,
      resetAt: now + windowSeconds * 1000,
    };
  } catch (error) {
    logger.error({ error }, 'Login rate limit check error');
    // Allow on error
    return { allowed: true, remaining: maxAttempts, resetAt: now };
  }
}

/**
 * Record a login attempt (success or failure)
 */
export async function recordLoginAttempt(
  telegramId: string,
  success: boolean,
  windowSeconds: number = 300
): Promise<void> {
  const key = CacheKeys.loginAttempts(telegramId);

  try {
    if (success) {
      // Clear attempts on successful login
      await redis.del(key);
    } else {
      // Increment failed attempts
      const count = await redis.incr(key);
      if (count === 1) {
        await redis.expire(key, windowSeconds);
      }
    }
  } catch (error) {
    logger.error({ error }, 'Record login attempt error');
  }
}

// Pre-configured rate limiters
export const redisAuthRateLimiter = createSlidingWindowRateLimiter({
  windowMs: 60 * 1000, // 1 minute
  maxRequests: 10,
  keyPrefix: 'auth',
  message: 'Too many auth attempts, please try again later',
});

export const redisApiRateLimiter = createSlidingWindowRateLimiter({
  windowMs: 60 * 1000, // 1 minute
  maxRequests: 100,
  keyPrefix: 'api',
  message: 'Too many requests, please try again later',
});
