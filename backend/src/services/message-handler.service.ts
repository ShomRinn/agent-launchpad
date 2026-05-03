import crypto from 'crypto';
import { prisma } from '../utils/db.js';
import { decrypt } from '../utils/encryption.js';
import {
  sendMessage,
  sendChatAction,
  sendVoice,
  answerCallbackQuery,
  editMessageText,
  type TgUpdate,
  type TgMessage,
  type TgCallbackQuery,
} from '../utils/telegram-bot.js';
import { energyService } from './energy.service.js';
import { userService } from './user.service.js';
import { llmService } from './llm.service.js';
import { ttsService, TTSError } from './tts.service.js';
import { paymentService } from './payment.service.js';
import { botCache } from './cache/bot.cache.js';
import { rateLimitCache, RateLimitConfigs } from './cache/ratelimit.cache.js';
import { env } from '../config/index.js';
import { createChildLogger } from '../utils/logger.js';
import { analyticsService } from './analytics.service.js';
import type { MessageType } from '@prisma/client';

const logger = createChildLogger('message-handler');

// ============================================================================
// TYPES
// ============================================================================

interface CharacterContext {
  characterId: string;
  name: string;
  tagline: string;
  description: string | null;
  avatarUrl: string | null;
  systemPrompt: string;
  welcomeMessage: string;
  creativity: number;
  personalityTags: string[];
  genres: string[];
  hasVoice: boolean;
  voiceStyle: string | null;
  hasPhoto: boolean;
  accessLevel: string;
  isAdult: boolean;
  totalMessages: number;
  totalUsers: number;
  avgRating: number;
  reviewCount: number;
  creatorName: string | null;
}

interface ProcessedResult {
  responseText: string;
  inputTokens: number;
  outputTokens: number;
  responseTimeMs: number;
  model: string;
}

// ============================================================================
// SERVICE
// ============================================================================

class MessageHandlerService {
  /**
   * Process an incoming Telegram webhook update.
   */
  async handleUpdate(characterId: string, update: TgUpdate): Promise<void> {
    try {
      // Payment updates — forward to payment service
      if (update.pre_checkout_query) {
        await paymentService.handlePreCheckoutQuery(update.pre_checkout_query);
        return;
      }

      if (update.message?.successful_payment) {
        const telegramUserId = update.message.from?.id;
        if (telegramUserId) {
          await paymentService.handleSuccessfulPayment(telegramUserId, update.message.successful_payment);
        }
        return;
      }

      if (update.message?.refunded_payment) {
        const telegramUserId = update.message.from?.id;
        if (telegramUserId) {
          await paymentService.handleRefundedPayment(telegramUserId, update.message.refunded_payment);
        }
        return;
      }

      if (update.callback_query) {
        await this.handleCallbackQuery(characterId, update.callback_query);
        return;
      }

      if (update.message) {
        await this.handleMessage(characterId, update.message);
        return;
      }

      logger.debug({ characterId, updateId: update.update_id }, 'Unhandled update type');
    } catch (error) {
      logger.error({ error, characterId, updateId: update.update_id }, 'Error handling update');
      analyticsService.trackError(characterId).catch(() => {});
    }
  }

  /**
   * Verify the webhook secret from Telegram.
   */
  verifyWebhookSecret(characterId: string, secretToken: string | undefined): boolean {
    if (!secretToken) return false;

    const expected = crypto
      .createHmac('sha256', env.JWT_SECRET)
      .update(`webhook:${characterId}`)
      .digest('hex')
      .slice(0, 64);

    return crypto.timingSafeEqual(
      Buffer.from(secretToken),
      Buffer.from(expected),
    );
  }

  // ==========================================================================
  // MESSAGE HANDLING
  // ==========================================================================

