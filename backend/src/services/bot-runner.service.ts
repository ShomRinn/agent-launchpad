import { prisma } from '../utils/db.js';
import { decrypt } from '../utils/encryption.js';
import {
  getMe,
  setWebhook,
  deleteWebhook,
  TelegramBotApiError,
} from '../utils/telegram-bot.js';
import { botCache } from './cache/bot.cache.js';
import { pubsub } from './cache/pubsub.service.js';
import { env } from '../config/index.js';
import { createChildLogger } from '../utils/logger.js';
import { sendMessage } from '../utils/telegram-bot.js';
import type { BotStatus } from '@prisma/client';
import { characterWebhookSecret } from '../utils/webhook-secret.js';

const logger = createChildLogger('bot-runner');

// ============================================================================
// TYPES
// ============================================================================

interface ManagedBot {
  characterId: string;
  botId: string;
  botUsername: string;
  status: BotStatus;
  consecutiveFailures: number;
  lastRestartAttempt: number;
  startedAt: number | null;
}

export interface BotRunnerConfig {
  /** Max bots this node can manage (0 = unlimited) */
  maxBots: number;
  /** Interval in ms between health checks */
  healthCheckIntervalMs: number;
  /** How long before a bot is considered stale (no heartbeat) */
  staleThresholdMs: number;
  /** Max consecutive failures before giving up auto-restart */
  maxConsecutiveFailures: number;
  /** Base delay between restart attempts (exponential backoff) */
  restartBaseDelayMs: number;
  /** Max delay between restart attempts */
  restartMaxDelayMs: number;
  /** Interval in ms between DB sync of bot metrics */
  dbSyncIntervalMs: number;
}

const DEFAULT_CONFIG: BotRunnerConfig = {
  maxBots: 0,
  healthCheckIntervalMs: 30_000,
  staleThresholdMs: 120_000,
  maxConsecutiveFailures: 5,
  restartBaseDelayMs: 5_000,
  restartMaxDelayMs: 300_000,
  dbSyncIntervalMs: 60_000,
};

export interface BotRunnerStats {
  totalManaged: number;
  online: number;
  offline: number;
  starting: number;
  error: number;
  isRunning: boolean;
  uptimeMs: number;
}

// ============================================================================
// SERVICE
// ============================================================================

class BotRunnerService {
  private bots = new Map<string, ManagedBot>();
  private config: BotRunnerConfig;
  private healthCheckTimer: ReturnType<typeof setInterval> | null = null;
  private dbSyncTimer: ReturnType<typeof setInterval> | null = null;
  private running = false;
  private startedAt: number | null = null;
  private shuttingDown = false;

  constructor(config?: Partial<BotRunnerConfig>) {
    this.config = { ...DEFAULT_CONFIG, ...config };
  }

  // ==========================================================================
  // LIFECYCLE
  // ==========================================================================

  /**
   * Start the bot runner. Loads active bots from DB and begins health monitoring.
   */
  async start(): Promise<void> {
    if (this.running) {
      logger.warn('Bot runner already running');
      return;
    }

    logger.info({ config: this.config }, 'Starting bot runner');
    this.running = true;
    this.startedAt = Date.now();
    this.shuttingDown = false;

    // Subscribe to bot status events for coordination
    await pubsub.subscribeToBotStatus((event) => {
      this.handleBotStatusEvent(event);
    });

    // Load all bots that should be running
    await this.loadActiveBots();

    // Start health check loop
    this.healthCheckTimer = setInterval(
      () => this.runHealthChecks().catch((err) => logger.error({ err }, 'Health check loop error')),
      this.config.healthCheckIntervalMs,
    );

    // Start DB sync loop
    this.dbSyncTimer = setInterval(
      () => this.syncToDatabase().catch((err) => logger.error({ err }, 'DB sync loop error')),
      this.config.dbSyncIntervalMs,
    );

    logger.info({ botCount: this.bots.size }, 'Bot runner started');
  }

  /**
   * Gracefully stop all managed bots and clean up.
   */
  async shutdown(): Promise<void> {
    if (!this.running) return;

    logger.info('Shutting down bot runner...');
    this.shuttingDown = true;

    // Stop timers
    if (this.healthCheckTimer) {
      clearInterval(this.healthCheckTimer);
      this.healthCheckTimer = null;
    }
    if (this.dbSyncTimer) {
      clearInterval(this.dbSyncTimer);
      this.dbSyncTimer = null;
    }

    // Stop all bots concurrently with a timeout
    const stopPromises = Array.from(this.bots.keys()).map((characterId) =>
      this.stopBot(characterId).catch((err) =>
        logger.error({ err, characterId }, 'Error stopping bot during shutdown'),
      ),
    );

    await Promise.allSettled(stopPromises);

    // Final DB sync
    await this.syncToDatabase().catch(() => {});

    this.bots.clear();
    this.running = false;
    this.startedAt = null;

    logger.info('Bot runner shut down');
  }

