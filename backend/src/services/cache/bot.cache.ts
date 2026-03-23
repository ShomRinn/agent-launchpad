import { redis } from '../../utils/redis.js';
import { CacheKeys, CacheTTL } from './keys.js';
import { pubsub } from './pubsub.service.js';
import { createChildLogger } from '../../utils/logger.js';
import type { BotStatus } from '@prisma/client';

const logger = createChildLogger('bot-cache');

export interface CachedBotInstance {
  characterId: string;
  botId: string;
  botUsername: string;
  status: BotStatus;
  lastHeartbeat: number;
  startedAt: number | null;
  processId: string | null;
  hostNode: string | null;
  activeUsers: number;
  messagesPerMin: number;
  avgResponseMs: number;
  lastError: string | null;
  lastErrorAt: number | null;
}

export interface BotHeartbeatData {
  activeUsers: number;
  messagesPerMin: number;
  avgResponseMs: number;
  memoryUsage?: number;
  cpuUsage?: number;
}

class BotCacheService {
  /**
   * Get bot instance from cache
   */
  async getBotInstance(characterId: string): Promise<CachedBotInstance | null> {
    const key = CacheKeys.botInstance(characterId);
    const data = await redis.get(key);

    if (!data) {
      return null;
    }

    try {
      return JSON.parse(data) as CachedBotInstance;
    } catch (error) {
      logger.error({ error, characterId }, 'Failed to parse cached bot instance');
      return null;
    }
  }

  /**
   * Cache bot instance
   */
  async setBotInstance(instance: CachedBotInstance): Promise<void> {
    const key = CacheKeys.botInstance(instance.characterId);
    await redis.setex(key, CacheTTL.BOT_STATUS * 2, JSON.stringify(instance));

    // Also update status key for quick lookups
    await this.setStatus(instance.characterId, instance.status);

    // Add to active bots set if online
    if (instance.status === 'ONLINE' || instance.status === 'STARTING') {
      await redis.sadd(CacheKeys.activeBots(), instance.characterId);
    } else {
      await redis.srem(CacheKeys.activeBots(), instance.characterId);
    }
  }

  /**
   * Get bot status (quick lookup)
   */
  async getStatus(characterId: string): Promise<BotStatus | null> {
    const key = CacheKeys.botStatus(characterId);
    const status = await redis.get(key);
    return status as BotStatus | null;
  }

  /**
   * Set bot status and publish event
   */
  async setStatus(
    characterId: string,
    status: BotStatus,
    previousStatus?: BotStatus,
    error?: string
  ): Promise<void> {
    const key = CacheKeys.botStatus(characterId);
    await redis.setex(key, CacheTTL.BOT_STATUS, status);

    // Update heartbeat timestamp
    await this.updateHeartbeat(characterId);

    // Get bot instance for botId
    const instance = await this.getBotInstance(characterId);

    // Publish status change event
    const event: Parameters<typeof pubsub.publishBotStatus>[0] = {
      characterId,
      botId: instance?.botId ?? characterId,
      status,
    };
    if (previousStatus !== undefined) {
      event.previousStatus = previousStatus;
    }
    if (error !== undefined) {
      event.error = error;
    }
    await pubsub.publishBotStatus(event);

    logger.debug({ characterId, status, previousStatus }, 'Bot status updated');
  }

  /**
   * Update heartbeat timestamp
   */
  async updateHeartbeat(characterId: string, data?: BotHeartbeatData): Promise<void> {
    const key = CacheKeys.botHeartbeat(characterId);
    const heartbeat = {
      timestamp: Date.now(),
      ...data,
    };
    await redis.setex(key, CacheTTL.BOT_HEARTBEAT, JSON.stringify(heartbeat));
  }

  /**
   * Get last heartbeat
   */
  async getHeartbeat(characterId: string): Promise<{ timestamp: number } & Partial<BotHeartbeatData> | null> {
    const key = CacheKeys.botHeartbeat(characterId);
    const data = await redis.get(key);

    if (!data) {
      return null;
    }

    try {
      return JSON.parse(data);
    } catch {
      return null;
    }
  }

  /**
   * Check if bot is alive (heartbeat within threshold)
   */
  async isAlive(characterId: string, thresholdMs: number = 60000): Promise<boolean> {
    const heartbeat = await this.getHeartbeat(characterId);
    if (!heartbeat) {
      return false;
    }

    return Date.now() - heartbeat.timestamp < thresholdMs;
  }

  /**
   * Get all active bot IDs
   */
  async getActiveBots(): Promise<string[]> {
    return redis.smembers(CacheKeys.activeBots());
  }

  /**
   * Get active bot count
   */
  async getActiveBotCount(): Promise<number> {
    return redis.scard(CacheKeys.activeBots());
  }

  /**
   * Remove bot from cache (on shutdown/delete)
   */
  async removeBotInstance(characterId: string): Promise<void> {
    const pipeline = redis.pipeline();
    pipeline.del(CacheKeys.botInstance(characterId));
    pipeline.del(CacheKeys.botStatus(characterId));
    pipeline.del(CacheKeys.botHeartbeat(characterId));
    pipeline.srem(CacheKeys.activeBots(), characterId);
    await pipeline.exec();

    logger.debug({ characterId }, 'Bot instance removed from cache');
  }

  /**
   * Check for stale bots (missed heartbeats) and mark as offline
   */
  async checkStaleBots(thresholdMs: number = 120000): Promise<string[]> {
    const activeBots = await this.getActiveBots();
    const staleBots: string[] = [];

    for (const characterId of activeBots) {
      const isAlive = await this.isAlive(characterId, thresholdMs);

      if (!isAlive) {
        const previousStatus = await this.getStatus(characterId);
        await this.setStatus(characterId, 'OFFLINE', previousStatus ?? undefined, 'Heartbeat timeout');
        staleBots.push(characterId);
      }
    }

    if (staleBots.length > 0) {
      logger.warn({ count: staleBots.length, staleBots }, 'Stale bots marked offline');
    }

    return staleBots;
  }

  /**
   * Get bot health summary
   */
  async getHealthSummary(): Promise<{
    total: number;
    online: number;
    offline: number;
    starting: number;
    error: number;
  }> {
    const activeBots = await this.getActiveBots();

    const summary = {
      total: 0,
      online: 0,
      offline: 0,
      starting: 0,
      error: 0,
    };

    // Get all bot statuses
    const pipeline = redis.pipeline();
    const keys = await redis.keys('bot:*:status');

    for (const key of keys) {
      pipeline.get(key);
    }

    const results = await pipeline.exec();
    summary.total = keys.length;

    if (results) {
      for (const [_err, status] of results) {
        switch (status as BotStatus) {
          case 'ONLINE':
            summary.online++;
            break;
          case 'OFFLINE':
            summary.offline++;
            break;
          case 'STARTING':
            summary.starting++;
            break;
          case 'ERROR':
            summary.error++;
            break;
        }
      }
    }

    return summary;
  }
}

export const botCache = new BotCacheService();