  private async handleMessage(characterId: string, message: TgMessage): Promise<void> {
    const startTime = Date.now();

    // Ignore non-private chats and bot messages
    if (message.chat.type !== 'private' || message.from?.is_bot) return;

    const telegramUserId = message.from?.id;
    if (!telegramUserId) return;

    // Detect message type
    const messageType = this.detectMessageType(message);

    // Handle commands
    if (messageType === 'COMMAND' && message.text) {
      await this.handleCommand(characterId, message);
      return;
    }

    // Get the bot token for sending replies
    const botToken = await this.getBotToken(characterId);
    if (!botToken) {
      logger.error({ characterId }, 'No bot token found');
      return;
    }

    // Rate limiting per user
    const rateLimitKey = `${telegramUserId}:${characterId}`;
    const rateLimit = await rateLimitCache.checkAndConsume(
      rateLimitKey,
      'bot_message',
      RateLimitConfigs.message,
    );

    if (rateLimit.remaining <= 0) {
      await sendMessage(botToken, {
        chat_id: message.chat.id,
        text: '⏳ You\'re sending messages too fast. Please wait a moment.',
        reply_to_message_id: message.message_id,
      });
      return;
    }

    // Look up or create user
    const user = await this.getOrCreateUser(telegramUserId, message);
    if (!user) {
      logger.error({ telegramUserId }, 'Failed to get or create user');
      return;
    }

    // Load character context
    const character = await this.getCharacterContext(characterId);
    if (!character) {
      await sendMessage(botToken, {
        chat_id: message.chat.id,
        text: 'This character is currently unavailable. Please try again later.',
      });
      return;
    }

    // Check access level
    if (character.accessLevel === 'PLUS_ONLY' && !user.isPlus) {
      await sendMessage(botToken, {
        chat_id: message.chat.id,
        text: '⭐ This character is available for Plus subscribers only.\n\nUpgrade to Plus to chat with premium characters!',
        reply_markup: this.buildMiniAppButton('Upgrade to Plus', `/plus`),
      });
      return;
    }

    // Check energy balance
    const energy = await energyService.getEnergyBalance(user.id, characterId);
    if (!energy || !energy.canSendMessage) {
      await this.sendNoEnergyMessage(botToken, message.chat.id, characterId, character.name);
      return;
    }

    // Send typing indicator
    await sendChatAction(botToken, message.chat.id, 'typing').catch(() => {});

    // Process with LLM
    let result: ProcessedResult;
    try {
      result = await this.processWithLLM(character, message, user.id);
    } catch (error) {
      logger.error({ error, characterId, userId: user.id }, 'LLM processing failed');
      await sendMessage(botToken, {
        chat_id: message.chat.id,
        text: 'Sorry, I\'m having trouble thinking right now. Please try again in a moment.',
      });
      return;
    }

    // Send the text response
    await sendMessage(botToken, {
      chat_id: message.chat.id,
      text: result.responseText,
      parse_mode: 'HTML',
    });

    // Send voice reply if character has voice enabled and user sent a voice message
    // or if the incoming message was a voice message (reply in kind)
    const shouldSendVoice =
      character.hasVoice &&
      character.voiceStyle &&
      ttsService.isAvailable() &&
      (messageType === 'VOICE' || message.voice);

    if (shouldSendVoice && user.isPlus) {
      await this.sendVoiceResponse(
        botToken,
        message.chat.id,
        result.responseText,
        character,
        user.id,
        characterId,
      );
    } else if (shouldSendVoice && !user.isPlus) {
      // Nudge non-Plus users about voice
      await sendMessage(botToken, {
        chat_id: message.chat.id,
        text: '🎙️ Voice replies are available for Plus subscribers!',
        reply_markup: this.buildMiniAppButton('Upgrade to Plus', '/plus'),
      });
    }

    // Store conversation messages in Redis for context window
    const userText = message.text || message.caption || '';
    this.storeConversationMessage(user.id, characterId, 'user', userText).catch(() => {});
    this.storeConversationMessage(user.id, characterId, 'assistant', result.responseText).catch(() => {});

    // Deduct energy AFTER successful response
    const energyResult = await energyService.useEnergy(user.id, characterId, 1);
    if (!energyResult.success) {
      logger.warn({ userId: user.id, characterId }, 'Failed to deduct energy (message already sent)');
    }

    // Track message for analytics (fire-and-forget)
    const responseTimeMs = Date.now() - startTime;
    this.trackMessage(user.id, characterId, messageType, true, result, responseTimeMs).catch(
      (err) => logger.error({ err }, 'Failed to track user message'),
    );
    this.trackMessage(user.id, characterId, 'TEXT', false, result, responseTimeMs).catch(
      (err) => logger.error({ err }, 'Failed to track bot response'),
    );

    // Real-time analytics counters
    analyticsService.trackMessageEvent(characterId, user.id).catch(() => {});
    if (messageType === 'VOICE') analyticsService.trackFeatureUsage('voice').catch(() => {});
    if (messageType === 'PHOTO') analyticsService.trackFeatureUsage('photo').catch(() => {});

    // Update bot metrics in cache
    this.updateBotMetrics(characterId, responseTimeMs).catch(() => {});
  }

  // ==========================================================================
  // COMMANDS
  // ==========================================================================

