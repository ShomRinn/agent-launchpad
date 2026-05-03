import crypto from 'crypto';
import { promises as fs } from 'fs';
import path from 'path';
import sharp from 'sharp';
import { prisma } from '../utils/db.js';
import { encrypt, decrypt } from '../utils/encryption.js';
import {
  getMe,
  setWebhook,
  deleteWebhook,
  setMyCommands,
  setMyDescription,
  setMyShortDescription,
  setMyProfilePhoto,
  removeMyProfilePhoto,
  TelegramBotApiError,
  type TgBotUser,
} from '../utils/telegram-bot.js';
import { botCache } from './cache/bot.cache.js';
import { characterCache } from './cache/character.cache.js';
import { env } from '../config/index.js';
import { createChildLogger } from '../utils/logger.js';
import { CharacterStatus, type BotInstance, type BotStatus } from '@prisma/client';

const logger = createChildLogger('bot-service');

// ============================================================================
// TYPES
// ============================================================================

export class BotServiceError extends Error {
  constructor(
    message: string,
    public code: BotErrorCode,
    public statusCode: number = 400,
  ) {
    super(message);
    this.name = 'BotServiceError';
  }
}

export enum BotErrorCode {
  INVALID_TOKEN = 'INVALID_TOKEN',
  TOKEN_ALREADY_REGISTERED = 'TOKEN_ALREADY_REGISTERED',
  BOT_ALREADY_REGISTERED = 'BOT_ALREADY_REGISTERED',
  NOT_A_BOT = 'NOT_A_BOT',
  WEBHOOK_FAILED = 'WEBHOOK_FAILED',
  CHARACTER_NOT_FOUND = 'CHARACTER_NOT_FOUND',
  NOT_OWNER = 'NOT_OWNER',
  NO_BOT_REGISTERED = 'NO_BOT_REGISTERED',
  TELEGRAM_API_ERROR = 'TELEGRAM_API_ERROR',
}

export interface RegisterBotResult {
  botInstance: BotInstance;
  botUsername: string;
  botId: bigint;
}

export interface BotStatusResult {
  status: BotStatus;
  botUsername: string | null;
  botId: string | null;
  uptime: number;
  activeUsers: number;
  avgResponseMs: number;
  lastHeartbeat: string | null;
  lastError: string | null;
}

// ============================================================================
// SERVICE
// ============================================================================