  // ==========================================================================
  // BOT MANAGEMENT
  // ==========================================================================

  /**
   * Start a specific bot. Sets webhook and marks as ONLINE.
   */
  async startBot(characterId: string): Promise<void> {
    if (this.shuttingDown) {
      logger.warn({ characterId }, 'Cannot start bot during shutdown');
      return;
    }

    if (this.config.maxBots > 0 && this.bots.size >= this.config.maxBots) {
      logger.warn(
        { characterId, maxBots: this.config.maxBots, current: this.bots.size },
        'Max bot limit reached, cannot start bot',
      );
      return;
    }

    const character = await prisma.character.findUnique({
      where: { id: characterId },
      select: {
        id: true,
        botToken: true,
        botUsername: true,
        botId: true,
        status: true,
      },
    });

    if (!character?.botToken) {
      logger.warn({ characterId }, 'Cannot start bot: no token registered');
      return;
    }

    // Update status to STARTING
    await this.updateBotStatus(characterId, 'STARTING');

    // Track the bot BEFORE anything that can fail.
    //
    // this.bots.set used to run only on the success path, and
    // incrementFailure() is a no-op without a map entry — so a bot that never
    // started successfully could never accumulate a failure. consecutiveFailures
    // stayed 0 forever, which made the entire backoff / give-up /
    // alertCreatorBotDown subsystem unreachable: a wedged bot retried at full
    // speed and its creator was never told.
    //
    // Any existing failure count is carried forward so a restart loop actually
    // converges on the give-up threshold.
    const existing = this.bots.get(characterId);
    this.bots.set(characterId, {
      characterId,
      botId: character.botId?.toString() ?? '',
      botUsername: character.botUsername ?? '',
      status: 'STARTING',
      consecutiveFailures: existing?.consecutiveFailures ?? 0,
      lastRestartAttempt: existing?.lastRestartAttempt ?? 0,
      startedAt: existing?.startedAt ?? 0,
    });

    let rawToken: string;
    try {
      rawToken = decrypt(character.botToken);
    } catch (err) {
      logger.error({ err, characterId }, 'Failed to decrypt bot token');
      await this.updateBotStatus(characterId, 'ERROR', 'Failed to decrypt bot token');
      this.incrementFailure(characterId);
      return;
    }

    // Verify token is still valid
    try {
      await getMe(rawToken);
    } catch (err) {
      const msg = err instanceof TelegramBotApiError
        ? `Token invalid: ${err.description}`
        : 'Token verification failed';
      logger.error({ err, characterId }, msg);
      await this.updateBotStatus(characterId, 'ERROR', msg);
      this.markLocalStatus(characterId, 'ERROR');
      this.incrementFailure(characterId);
      return;
    }

    // Set webhook
    const webhookUrl = this.getWebhookUrl(characterId);
    try {
      await setWebhook(rawToken, {
        url: webhookUrl,
        secret_token: this.generateWebhookSecret(characterId),
        allowed_updates: ['message', 'callback_query', 'pre_checkout_query'],
      });
    } catch (err) {
      const msg = err instanceof TelegramBotApiError
        ? `Webhook failed: ${err.description}`
        : 'Failed to set webhook';
      logger.error({ err, characterId }, msg);
      await this.updateBotStatus(characterId, 'ERROR', msg);
      this.markLocalStatus(characterId, 'ERROR');
      this.incrementFailure(characterId);
      return;
    }

    // Success — clear the failure history and mark it online.
    const now = Date.now();
    const managed: ManagedBot = {
      characterId,
      botId: character.botId?.toString() ?? '',
      botUsername: character.botUsername ?? '',
      status: 'ONLINE',
      consecutiveFailures: 0,
      lastRestartAttempt: 0,
      startedAt: now,
    };
    this.bots.set(characterId, managed);

    await this.updateBotStatus(characterId, 'ONLINE');

    // Update cache with full instance data
    await botCache.setBotInstance({
      characterId,
      botId: managed.botId,
      botUsername: managed.botUsername,
      status: 'ONLINE',
      lastHeartbeat: now,
      startedAt: now,
      processId: process.pid.toString(),
      hostNode: this.getNodeId(),
      activeUsers: 0,
      messagesPerMin: 0,
      avgResponseMs: 0,
      lastError: null,
      lastErrorAt: null,
    });

    // Update DB
    await prisma.botInstance.updateMany({
      where: { characterId },
      data: {
        status: 'ONLINE',
        startedAt: new Date(now),
        processId: process.pid.toString(),
        hostNode: this.getNodeId(),
        lastError: null,
        lastErrorAt: null,
      },
    });

    logger.info({ characterId, botUsername: managed.botUsername }, 'Bot started');
  }