  private async handleCommand(characterId: string, message: TgMessage): Promise<void> {
    const botToken = await this.getBotToken(characterId);
    if (!botToken) return;

    const command = ((message.text ?? '').split(/\s+/)[0] ?? '').toLowerCase().replace(/@\w+$/, '');

    switch (command) {
      case '/start': {
        await this.handleStartCommand(characterId, botToken, message);
        break;
      }

      case '/help': {
        const character = await this.getCharacterContext(characterId);
        const name = character?.name ?? 'this character';
        await sendMessage(botToken, {
          chat_id: message.chat.id,
          text:
            `💬 Just send me a message to start chatting with ${name}!\n\n` +
            `Commands:\n` +
            `/start — Start a new conversation\n` +
            `/help — Show this help message\n` +
            `/energy — Check your energy balance\n` +
            `/menu — Open the action menu\n\n` +
            `Each message costs 1 energy. You get free daily energy, or you can buy more.`,
        });
        break;
      }

      case '/menu': {
        const character = await this.getCharacterContext(characterId);
        const name = character?.name ?? 'this character';
        const keyboard = this.buildMenuKeyboard(characterId, name);
        await sendMessage(botToken, {
          chat_id: message.chat.id,
          text: `📋 <b>Menu</b>\n\nChoose an action for ${this.escapeHtml(name)}:`,
          parse_mode: 'HTML',
          reply_markup: keyboard,
        });
        break;
      }

      case '/energy': {
        if (!message.from) break;
        const user = await userService.getUserByTelegramId(BigInt(message.from.id));
        if (user) {
          const energy = await energyService.getEnergyBalance(user.id, characterId);
          if (energy) {
            await sendMessage(botToken, {
              chat_id: message.chat.id,
              text:
                `⚡ Your Energy Balance:\n\n` +
                `Daily energy: ${energy.dailyEnergyRemaining} remaining\n` +
                `Bonus energy: ${energy.bonusEnergy}\n` +
                `Character energy: ${energy.characterEnergy}\n` +
                `Total available: ${energy.totalAvailable}\n\n` +
                (energy.totalAvailable < 5 ? `Running low? Buy more energy!` : `You're good to go! 🚀`),
              reply_markup: energy.totalAvailable < 5
                ? this.buildMiniAppButton('Buy Energy', `/catalog/${characterId}`)
                : undefined,
            });
          }
        }
        break;
      }

      default:
        // Unknown command — treat as normal message if it has text after the command
        break;
    }
  }

  // ==========================================================================
  // /START COMMAND
  // ==========================================================================

  private async handleStartCommand(
    characterId: string,
    botToken: string,
    message: TgMessage,
  ): Promise<void> {
    const character = await this.getCharacterContext(characterId);
    if (!character) {
      await sendMessage(botToken, {
        chat_id: message.chat.id,
        text: 'This character is currently unavailable.',
      });
      return;
    }

    // Parse deep link payload (e.g. /start ref_abc123)
    const payload = (message.text ?? '').split(/\s+/).slice(1).join(' ').trim();
    const referralCode = payload.startsWith('ref_') ? payload : null;

    // Get or create user
    let user: { id: string; isPlus: boolean } | null = null;
    let isNewUser = false;
    if (message.from) {
      const existingUser = await userService.getUserByTelegramId(BigInt(message.from.id));
      isNewUser = !existingUser;
      user = await this.getOrCreateUser(message.from.id, message);
    }

    // Build character info card
    const card = this.buildCharacterInfoCard(character);

    // Send welcome message
    await sendMessage(botToken, {
      chat_id: message.chat.id,
      text: character.welcomeMessage,
      parse_mode: 'HTML',
    });

    // Send character info card with action buttons
    const buttons: Array<Array<{ text: string; url?: string; callback_data?: string; web_app?: { url: string } }>> = [];

    // Mini App button to view full character profile
    const baseUrl = env.TELEGRAM_MINI_APP_URL || 'http://localhost:3000';
    buttons.push([
      { text: '🌐 Open in App', web_app: { url: `${baseUrl.replace(/\/$/, '')}/catalog/${characterId}` } },
    ]);

    // Action buttons row
    buttons.push([
      { text: '⭐ Rate Character', callback_data: 'rate_start' },
      { text: '⚡ Check Energy', callback_data: 'refresh_energy' },
    ]);

    // Menu button
    buttons.push([
      { text: '📋 Menu', callback_data: 'menu' },
    ]);

    await sendMessage(botToken, {
      chat_id: message.chat.id,
      text: card,
      parse_mode: 'HTML',
      reply_markup: { inline_keyboard: buttons },
    });

    // Show energy balance if user exists
    if (user) {
      const energy = await energyService.getEnergyBalance(user.id, characterId);
      if (energy) {
        const energyLine = energy.totalAvailable > 0
          ? `⚡ You have <b>${energy.totalAvailable}</b> energy available. Send a message to start chatting!`
          : `⚡ You're out of energy. Get more to start chatting!`;

        await sendMessage(botToken, {
          chat_id: message.chat.id,
          text: energyLine,
          parse_mode: 'HTML',
        });
      }
    }

    // Track new user interaction
    if (user) {
      this.trackStartInteraction(user.id, characterId, isNewUser, referralCode).catch(
        (err) => logger.error({ err }, 'Failed to track /start interaction'),
      );
    }
  }