class BotService {
  /**
   * Register a bot token for a character.
   * Validates the token, sets webhook, creates BotInstance.
   */
  async registerBot(
    characterId: string,
    creatorId: string,
    rawToken: string,
  ): Promise<RegisterBotResult> {
    // 1. Validate token format
    if (!/^\d{8,10}:[A-Za-z0-9_-]{35}$/.test(rawToken)) {
      throw new BotServiceError(
        'Invalid bot token format. Expected format: 123456789:ABCdefGHI...',
        BotErrorCode.INVALID_TOKEN,
      );
    }

    // 2. Load character and check ownership
    const character = await prisma.character.findUnique({
      where: { id: characterId },
      include: { botInstance: true },
    });

    if (!character) {
      throw new BotServiceError('Character not found', BotErrorCode.CHARACTER_NOT_FOUND, 404);
    }

    if (character.creatorId !== creatorId) {
      throw new BotServiceError('You can only register bots for your own characters', BotErrorCode.NOT_OWNER, 403);
    }

    // 3. Call getMe to verify the token
    let botUser: TgBotUser;
    try {
      botUser = await getMe(rawToken);
    } catch (error) {
      if (error instanceof TelegramBotApiError) {
        if (error.errorCode === 401) {
          throw new BotServiceError(
            'Invalid or revoked bot token. Please check the token from @BotFather.',
            BotErrorCode.INVALID_TOKEN,
          );
        }
        throw new BotServiceError(
          `Telegram API error: ${error.description}`,
          BotErrorCode.TELEGRAM_API_ERROR,
        );
      }
      throw error;
    }

    if (!botUser.is_bot) {
      throw new BotServiceError('The provided token does not belong to a bot', BotErrorCode.NOT_A_BOT);
    }

    // 4. Check bot is not already registered to another (non-deleted) character
    const existingByBotId = await prisma.character.findFirst({
      where: {
        botId: BigInt(botUser.id),
        id: { not: characterId },
        status: { not: CharacterStatus.DELETED },
      },
      select: { id: true, name: true },
    });

    if (existingByBotId) {
      throw new BotServiceError(
        `This bot is already registered to another character ("${existingByBotId.name}")`,
        BotErrorCode.TOKEN_ALREADY_REGISTERED,
      );
    }

    // 5. If character already has a different bot, clean up old one
    if (character.botInstance && character.botId && character.botId !== BigInt(botUser.id)) {
      logger.info({ characterId, oldBotId: character.botId.toString() }, 'Replacing existing bot');
      try {
        const oldToken = character.botToken ? decrypt(character.botToken) : null;
        if (oldToken) {
          await deleteWebhook(oldToken, true).catch(() => {});
        }
      } catch { /* old token may be invalid */ }
      await prisma.botInstance.delete({ where: { characterId } }).catch(() => {});
      await botCache.removeBotInstance(characterId);
    }

    // 6. Encrypt and store the token
    const encryptedToken = encrypt(rawToken);

    // 7. Set webhook
    const webhookUrl = this.getWebhookUrl(characterId);
    const webhookSecret = this.generateWebhookSecret(characterId);

    try {
      await setWebhook(rawToken, {
        url: webhookUrl,
        secret_token: webhookSecret,
        allowed_updates: ['message', 'callback_query', 'pre_checkout_query'],
      });
    } catch (error) {
      if (error instanceof TelegramBotApiError) {
        throw new BotServiceError(
          `Failed to set webhook: ${error.description}`,
          BotErrorCode.WEBHOOK_FAILED,
        );
      }
      throw error;
    }

    // 8. Set bot commands
    try {
      await setMyCommands(rawToken, [
        { command: 'start', description: 'Start chatting' },
        { command: 'help', description: 'Show help information' },
      ]);
    } catch (error) {
      logger.warn({ error, characterId }, 'Failed to set bot commands (non-critical)');
    }

    // 9. Optionally set bot description from character tagline
    try {
      await setMyShortDescription(rawToken, character.tagline);
      await setMyDescription(
        rawToken,
        `${character.tagline}\n\nPowered by Agent Launchpad`,
      );
    } catch (error) {
      logger.warn({ error, characterId }, 'Failed to set bot description (non-critical)');
    }

    // 9b. Push character avatar to Telegram as the bot's profile photo
    if (character.avatarUrl) {
      await this.pushAvatarToTelegram(rawToken, characterId, character.avatarUrl).catch((error) => {
        logger.warn({ error, characterId }, 'Failed to set bot profile photo (non-critical)');
      });
    }

    // 10. Update character and create/update BotInstance in a transaction
    const result = await prisma.$transaction(async (tx) => {
      // Update character with bot info
      await tx.character.update({
        where: { id: characterId },
        data: {
          botToken: encryptedToken,
          botUsername: botUser.username ?? null,
          botId: BigInt(botUser.id),
        },
      });

      // Upsert BotInstance
      const botInstance = await tx.botInstance.upsert({
        where: { characterId },
        create: {
          characterId,
          status: 'OFFLINE',
        },
        update: {
          status: 'OFFLINE',
          lastError: null,
          lastErrorAt: null,
          totalRestarts: 0,
        },
      });

      return botInstance;
    });

    // 11. Update caches
    await Promise.all([
      botCache.setBotInstance({
        characterId,
        botId: botUser.id.toString(),
        botUsername: botUser.username ?? '',
        status: 'OFFLINE',
        lastHeartbeat: Date.now(),
        startedAt: null,
        processId: null,
        hostNode: null,
        activeUsers: 0,
        messagesPerMin: 0,
        avgResponseMs: 0,
        lastError: null,
        lastErrorAt: null,
      }),
      characterCache.invalidateCharacter(characterId),
      characterCache.invalidateCreatorCharacters(creatorId),
    ]);

    logger.info(
      { characterId, botId: botUser.id, botUsername: botUser.username },
      'Bot registered successfully',
    );

    return {
      botInstance: result,
      botUsername: botUser.username ?? '',
      botId: BigInt(botUser.id),
    };
  }

  /**
   * Unregister a bot from a character.
   * Removes webhook, clears token, deletes BotInstance.
   */
  async unregisterBot(characterId: string, creatorId: string): Promise<void> {
    const character = await prisma.character.findUnique({
      where: { id: characterId },
      include: { botInstance: true },
    });

    if (!character) {
      throw new BotServiceError('Character not found', BotErrorCode.CHARACTER_NOT_FOUND, 404);
    }

    if (character.creatorId !== creatorId) {
      throw new BotServiceError('You can only manage your own characters', BotErrorCode.NOT_OWNER, 403);
    }

    if (!character.botToken && !character.botInstance) {
      throw new BotServiceError('No bot is registered for this character', BotErrorCode.NO_BOT_REGISTERED, 404);
    }

    // Remove webhook
    if (character.botToken) {
      try {
        const rawToken = decrypt(character.botToken);
        await deleteWebhook(rawToken, true);
      } catch (error) {
        logger.warn({ error, characterId }, 'Failed to remove webhook (token may be revoked)');
      }
    }

    // Clean up DB
    await prisma.$transaction(async (tx) => {
      if (character.botInstance) {
        await tx.botInstance.delete({ where: { characterId } });
      }
      await tx.character.update({
        where: { id: characterId },
        data: {
          botToken: null,
          botUsername: null,
          botId: null,
        },
      });
    });

    // Clean up caches
    await Promise.all([
      botCache.removeBotInstance(characterId),
      characterCache.invalidateCharacter(characterId),
      characterCache.invalidateCreatorCharacters(creatorId),
    ]);

    logger.info({ characterId }, 'Bot unregistered');
  }