  /**
   * Stop a specific bot. Removes webhook and marks as OFFLINE.
   */
  async stopBot(characterId: string): Promise<void> {
    const managed = this.bots.get(characterId);

    // Try to remove webhook regardless of whether we're tracking it
    const character = await prisma.character.findUnique({
      where: { id: characterId },
      select: { botToken: true },
    });

    if (character?.botToken) {
      try {
        const rawToken = decrypt(character.botToken);
        await deleteWebhook(rawToken, false);
      } catch (err) {
        logger.warn({ err, characterId }, 'Failed to remove webhook on stop');
      }
    }

    await this.updateBotStatus(characterId, 'OFFLINE');

    // Update DB
    await prisma.botInstance.updateMany({
      where: { characterId },
      data: {
        status: 'OFFLINE',
        uptimeSeconds: managed?.startedAt
          ? Math.floor((Date.now() - managed.startedAt) / 1000)
          : undefined,
      },
    });

    this.bots.delete(characterId);
    logger.info({ characterId }, 'Bot stopped');
  }

  /**
   * Restart a bot (stop then start with backoff).
   */
  async restartBot(characterId: string): Promise<void> {
    const managed = this.bots.get(characterId);

    if (managed && managed.consecutiveFailures >= this.config.maxConsecutiveFailures) {
      logger.error(
        { characterId, failures: managed.consecutiveFailures },
        'Max restart attempts reached, bot will remain in ERROR state',
      );
      await this.updateBotStatus(
        characterId,
        'ERROR',
        `Max restart attempts (${this.config.maxConsecutiveFailures}) exhausted`,
      );
      this.alertCreatorBotDown(characterId).catch(() => {});
      return;
    }

    // Check backoff
    if (managed) {
      const backoffDelay = this.getBackoffDelay(managed.consecutiveFailures);
      const timeSinceLastRestart = Date.now() - managed.lastRestartAttempt;

      if (managed.lastRestartAttempt > 0 && timeSinceLastRestart < backoffDelay) {
        logger.debug(
          { characterId, waitMs: backoffDelay - timeSinceLastRestart },
          'Restart delayed (backoff)',
        );
        return;
      }

      managed.lastRestartAttempt = Date.now();
    }

    logger.info(
      { characterId, attempt: (managed?.consecutiveFailures ?? 0) + 1 },
      'Restarting bot',
    );

    // Increment restart count in DB
    await prisma.botInstance.updateMany({
      where: { characterId },
      data: { totalRestarts: { increment: 1 } },
    });

    await this.stopBot(characterId);
    await this.startBot(characterId);
  }

  /**
   * Check if a specific bot is managed by this runner.
   */
  isManaged(characterId: string): boolean {
    return this.bots.has(characterId);
  }

  /**
   * Get stats about this runner instance.
   */
  getStats(): BotRunnerStats {
    let online = 0;
    let offline = 0;
    let starting = 0;
    let error = 0;

    for (const bot of this.bots.values()) {
      switch (bot.status) {
        case 'ONLINE': online++; break;
        case 'OFFLINE': offline++; break;
        case 'STARTING': starting++; break;
        case 'ERROR': error++; break;
      }
    }

    return {
      totalManaged: this.bots.size,
      online,
      offline,
      starting,
      error,
      isRunning: this.running,
      uptimeMs: this.startedAt ? Date.now() - this.startedAt : 0,
    };
  }

  // ==========================================================================
  // HEALTH MONITORING
  // ==========================================================================