  /**
   * Build a rich character info card for /start.
   */
  private buildCharacterInfoCard(character: CharacterContext): string {
    const lines: string[] = [];

    // Name and tagline
    lines.push(`<b>${this.escapeHtml(character.name)}</b>`);
    lines.push(`<i>${this.escapeHtml(character.tagline)}</i>`);
    lines.push('');

    // Description (truncated)
    if (character.description) {
      const desc = character.description.length > 200
        ? character.description.slice(0, 200) + '...'
        : character.description;
      lines.push(this.escapeHtml(desc));
      lines.push('');
    }

    // Stats line
    const stats: string[] = [];
    if (character.avgRating > 0) {
      const stars = '⭐'.repeat(Math.round(character.avgRating));
      stats.push(`${stars} ${character.avgRating.toFixed(1)} (${character.reviewCount})`);
    }
    if (character.totalUsers > 0) {
      stats.push(`👥 ${this.formatNumber(character.totalUsers)} users`);
    }
    if (character.totalMessages > 0) {
      stats.push(`💬 ${this.formatNumber(character.totalMessages)} messages`);
    }
    if (stats.length > 0) {
      lines.push(stats.join(' · '));
      lines.push('');
    }

    // Tags
    const tags: string[] = [];
    if (character.genres.length > 0) {
      tags.push(...character.genres.slice(0, 3).map((g) => `#${g.toLowerCase()}`));
    }
    if (character.personalityTags.length > 0) {
      tags.push(...character.personalityTags.slice(0, 3).map((t) => `#${t.toLowerCase().replace(/\s+/g, '_')}`));
    }
    if (tags.length > 0) {
      lines.push(tags.join(' '));
      lines.push('');
    }

    // Capabilities
    const caps: string[] = [];
    if (character.hasVoice) caps.push('🎙️ Voice');
    if (character.hasPhoto) caps.push('🖼️ Photos');
    if (character.accessLevel === 'PLUS_ONLY') caps.push('⭐ Plus Only');
    if (caps.length > 0) {
      lines.push(caps.join(' · '));
      lines.push('');
    }

    // Creator
    if (character.creatorName) {
      lines.push(`Created by @${this.escapeHtml(character.creatorName)}`);
    }

    return lines.join('\n');
  }

  /**
   * Track /start command interaction for analytics.
   */
  private async trackStartInteraction(
    userId: string,
    characterId: string,
    isNewUser: boolean,
    referralCode: string | null,
  ): Promise<void> {
    // Track as a COMMAND message
    await prisma.message.create({
      data: {
        userId,
        characterId,
        type: 'COMMAND',
        isFromUser: true,
      },
    });

    // Real-time bot start analytics counter
    analyticsService.trackBotStart(characterId, userId).catch(() => {});

    // Increment totalUsers on first interaction
    if (isNewUser) {
      await prisma.character.update({
        where: { id: characterId },
        data: { totalUsers: { increment: 1 } },
      }).catch(() => {});
    }

    // Log referral if present
    if (referralCode) {
      logger.info(
        { userId, characterId, referralCode },
        'User started via referral deep link',
      );
    }
  }

  /**
   * Format large numbers with K/M suffixes.
   */
  private formatNumber(n: number): string {
    if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
    if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
    return n.toString();
  }

  // ==========================================================================
  // CALLBACK QUERIES
  // ==========================================================================

  private async handleCallbackQuery(
    characterId: string,
    query: TgCallbackQuery,
  ): Promise<void> {
    const botToken = await this.getBotToken(characterId);
    if (!botToken) return;

    const data = query.data ?? '';
    const chatId = query.message?.chat.id;
    const messageId = query.message?.message_id;
    const telegramUserId = query.from.id;

    logger.debug({ characterId, data, telegramUserId }, 'Callback query received');

    try {
      // Route callback data to handler
      if (data === 'menu') {
        await this.handleMenuCallback(characterId, botToken, query, chatId!, messageId!);
      } else if (data === 'refresh_energy') {
        await this.handleRefreshEnergyCallback(characterId, botToken, query, chatId!, telegramUserId);
      } else if (data === 'rate_start') {
        await this.handleRateStartCallback(characterId, botToken, query, chatId!, messageId!);
      } else if (data.startsWith('rate:')) {
        await this.handleRateCallback(characterId, botToken, query, chatId!, messageId!, telegramUserId);
      } else if (data === 'buy_energy') {
        await this.handleBuyEnergyCallback(characterId, botToken, query);
      } else if (data === 'view_profile') {
        await this.handleViewProfileCallback(characterId, botToken, query);
      } else {
        // Unknown callback — just acknowledge
        await answerCallbackQuery(botToken, query.id);
      }
    } catch (error) {
      logger.error({ error, characterId, data }, 'Callback query handler failed');
      await answerCallbackQuery(botToken, query.id, {
        text: 'Something went wrong. Please try again.',
      }).catch(() => {});
    }
  }