  /**
   * Get bot status for a character.
   */
  async getBotStatus(characterId: string): Promise<BotStatusResult> {
    // Try cache first
    const cached = await botCache.getBotInstance(characterId);

    if (cached) {
      return {
        status: cached.status,
        botUsername: cached.botUsername,
        botId: cached.botId,
        uptime: 0,
        activeUsers: cached.activeUsers,
        avgResponseMs: cached.avgResponseMs,
        lastHeartbeat: cached.lastHeartbeat ? new Date(cached.lastHeartbeat).toISOString() : null,
        lastError: cached.lastError,
      };
    }

    // Fall back to DB
    const character = await prisma.character.findUnique({
      where: { id: characterId },
      include: { botInstance: true },
    });

    if (!character) {
      throw new BotServiceError('Character not found', BotErrorCode.CHARACTER_NOT_FOUND, 404);
    }

    const instance = character.botInstance;

    return {
      status: instance?.status ?? 'OFFLINE',
      botUsername: character.botUsername,
      botId: character.botId?.toString() ?? null,
      uptime: instance?.uptimeSeconds ?? 0,
      activeUsers: instance?.activeUsers ?? 0,
      avgResponseMs: instance?.avgResponseMs ?? 0,
      lastHeartbeat: instance?.lastHeartbeat?.toISOString() ?? null,
      lastError: instance?.lastError ?? null,
    };
  }

  /**
   * Rotate bot token (replace with a new one).
   */
  async rotateToken(characterId: string, creatorId: string, newToken: string): Promise<{ botUsername: string }> {
    // Basically re-register with the new token
    const result = await this.registerBot(characterId, creatorId, newToken);
    return { botUsername: result.botUsername };
  }

  /**
   * Decrypt a stored bot token (for internal use by message handler).
   */
  async getDecryptedToken(characterId: string): Promise<string | null> {
    const character = await prisma.character.findUnique({
      where: { id: characterId },
      select: { botToken: true },
    });

    if (!character?.botToken) return null;

    try {
      return decrypt(character.botToken);
    } catch (error) {
      logger.error({ error, characterId }, 'Failed to decrypt bot token');
      return null;
    }
  }

  /**
   * Verify a stored token is still valid by calling getMe.
   */
  async verifyToken(characterId: string): Promise<{ valid: boolean; botUser?: TgBotUser }> {
    const rawToken = await this.getDecryptedToken(characterId);
    if (!rawToken) return { valid: false };

    try {
      const botUser = await getMe(rawToken);
      return { valid: true, botUser };
    } catch {
      // Mark as error in bot instance
      await prisma.botInstance.updateMany({
        where: { characterId },
        data: {
          status: 'ERROR',
          lastError: 'Bot token verification failed (may be revoked)',
          lastErrorAt: new Date(),
        },
      });
      await botCache.setStatus(characterId, 'ERROR', undefined, 'Token verification failed');
      return { valid: false };
    }
  }

  // ============================================================================
  // PRIVATE HELPERS
  // ============================================================================

  private getWebhookUrl(characterId: string): string {
    const base = env.WEBHOOK_BASE_URL || env.TELEGRAM_MINI_APP_URL || `http://localhost:${env.PORT}`;
    return `${base.replace(/\/$/, '')}/api/v1/bots/webhook/${characterId}`;
  }

  /**
   * Generate a deterministic webhook secret for a character.
   * Telegram sends this in X-Telegram-Bot-Api-Secret-Token header.
   */
  private generateWebhookSecret(characterId: string): string {
    return crypto
      .createHmac('sha256', env.JWT_SECRET)
      .update(`webhook:${characterId}`)
      .digest('hex')
      .slice(0, 64);
  }

  /**
   * Read a character's avatar from local storage, convert to JPEG (Telegram
   * requires JPEG for setMyProfilePhoto), and push it as the bot's avatar.
   *
   * Public so the avatar-upload route can refresh the bot photo when the
   * creator changes the avatar after registration.
   */
  async pushAvatarToTelegram(
    rawToken: string,
    characterId: string,
    avatarUrl: string,
  ): Promise<void> {
    if (!avatarUrl.startsWith('/uploads/')) {
      logger.debug({ characterId, avatarUrl }, 'Avatar is remote (CDN/S3), skipping bot photo push');
      return;
    }

    const localPath = path.resolve('uploads', avatarUrl.replace(/^\/uploads\//, ''));
    const fileBuffer = await fs.readFile(localPath);
    // Telegram only accepts JPEG for static profile photos; our stored avatar
    // is WebP. Convert + flatten so transparent regions become white instead
    // of black (Telegram doesn't honor PNG-style alpha here).
    const jpegBuffer = await sharp(fileBuffer)
      .flatten({ background: { r: 255, g: 255, b: 255 } })
      .jpeg({ quality: 90 })
      .toBuffer();
    await setMyProfilePhoto(rawToken, jpegBuffer);
    logger.info({ characterId }, 'Bot profile photo updated');
  }

  /**
   * Pull a character's avatar from the bot's Telegram profile.
   * Used when the creator removes the avatar in our app.
   */
  async clearTelegramAvatar(rawToken: string, characterId: string): Promise<void> {
    await removeMyProfilePhoto(rawToken);
    logger.info({ characterId }, 'Bot profile photo removed');
  }
}

export const botService = new BotService();