  /**
   * Run health checks on all managed bots.
   */
  private async runHealthChecks(): Promise<void> {
    if (this.shuttingDown || this.bots.size === 0) return;

    logger.debug({ botCount: this.bots.size }, 'Running health checks');

    // 1. Check for stale bots in cache (missed heartbeats)
    const staleBots = await botCache.checkStaleBots(this.config.staleThresholdMs);
    for (const characterId of staleBots) {
      if (this.bots.has(characterId)) {
        logger.warn({ characterId }, 'Managed bot went stale, attempting restart');
        await this.restartBot(characterId).catch((err) =>
          logger.error({ err, characterId }, 'Failed to restart stale bot'),
        );
      }
    }

    // 2. Update heartbeats for all online bots
    const heartbeatPromises: Promise<void>[] = [];
    for (const [characterId, bot] of this.bots) {
      if (bot.status === 'ONLINE') {
        heartbeatPromises.push(
          botCache.updateHeartbeat(characterId, {
            activeUsers: 0, // Updated by message handler
            messagesPerMin: 0,
            avgResponseMs: 0,
          }),
        );
      }
    }
    await Promise.allSettled(heartbeatPromises);

    // 3. Attempt to restart bots in ERROR state (respecting backoff)
    for (const [characterId, bot] of this.bots) {
      if (bot.status === 'ERROR' && bot.consecutiveFailures < this.config.maxConsecutiveFailures) {
        await this.restartBot(characterId).catch((err) =>
          logger.error({ err, characterId }, 'Failed to restart errored bot'),
        );
      }
    }
  }

  // ==========================================================================
  // STARTUP / LOADING
  // ==========================================================================

  /**
   * Load all bots that should be active from the database.
   */
  private async loadActiveBots(): Promise<void> {
    // Find all characters that have a bot token and a BotInstance
    const characters = await prisma.character.findMany({
      where: {
        botToken: { not: null },
        botInstance: { isNot: null },
        status: { in: ['PUBLISHED', 'DRAFT'] }, // Only active characters
      },
      select: {
        id: true,
        botId: true,
        botUsername: true,
        botInstance: {
          select: { status: true },
        },
      },
    });

    if (characters.length === 0) {
      logger.info('No active bots to load');
      return;
    }

    logger.info({ count: characters.length }, 'Loading active bots');

    // Start bots in batches to avoid hammering the Telegram API
    const BATCH_SIZE = 5;
    for (let i = 0; i < characters.length; i += BATCH_SIZE) {
      if (this.shuttingDown) break;

      const batch = characters.slice(i, i + BATCH_SIZE);
      await Promise.allSettled(
        batch.map((ch) =>
          this.startBot(ch.id).catch((err) =>
            logger.error({ err, characterId: ch.id }, 'Failed to start bot on load'),
          ),
        ),
      );

      // Small delay between batches
      if (i + BATCH_SIZE < characters.length) {
        await new Promise((resolve) => setTimeout(resolve, 1000));
      }
    }

    logger.info({ loaded: this.bots.size, total: characters.length }, 'Active bots loaded');
  }

  // ==========================================================================
  // DB SYNC
  // ==========================================================================

  /**
   * Periodically sync bot metrics from cache to database.
   */
  private async syncToDatabase(): Promise<void> {
    if (this.bots.size === 0) return;

    const updates: Promise<unknown>[] = [];

    for (const [characterId, bot] of this.bots) {
      if (bot.status !== 'ONLINE') continue;

      const uptimeSeconds = bot.startedAt
        ? Math.floor((Date.now() - bot.startedAt) / 1000)
        : 0;

      // Read latest metrics from cache
      const cached = await botCache.getBotInstance(characterId);

      updates.push(
        prisma.botInstance.updateMany({
          where: { characterId },
          data: {
            uptimeSeconds,
            lastHeartbeat: new Date(),
            activeUsers: cached?.activeUsers ?? 0,
            messagesPerMin: cached?.messagesPerMin ?? 0,
            avgResponseMs: cached?.avgResponseMs ?? 0,
          },
        }),
      );
    }

    if (updates.length > 0) {
      await Promise.allSettled(updates);
      logger.debug({ count: updates.length }, 'Synced bot metrics to DB');
    }
  }

  // ==========================================================================
  // EVENT HANDLING
  // ==========================================================================

  /**
   * Handle bot status events from pub/sub (for multi-node coordination).
   */
  private handleBotStatusEvent(event: {
    characterId: string;
    status: BotStatus;
    error?: string;
  }): void {
    const managed = this.bots.get(event.characterId);
    if (!managed) return;

    // Update local state to match published status
    if (managed.status !== event.status) {
      logger.debug(
        { characterId: event.characterId, from: managed.status, to: event.status },
        'Bot status updated via event',
      );
      managed.status = event.status;
    }
  }