  /**
   * Show the main bot menu with inline keyboard.
   */
  private async handleMenuCallback(
    characterId: string,
    botToken: string,
    query: TgCallbackQuery,
    chatId: number,
    messageId: number,
  ): Promise<void> {
    const character = await this.getCharacterContext(characterId);
    const name = character?.name ?? 'this character';

    const keyboard = this.buildMenuKeyboard(characterId, name);

    await editMessageText(
      botToken,
      chatId,
      messageId,
      `📋 <b>Menu</b>\n\nChoose an action for ${this.escapeHtml(name)}:`,
      { parse_mode: 'HTML', reply_markup: keyboard },
    ).catch(() => {
      // If edit fails (e.g. message too old), send a new message
      sendMessage(botToken, {
        chat_id: chatId,
        text: `📋 <b>Menu</b>\n\nChoose an action for ${this.escapeHtml(name)}:`,
        parse_mode: 'HTML',
        reply_markup: keyboard,
      }).catch(() => {});
    });

    await answerCallbackQuery(botToken, query.id);
  }

  /**
   * Refresh and display the user's current energy balance.
   */
  private async handleRefreshEnergyCallback(
    characterId: string,
    botToken: string,
    query: TgCallbackQuery,
    chatId: number,
    telegramUserId: number,
  ): Promise<void> {
    const user = await userService.getUserByTelegramId(BigInt(telegramUserId));
    if (!user) {
      await answerCallbackQuery(botToken, query.id, {
        text: 'Send a message first to create your account!',
        show_alert: true,
      });
      return;
    }

    const energy = await energyService.getEnergyBalance(user.id, characterId);
    if (energy) {
      await answerCallbackQuery(botToken, query.id, {
        text:
          `⚡ Energy: ${energy.totalAvailable}\n` +
          `Daily: ${energy.dailyEnergyRemaining} | Bonus: ${energy.bonusEnergy}`,
      });
    } else {
      await answerCallbackQuery(botToken, query.id, {
        text: '⚡ Could not fetch energy balance.',
      });
    }
  }

  /**
   * Show the rating selection keyboard (1-5 stars).
   */
  private async handleRateStartCallback(
    characterId: string,
    botToken: string,
    query: TgCallbackQuery,
    chatId: number,
    messageId: number,
  ): Promise<void> {
    const character = await this.getCharacterContext(characterId);
    const name = character?.name ?? 'this character';

    const ratingButtons = [1, 2, 3, 4, 5].map((n) => ({
      text: '⭐'.repeat(n),
      callback_data: `rate:${n}`,
    }));

    const keyboard = {
      inline_keyboard: [
        ratingButtons,
        [{ text: '« Back to Menu', callback_data: 'menu' }],
      ],
    };

    await editMessageText(
      botToken,
      chatId,
      messageId,
      `⭐ <b>Rate ${this.escapeHtml(name)}</b>\n\nHow would you rate your experience?`,
      { parse_mode: 'HTML', reply_markup: keyboard },
    ).catch(() => {
      sendMessage(botToken, {
        chat_id: chatId,
        text: `⭐ <b>Rate ${this.escapeHtml(name)}</b>\n\nHow would you rate your experience?`,
        parse_mode: 'HTML',
        reply_markup: keyboard,
      }).catch(() => {});
    });

    await answerCallbackQuery(botToken, query.id);
  }

