import Redis from 'ioredis';
import { env } from '../config/index.js';
import { logger } from './logger.js';

const redisLogger = logger.child({ module: 'redis' });

export const redis = new Redis(env.REDIS_URL, {
  maxRetriesPerRequest: 3,
  retryStrategy(times): number {
    const delay = Math.min(times * 50, 2000);
    return delay;
  },
  reconnectOnError(err): boolean {
    const targetError = 'READONLY';
    if (err.message.includes(targetError)) {
      return true;
    }
    return false;
  },
});

redis.on('connect', () => {
  redisLogger.info('✅ Redis connected');
});

redis.on('error', (error) => {
  redisLogger.error({ error }, '❌ Redis connection error');
});

redis.on('reconnecting', () => {
  redisLogger.warn('Redis reconnecting...');
});

export async function connectRedis(): Promise<void> {
  if (redis.status === 'ready') {
    return;
  }

  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      reject(new Error('Redis connection timeout'));
    }, 10000);

    redis.once('ready', () => {
      clearTimeout(timeout);
      resolve();
    });

    redis.once('error', (error) => {
      clearTimeout(timeout);
      reject(error);
    });
  });
}

export async function disconnectRedis(): Promise<void> {
  await redis.quit();
  redisLogger.info('Redis disconnected');
}

// Cache utilities
export const cache = {
  async get<T>(key: string): Promise<T | null> {
    const value = await redis.get(key);
    if (!value) return null;
    try {
      return JSON.parse(value) as T;
    } catch {
      return value as T;
    }
  },

  async set(key: string, value: unknown, ttlSeconds?: number): Promise<void> {
    const serialized = typeof value === 'string' ? value : JSON.stringify(value);
    if (ttlSeconds) {
      await redis.setex(key, ttlSeconds, serialized);
    } else {
      await redis.set(key, serialized);
    }
  },

  async del(key: string): Promise<void> {
    await redis.del(key);
  },

  async exists(key: string): Promise<boolean> {
    const result = await redis.exists(key);
    return result === 1;
  },

  async incr(key: string): Promise<number> {
    return redis.incr(key);
  },

  async expire(key: string, ttlSeconds: number): Promise<void> {
    await redis.expire(key, ttlSeconds);
  },
};