  // ==========================================================================
  // HELPERS
  // ==========================================================================

  private async updateBotStatus(
    characterId: string,
    status: BotStatus,
    error?: string,
  ): Promise<void> {
    const managed = this.bots.get(characterId);
    const previousStatus = managed?.status;

    if (managed) {
      managed.status = status;
    }

    await botCache.setStatus(characterId, status, previousStatus, error);

    if (error) {
      // Update cache error info
      const cached = await botCache.getBotInstance(characterId);
      if (cached) {
        await botCache.setBotInstance({
          ...cached,
          status,
          lastError: error,
          lastErrorAt: Date.now(),
        });
      }
    }
  }

  /** Keep the in-memory view in step with the DB status. */
  private markLocalStatus(characterId: string, status: ManagedBot['status']): void {
    const managed = this.bots.get(characterId);
    if (managed) managed.status = status;
  }

  private incrementFailure(characterId: string): void {
    const managed = this.bots.get(characterId);
    if (managed) {
      managed.consecutiveFailures++;
    }
  }

  private getBackoffDelay(failures: number): number {
    // Exponential backoff: base * 2^failures, capped at max
    const delay = this.config.restartBaseDelayMs * Math.pow(2, failures);
    return Math.min(delay, this.config.restartMaxDelayMs);
  }

  private getWebhookUrl(characterId: string): string {
    const base = env.WEBHOOK_BASE_URL || env.TELEGRAM_MINI_APP_URL || `http://localhost:${env.PORT}`;
    return `${base.replace(/\/$/, '')}/api/v1/bots/webhook/${characterId}`;
  }

  private generateWebhookSecret(characterId: string): string {
    return characterWebhookSecret(characterId);
  }

  private getNodeId(): string {
    return `node-${process.pid}`;
  }

  // ==========================================================================
  // FLEET STATUS
  // ==========================================================================

  /**
   * Get detailed status for all managed bots.
   */
  async getFleetStatus(): Promise<Array<{
    characterId: string;
    botUsername: string;
    status: BotStatus;
    uptimeSeconds: number;
    consecutiveFailures: number;
    avgResponseMs: number;
    messagesPerMin: number;
    errorsToday: number;
    lastError: string | null;
  }>> {
    const results = [];

    for (const [characterId, bot] of this.bots) {
      const cached = await botCache.getBotInstance(characterId);
      const errorsToday = await this.getErrorCount(characterId);

      results.push({
        characterId,
        botUsername: bot.botUsername,
        status: bot.status,
        uptimeSeconds: bot.startedAt ? Math.floor((Date.now() - bot.startedAt) / 1000) : 0,
        consecutiveFailures: bot.consecutiveFailures,
        avgResponseMs: cached?.avgResponseMs ?? 0,
        messagesPerMin: cached?.messagesPerMin ?? 0,
        errorsToday,
        lastError: cached?.lastError ?? null,
      });
    }

    return results;
  }

  /**
   * Get today's error count for a bot from Redis.
   */
  private async getErrorCount(characterId: string): Promise<number> {
    try {
      const { redis } = await import('../utils/redis.js');
      const today = new Date().toISOString().slice(0, 10);
      const count = await redis.get(`analytics:errors:${characterId}:${today}`);
      return Number(count ?? 0);
    } catch {
      return 0;
    }
  }

  // ==========================================================================
  // CREATOR ALERTS
  // ==========================================================================

  /**
   * Send alert to creator when their bot hits max failures.
   */
  private async alertCreatorBotDown(characterId: string): Promise<void> {
    try {
      const character = await prisma.character.findUnique({
        where: { id: characterId },
        select: {
          name: true,
          botUsername: true,
          creator: { select: { telegramId: true } },
        },
      });
      if (!character) return;

      const text =
        `⚠️ Your bot @${character.botUsername ?? 'unknown'} (${character.name}) is down.\n\n` +
        `It failed to restart after multiple attempts. ` +
        `Please check the bot token in the Mini App settings.`;

      // Send via main bot
      if (env.TELEGRAM_BOT_TOKEN) {
        await sendMessage(env.TELEGRAM_BOT_TOKEN, {
          chat_id: character.creator.telegramId.toString(),
          text,
        }).catch((err) => logger.warn({ err, characterId }, 'Failed to send alert to creator'));
      }
    } catch (err) {
      logger.warn({ err, characterId }, 'Error sending bot-down alert');
    }
  }
}

export const botRunner = new BotRunnerService();