  /**
   * Handle a star rating submission.
   */
  private async handleRateCallback(
    characterId: string,
    botToken: string,
    query: TgCallbackQuery,
    chatId: number,
    messageId: number,
    telegramUserId: number,
  ): Promise<void> {
    const rating = parseInt(query.data!.split(':')[1]!, 10);
    if (isNaN(rating) || rating < 1 || rating > 5) {
      await answerCallbackQuery(botToken, query.id, { text: 'Invalid rating.' });
      return;
    }

    const user = await userService.getUserByTelegramId(BigInt(telegramUserId));
    if (!user) {
      await answerCallbackQuery(botToken, query.id, {
        text: 'Send a message first to create your account!',
        show_alert: true,
      });
      return;
    }

    // Upsert the review
    try {
      await prisma.review.upsert({
        where: {
          userId_characterId: {
            userId: user.id,
            characterId,
          },
        },
        create: {
          userId: user.id,
          characterId,
          rating,
        },
        update: {
          rating,
          updatedAt: new Date(),
        },
      });

      // Recalculate character average rating
      const stats = await prisma.review.aggregate({
        where: { characterId },
        _avg: { rating: true },
        _count: { rating: true },
      });

      await prisma.character.update({
        where: { id: characterId },
        data: {
          avgRating: stats._avg.rating ?? 0,
          reviewCount: stats._count.rating,
        },
      }).catch(() => {});

      const stars = '⭐'.repeat(rating);
      const keyboard = {
        inline_keyboard: [
          [{ text: '« Back to Menu', callback_data: 'menu' }],
        ],
      };

      await editMessageText(
        botToken,
        chatId,
        messageId,
        `${stars}\n\nThanks for your rating! Your feedback helps other users find great characters.`,
        { reply_markup: keyboard },
      ).catch(() => {});

      await answerCallbackQuery(botToken, query.id, {
        text: `Rated ${rating} star${rating !== 1 ? 's' : ''}!`,
      });

      logger.info({ userId: user.id, characterId, rating }, 'Character rated via bot');
    } catch (error) {
      logger.error({ error, characterId, telegramUserId }, 'Failed to save rating');
      await answerCallbackQuery(botToken, query.id, {
        text: 'Failed to save your rating. Please try again.',
        show_alert: true,
      });
    }
  }

  /**
   * "Buy Energy" button — acknowledge and direct to Mini App.
   */
  private async handleBuyEnergyCallback(
    characterId: string,
    botToken: string,
    query: TgCallbackQuery,
  ): Promise<void> {
    const baseUrl = env.TELEGRAM_MINI_APP_URL || 'http://localhost:3000';
    const url = `${baseUrl.replace(/\/$/, '')}/catalog/${characterId}`;

    await answerCallbackQuery(botToken, query.id, {
      text: 'Opening energy purchase page...',
    });

    // Send a message with the direct link since callback_query can't open URLs
    if (query.message?.chat.id) {
      await sendMessage(botToken, {
        chat_id: query.message.chat.id,
        text: '⚡ Tap below to buy more energy:',
        reply_markup: {
          inline_keyboard: [
            [{ text: '⚡ Buy Energy', web_app: { url } }],
          ],
        },
      }).catch(() => {});
    }
  }

  /**
   * "View Profile" button — acknowledge and direct to Mini App.
   */
  private async handleViewProfileCallback(
    characterId: string,
    botToken: string,
    query: TgCallbackQuery,
  ): Promise<void> {
    const baseUrl = env.TELEGRAM_MINI_APP_URL || 'http://localhost:3000';
    const url = `${baseUrl.replace(/\/$/, '')}/catalog/${characterId}`;

    await answerCallbackQuery(botToken, query.id, {
      text: 'Opening character profile...',
    });

    if (query.message?.chat.id) {
      await sendMessage(botToken, {
        chat_id: query.message.chat.id,
        text: '🌐 Tap below to view the full profile:',
        reply_markup: {
          inline_keyboard: [
            [{ text: '🌐 Open Profile', web_app: { url } }],
          ],
        },
      }).catch(() => {});
    }
  }

  /**
   * Build the main menu inline keyboard for a character bot.
   */
  private buildMenuKeyboard(
    characterId: string,
    _characterName: string,
  ): Record<string, unknown> {
    const baseUrl = env.TELEGRAM_MINI_APP_URL || 'http://localhost:3000';
    const profileUrl = `${baseUrl.replace(/\/$/, '')}/catalog/${characterId}`;
    const energyUrl = `${baseUrl.replace(/\/$/, '')}/catalog/${characterId}`;

    return {
      inline_keyboard: [
        [
          { text: '🌐 View Profile', web_app: { url: profileUrl } },
          { text: '⚡ Buy Energy', web_app: { url: energyUrl } },
        ],
        [
          { text: '⭐ Rate Character', callback_data: 'rate_start' },
          { text: '🔄 Check Energy', callback_data: 'refresh_energy' },
        ],
      ],
    };
  }

  // ==========================================================================
  // LLM INTEGRATION
  // ==========================================================================

  /**
   * Process a message with the LLM via OpenRouter / custom provider.
   */
  private async processWithLLM(
    character: CharacterContext,
    message: TgMessage,
    userId: string,
  ): Promise<ProcessedResult> {
    const startTime = Date.now();
    const userText = message.text || message.caption || '';

    // If no LLM provider is configured, return placeholder
    if (!llmService.hasProvider()) {
      return {
        responseText:
          `I'm <b>${this.escapeHtml(character.name)}</b>. ` +
          `LLM provider is not configured yet — please set OPENROUTER_API_KEY.`,
        inputTokens: 0,
        outputTokens: 0,
        responseTimeMs: Date.now() - startTime,
        model: 'none',
      };
    }

    // Build conversation history from recent messages
    const history = await this.getConversationHistory(userId, character.characterId);

    // Build the messages array with system prompt + history + current message
    const messages = llmService.buildMessages(
      character.systemPrompt,
      history,
      userText,
    );

    // Call LLM
    const llmResponse = await llmService.chat({
      messages,
      temperature: character.creativity,
    });

    return {
      responseText: llmResponse.text,
      inputTokens: llmResponse.inputTokens,
      outputTokens: llmResponse.outputTokens,
      responseTimeMs: llmResponse.latencyMs,
      model: llmResponse.model,
    };
  }

