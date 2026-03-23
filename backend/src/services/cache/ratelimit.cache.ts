import { redis } from '../../utils/redis.js';
import { CacheKeys, CacheTTL } from './keys.js';
import { createChildLogger } from '../../utils/logger.js';

const logger = createChildLogger('ratelimit-cache');

export interface RateLimitInfo {
  remaining: number;
  limit: number;
  reset: number; // Unix timestamp when limit resets
}

export interface RateLimitConfig {
  limit: number;
  windowMs: number;
}

// Default rate limit configurations
export const RateLimitConfigs = {
  global: { limit: 100, windowMs: 60000 }, // 100 requests per minute
  auth: { limit: 10, windowMs: 60000 }, // 10 auth attempts per minute
  payment: { limit: 20, windowMs: 60000 }, // 20 payment requests per minute
  message: { limit: 30, windowMs: 60000 }, // 30 messages per minute
  search: { limit: 50, windowMs: 60000 }, // 50 searches per minute
  characterCreate: { limit: 5, windowMs: 3600000 }, // 5 character creates per hour
} as const;

class RateLimitCacheService {
  /**
   * Check and consume rate limit
   * Returns remaining count, or -1 if limit exceeded
   */
  async checkAndConsume(
    identifier: string,
    endpoint: string,
    config: RateLimitConfig = RateLimitConfigs.global
  ): Promise<RateLimitInfo> {
    const key = CacheKeys.rateLimit(identifier, endpoint);
    const windowSeconds = Math.ceil(config.windowMs / 1000);

    // Use Lua script for atomic operation
    const script = `
      local current = redis.call('INCR', KEYS[1])
      if current == 1 then
        redis.call('EXPIRE', KEYS[1], ARGV[1])
      end
      local ttl = redis.call('TTL', KEYS[1])
      return {current, ttl}
    `;

    const result = await redis.eval(script, 1, key, windowSeconds) as [number, number];
    const [count, ttl] = result;

    const remaining = Math.max(0, config.limit - count);
    const reset = Date.now() + (ttl > 0 ? ttl * 1000 : config.windowMs);

    if (count > config.limit) {
      logger.warn({ identifier, endpoint, count, limit: config.limit }, 'Rate limit exceeded');
    }

    return {
      remaining,
      limit: config.limit,
      reset,
    };
  }

  /**
   * Check rate limit without consuming
   */
  async check(
    identifier: string,
    endpoint: string,
    config: RateLimitConfig = RateLimitConfigs.global
  ): Promise<RateLimitInfo> {
    const key = CacheKeys.rateLimit(identifier, endpoint);

    const count = await redis.get(key);
    const ttl = await redis.ttl(key);

    const currentCount = count ? parseInt(count, 10) : 0;
    const remaining = Math.max(0, config.limit - currentCount);
    const reset = ttl > 0 ? Date.now() + ttl * 1000 : Date.now() + config.windowMs;

    return {
      remaining,
      limit: config.limit,
      reset,
    };
  }

  /**
   * Reset rate limit for identifier
   */
  async reset(identifier: string, endpoint: string): Promise<void> {
    const key = CacheKeys.rateLimit(identifier, endpoint);
    await redis.del(key);
  }

  /**
   * Check global rate limit
   */
  async checkGlobal(identifier: string): Promise<RateLimitInfo> {
    const key = CacheKeys.rateLimitGlobal(identifier);
    const config = RateLimitConfigs.global;

    const count = await redis.get(key);
    const ttl = await redis.ttl(key);

    const currentCount = count ? parseInt(count, 10) : 0;
    const remaining = Math.max(0, config.limit - currentCount);
    const reset = ttl > 0 ? Date.now() + ttl * 1000 : Date.now() + config.windowMs;

    return {
      remaining,
      limit: config.limit,
      reset,
    };
  }

  /**
   * Consume global rate limit
   */
  async consumeGlobal(identifier: string): Promise<RateLimitInfo> {
    return this.checkAndConsume(identifier, 'global', RateLimitConfigs.global);
  }

  /**
   * Check if rate limited
   */
  async isRateLimited(
    identifier: string,
    endpoint: string,
    config: RateLimitConfig = RateLimitConfigs.global
  ): Promise<boolean> {
    const info = await this.check(identifier, endpoint, config);
    return info.remaining <= 0;
  }

  /**
   * Get rate limit headers for HTTP response
   */
  getHeaders(info: RateLimitInfo): Record<string, string> {
    return {
      'X-RateLimit-Limit': info.limit.toString(),
      'X-RateLimit-Remaining': info.remaining.toString(),
      'X-RateLimit-Reset': Math.ceil(info.reset / 1000).toString(),
    };
  }
}

export const rateLimitCache = new RateLimitCacheService();