  /**
   * Load recent conversation history for context window.
   */
  private async getConversationHistory(
    userId: string,
    characterId: string,
  ): Promise<Array<{ role: 'user' | 'assistant'; content: string }>> {
    // We store messages without content for privacy in the DB (Message model).
    // For conversation context we use a Redis-backed short-term store.
    const key = `conv:${userId}:${characterId}`;
    const raw = await import('../utils/redis.js').then((m) => m.redis.lrange(key, 0, env.LLM_MAX_CONTEXT_MESSAGES - 1));

    const history: Array<{ role: 'user' | 'assistant'; content: string }> = [];
    for (const item of raw) {
      try {
        history.push(JSON.parse(item));
      } catch { /* skip malformed */ }
    }

    return history;
  }

  /**
   * Store a message in the conversation history (Redis list, short-lived).
   */
  private async storeConversationMessage(
    userId: string,
    characterId: string,
    role: 'user' | 'assistant',
    content: string,
  ): Promise<void> {
    const key = `conv:${userId}:${characterId}`;
    const redis = (await import('../utils/redis.js')).redis;
    const entry = JSON.stringify({ role, content });
    await redis.rpush(key, entry);
    // Keep only last N messages
    await redis.ltrim(key, -(env.LLM_MAX_CONTEXT_MESSAGES), -1);
    // Expire after 24h of inactivity
    await redis.expire(key, 86400);
  }

  // ==========================================================================
  // HELPERS
  // ==========================================================================

  /**
   * Generate and send a voice message for the character's response.
   */
  private async sendVoiceResponse(
    botToken: string,
    chatId: number,
    responseText: string,
    character: CharacterContext,
    userId: string,
    characterId: string,
  ): Promise<void> {
    try {
      // Send "uploading voice" indicator
      await sendChatAction(botToken, chatId, 'upload_voice').catch(() => {});

      // Strip HTML tags for TTS input
      const plainText = responseText.replace(/<[^>]*>/g, '');
      if (!plainText.trim()) return;

      // Resolve voice ID from character's voice style
      const { provider, voiceId } = ttsService.resolveVoiceId(character.voiceStyle!);

      // Generate audio
      const ttsResult = await ttsService.synthesize({
        text: plainText,
        voiceId,
        provider,
      });

      // Send voice message
      await sendVoice(botToken, chatId, ttsResult.audio);

      // Track voice message (fire-and-forget)
      prisma.message.create({
        data: {
          userId,
          characterId,
          type: 'VOICE',
          isFromUser: false,
          ttsCost: ttsResult.cost,
        },
      }).catch((err) => logger.error({ err }, 'Failed to track voice message'));

      logger.debug(
        {
          characterId,
          provider: ttsResult.provider,
          chars: ttsResult.characterCount,
          audioBytes: ttsResult.audio.length,
        },
        'Voice response sent',
      );
    } catch (error) {
      if (error instanceof TTSError) {
        logger.warn({ error: error.message, characterId }, 'TTS failed, text response already sent');
      } else {
        logger.error({ error, characterId }, 'Voice response failed');
      }
      // Text response was already sent, so voice failure is non-fatal
    }
  }

  private async getBotToken(characterId: string): Promise<string | null> {
    const character = await prisma.character.findUnique({
      where: { id: characterId },
      select: { botToken: true },
    });

    if (!character?.botToken) return null;

    try {
      return decrypt(character.botToken);
    } catch {
      logger.error({ characterId }, 'Failed to decrypt bot token');
      return null;
    }
  }

  private async getOrCreateUser(
    telegramUserId: number,
    message: TgMessage,
  ): Promise<{ id: string; isPlus: boolean } | null> {
    try {
      // Try to find existing user
      let user = await userService.getUserByTelegramId(BigInt(telegramUserId));

      if (!user) {
        // Create a new user from the Telegram message data
        user = await prisma.user.create({
          data: {
            telegramId: BigInt(telegramUserId),
            firstName: message.from?.first_name ?? 'User',
            lastName: message.from?.last_name ?? null,
            username: message.from?.username ?? null,
            languageCode: message.from?.language_code ?? 'en',
          },
        });
        logger.info({ telegramUserId, userId: user.id }, 'New user created from bot interaction');
      }

      return { id: user.id, isPlus: user.isPlus };
    } catch (error) {
      logger.error({ error, telegramUserId }, 'Failed to get or create user');
      return null;
    }
  }

  private async getCharacterContext(characterId: string): Promise<CharacterContext | null> {
    const character = await prisma.character.findUnique({
      where: { id: characterId },
      select: {
        id: true,
        name: true,
        tagline: true,
        description: true,
        avatarUrl: true,
        systemPrompt: true,
        welcomeMessage: true,
        creativity: true,
        personalityTags: true,
        genres: true,
        hasVoice: true,
        voiceStyle: true,
        hasPhoto: true,
        accessLevel: true,
        isAdult: true,
        status: true,
        totalMessages: true,
        totalUsers: true,
        avgRating: true,
        reviewCount: true,
        creator: { select: { username: true, firstName: true } },
      },
    });

    if (!character || (character.status !== 'PUBLISHED' && character.status !== 'DRAFT')) {
      return null;
    }

    return {
      characterId: character.id,
      name: character.name,
      tagline: character.tagline,
      description: character.description,
      avatarUrl: character.avatarUrl,
      systemPrompt: character.systemPrompt,
      welcomeMessage: character.welcomeMessage,
      creativity: character.creativity,
      personalityTags: character.personalityTags,
      genres: character.genres,
      hasVoice: character.hasVoice,
      voiceStyle: character.voiceStyle,
      hasPhoto: character.hasPhoto,
      accessLevel: character.accessLevel,
      isAdult: character.isAdult,
      totalMessages: character.totalMessages,
      totalUsers: character.totalUsers,
      avgRating: character.avgRating,
      reviewCount: character.reviewCount,
      creatorName: character.creator.username || character.creator.firstName,
    };
  }

  private async sendNoEnergyMessage(
    botToken: string,
    chatId: number,
    characterId: string,
    characterName: string,
  ): Promise<void> {
    await sendMessage(botToken, {
      chat_id: chatId,
      text:
        `⚡ You've run out of energy to chat with ${characterName}.\n\n` +
        `Buy more energy or wait for your daily free energy to reset!`,
      reply_markup: this.buildMiniAppButton('Buy Energy', `/catalog/${characterId}`),
    });
  }

  private buildMiniAppButton(
    text: string,
    path: string,
  ): Record<string, unknown> {
    const baseUrl = env.TELEGRAM_MINI_APP_URL || `http://localhost:3000`;
    // `web_app` (not `url`) launches the page as a Telegram Mini App so the
    // SDK / initData / Stars sheet all work. Telegram requires HTTPS here.
    return {
      inline_keyboard: [
        [
          {
            text,
            web_app: { url: `${baseUrl.replace(/\/$/, '')}${path}` },
          },
        ],
      ],
    };
  }

  private async trackMessage(
    userId: string,
    characterId: string,
    type: MessageType | string,
    isFromUser: boolean,
    result: ProcessedResult,
    responseTimeMs: number,
  ): Promise<void> {
    // Calculate AI cost for bot responses
    let aiCost: number | null = null;
    if (!isFromUser && result.inputTokens && result.outputTokens && result.model) {
      const cost = llmService.estimateCost(result.model, result.inputTokens, result.outputTokens);
      aiCost = cost.totalCost;
    }

    await prisma.message.create({
      data: {
        userId,
        characterId,
        type: type as MessageType,
        isFromUser,
        inputTokens: isFromUser ? null : result.inputTokens || null,
        outputTokens: isFromUser ? null : result.outputTokens || null,
        responseTimeMs: isFromUser ? null : responseTimeMs,
        aiCost,
      },
    });

    // Increment character stats
    if (isFromUser) {
      await prisma.character.update({
        where: { id: characterId },
        data: { totalMessages: { increment: 1 } },
      }).catch(() => {});
    }
  }

  private async updateBotMetrics(characterId: string, responseTimeMs: number): Promise<void> {
    const cached = await botCache.getBotInstance(characterId);
    if (!cached) return;

    // Running average for response time
    const count = cached.messagesPerMin + 1;
    const newAvg = cached.avgResponseMs + (responseTimeMs - cached.avgResponseMs) / count;

    await botCache.setBotInstance({
      ...cached,
      avgResponseMs: Math.round(newAvg),
      messagesPerMin: count,
      lastHeartbeat: Date.now(),
    });
  }

  private detectMessageType(message: TgMessage): MessageType {
    if (message.text?.startsWith('/')) return 'COMMAND';
    if (message.voice) return 'VOICE';
    if (message.photo) return 'PHOTO';
    return 'TEXT';
  }

  private escapeHtml(text: string): string {
    return text
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }
}

export const messageHandler = new MessageHandlerService();
