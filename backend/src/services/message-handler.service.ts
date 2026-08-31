import crypto from 'crypto';
import { prisma } from '../utils/db.js';
import { redis } from '../utils/redis.js';
import { decrypt } from '../utils/encryption.js';
import { characterWebhookSecret, verifySecretToken } from '../utils/webhook-secret.js';
import { miniAppButton } from '../utils/mini-app-link.js';
import {
  TelegramBotApiError,
  sendMessage,
  sendMessageDraft,
  sendChatAction,
  sendVoice,
  sendPhotoByUrl,
  answerCallbackQuery,
  editMessageText,
  type TgUpdate,
  type TgMessage,
  type TgCallbackQuery,
  type SendMessageOptions,
} from '../utils/telegram-bot.js';
import { energyService } from './energy.service.js';
import { revenueService } from './revenue.service.js';
import { checkImagePrompt, logRefusal } from './content-safety.js';
import { userService } from './user.service.js';
import { llmService } from './llm.service.js';
import { ttsService, TTSError } from './tts.service.js';
import { imageGenService, ImageGenError } from './imagegen.service.js';
import { paymentService } from './payment.service.js';
import { botCache } from './cache/bot.cache.js';
import { rateLimitCache, RateLimitConfigs } from './cache/ratelimit.cache.js';
import { env } from '../config/index.js';
import { createChildLogger } from '../utils/logger.js';
import { analyticsService } from './analytics.service.js';
import type { MessageType } from '@prisma/client';

const logger = createChildLogger('message-handler');

// ============================================================================
// PHOTO PROTOCOL
// ============================================================================
// Appended to the character's system prompt. Teaches the model when (and how)
// to request that the platform generate a photo of itself for the user. The
// handler intercepts the tag, charges energy, calls Replicate, and sends the
// resulting image as a Telegram photo. The model never produces image bytes.

const PHOTO_PROTOCOL = `[PHOTO PROTOCOL]
You are an AI character that can send the user generated photos OF YOURSELF in different scenes/outfits/poses. The platform generates the actual image; your job is only to decide when one should be sent.

Rules:
- If the user clearly and explicitly asks you to send a photo of yourself (e.g. "send me a pic", "show me your body", "selfie please", "I want to see you in X"), respond with the tag
  <photo>detailed visual description of yourself in the requested scene</photo>
  followed by a short in-character line. The tag MUST contain a vivid description of YOUR appearance + the scene/pose/outfit, written for an image-generation model. Do NOT describe other people. Do NOT copy any example verbatim — synthesize a fresh description from YOUR character profile above.
- If the request is ambiguous, playful, or you'd want to charge them, do NOT emit the tag. Instead, ask in-character whether they want a pic and mention it costs ⚡15 (e.g. "want me to send you one, babe? it'll cost 15⚡ 💋"). Wait for their next reply.
- If the user then confirms ("yes", "sure", "do it", "please", etc.), emit the <photo>...</photo> tag in your next reply.
- Never describe a different person. Every photo is of YOU. If you are male, describe a man. If you are female, describe a woman. Match YOUR character profile, not any template.
- Never emit the tag unprompted.
- Outside of the tag, keep responses in-character.

Tag content checklist (build the description from YOUR character profile, do not copy these words):
1. Your gender, age range, and body type
2. Your hair (color, length, style) and skin tone
3. Your facial features and expression
4. The outfit — either what the user requested, or one that fits your character
5. The pose / setting / activity matching the user's request
6. Lighting and photo style (cinematic, soft, dramatic — whatever fits the mood)

Format: <photo>[your description, comma-separated visual keywords]</photo> followed by a short in-character line.

LANGUAGE LOCK: The <photo>...</photo> tag content MUST be in English (image models are English-trained). But the SHORT IN-CHARACTER LINE that follows the tag, and every other reply, MUST be in the EXACT same language the user just wrote in. If the user wrote in Russian, the line after the tag is in Russian. Do NOT switch the chat to English just because this protocol is written in English. Only the tag's INNER content is English-only.`;

// Appended to the system prompt when the character has voice + TTS is wired up.
// The handler decides at runtime whether to actually convert the reply to audio
// (based on the user's intent); the LLM's only job is to NOT deny voice capability,
// since previously it defaulted to "I can only chat via text" even though the
// platform was synthesizing audio behind its back.
const VOICE_PROTOCOL = `[VOICE PROTOCOL]
You can send voice messages. If the user asks for a voice reply (in any language), respond naturally as if speaking aloud — the platform converts your text reply to audio automatically. Do NOT say things like "I can only communicate via text" or "I can't send voice messages" — those statements are false. Just answer the user normally; if they asked for voice, your reply will be delivered as audio. Keep replies concise enough to listen to (a few sentences, not multiple paragraphs). Avoid stage directions like *laughs* or *smiles* in voice replies — they get read aloud literally and sound strange.

LANGUAGE LOCK: Always reply in the EXACT same language the user just wrote in. If the user's last message is in Russian, reply in Russian. If in Spanish, Spanish. Do NOT switch to English because this protocol is written in English. Do NOT switch language between turns. Match the user's language for every single message including voice replies.`;

const PHOTO_TAG_REGEX = /<photo>([\s\S]*?)<\/photo>/i;
// Confirmation words. English uses \b boundaries; Cyrillic patterns don't
// because \w in JS regex is ASCII-only (a word boundary never matches next
// to a Cyrillic char). Same trick used in VOICE_REQUEST.
// Confirmation patterns. English uses \b. Russian uses (?:^|\s|[!?.,])…(?:$|\s|[!?.,])
// because \b in JS regex is ASCII-only and never matches adjacent to Cyrillic.
const YES_PATTERNS = /\b(yes|yeah|yep|yup|sure|please|pls|plz|ok|okay|do it|send|show|gimme|gimmie|i want|i'd like|let's see|let me see|y)\b|(?:^|[\s!?.,])(да|давай|конечно|хочу|ага|угу|ок|окей|валяй|жги|можно|можешь)(?:$|[\s!?.,])/i;
const EXPLICIT_PHOTO_REQUEST = /\b(send|show|gimme|gimmie|share|send me|show me)[^.?!]*\b(pic|picture|photo|selfie|nude|body|photo of you|image)\b|(скинь|пришли|покажи|отправь|кинь)[^.?!]*?(фотк|фото|селфи|пикч|снимок|картинк)/i;
const PHOTO_KEYWORD = /\b(pic|picture|photo|selfie|nude|body shot|image)\b|фотк[а-яё]*|селфи|пикч[а-яё]*|снимок|картинк[а-яё]*/i;
// Matches the bot's own "want me to send you a pic? costs N energy" question —
// used to detect that we're awaiting a photo confirmation from the user.
const PHOTO_CONFIRM_ASK = /(want.{0,30}(pic|photo|selfie|one)|cost.{0,15}(15|⚡)|хочешь.{0,30}(фотк|фото|пик|селфи|увидеть)|будет стоить.{0,15}(15|⚡))/i;
// Detects when the user asks (in text) for a voice/audio reply — so the bot can
// respond with TTS audio even though the inbound message was text. English +
// Russian forms. "voice" alone (e.g. "I love your voice") deliberately does not
// match — we require it paired with message/note/reply or a verb like "send".
// Note: no \b around Cyrillic patterns — \w in JS regex is ASCII-only, so \b
// would never match adjacent to Cyrillic characters.
const VOICE_REQUEST = /\b(voice\s+(message|msg|note|memo|reply|response|recording)|audio\s+(message|msg|reply|response)|send(\s+me)?(\s+a)?\s+(voice|audio)|read\s+(it\s+)?aloud|say\s+(it\s+)?out\s+loud)\b|голосов[а-яё]*|аудио[а-яё\s-]*сообщ[а-яё]*/i;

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
  languages: string[];
  hasVoice: boolean;
  voiceStyle: string | null;
  hasPhoto: boolean;
  artStyle: string | null;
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
  isFallback: boolean;
  /** True when the reply has already been delivered to Telegram (streaming path). */
  delivered?: boolean;
}

// ============================================================================
// SERVICE
// ============================================================================

class MessageHandlerService {
  /** Telegram's retry schedule spans minutes; outlive it comfortably. */
  private static readonly UPDATE_DEDUPE_TTL_SECONDS = 3600;

  // Per-(characterId, telegramUserId) serialization. When a user fires off
  // several messages back-to-back, the streaming-edit calls used to interleave
  // — the two in-flight LLM replies would each post draft frames to the same
  // chat, making the visible message flicker between the two answers until
  // both finished. We now chain handlers per user so a second message waits
  // for the first to fully deliver before its own stream starts.
  private readonly messageLocks = new Map<string, Promise<void>>();

  /**
   * Process an incoming Telegram webhook update.
   */
  async handleUpdate(characterId: string, update: TgUpdate): Promise<void> {
    try {
      // Telegram retries an update until it gets a 200, and the route ACKs
      // before processing — so a dropped response, a restart, or a slow reply
      // replays the whole thing: another LLM call, another energy charge,
      // another photo billed to Replicate. update_id was previously only
      // logged. SET NX makes the first delivery win and the rest no-ops.
      if (!(await this.claimUpdate(characterId, update.update_id))) {
        logger.debug({ characterId, updateId: update.update_id }, 'Duplicate update, skipping');
        return;
      }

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

      // Above the callback/message split on purpose: a ban has to cover
      // messages, commands and inline buttons, and each of those enters
      // through a different branch below. One gate here covers all three, and
      // any future branch that resolves a user gets it for free.
      //
      // The payment branches above stay above it deliberately — money that has
      // already moved must still be credited and refunded.
      const fromId = update.callback_query?.from?.id ?? update.message?.from?.id;
      if (fromId !== undefined && (await this.refuseIfBanned(characterId, update, fromId))) {
        return;
      }

      // Same altitude, same reasoning: an 18+ conversation has to be refused
      // for messages, commands and inline buttons alike. This is the surface a
      // user reaches from a deep link without the Mini App ever loading, so
      // the interstitial there cannot be what enforces it.
      if (fromId !== undefined && (await this.refuseIfUndeclared(characterId, update, fromId))) {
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
   * Refuse an update from a banned account. Returns true when it was refused.
   *
   * A ban blocked Mini App login and every API call and did nothing at all
   * here, which is the surface the abuse happens on: the operator pressed the
   * platform's terminal button and the abuser carried on chatting to the bot.
   *
   * Read-only lookup, not getOrCreate: an unknown Telegram id returns null and
   * first contact is unchanged, so handleStartCommand still sees a new user as
   * new.
   */
  private async refuseIfBanned(
    characterId: string,
    update: TgUpdate,
    telegramUserId: number,
  ): Promise<boolean> {
    let user;
    try {
      user = await userService.getUserByTelegramId(BigInt(telegramUserId));
    } catch (error) {
      // Fail open, the same way update dedupe does. A lookup blip must not
      // silence real users.
      logger.warn({ error, characterId, telegramUserId }, 'Ban check unavailable, processing anyway');
      return false;
    }

    if (!user?.isBanned) return false;

    logger.info({ characterId, telegramUserId, userId: user.id }, 'Refused update from banned account');

    const botToken = await this.getBotToken(characterId);
    if (!botToken) return true;

    try {
      if (update.callback_query) {
        // Telegram requires every callback query be answered; an alert is the
        // reply, and it is not an outbound message.
        await answerCallbackQuery(botToken, update.callback_query.id, {
          text: 'This account is suspended.',
          show_alert: true,
        });
      } else if (update.message?.chat.id !== undefined && (await this.claimBannedNotice(characterId, telegramUserId))) {
        // Told once an hour, not once per message. The per-user rate limiter
        // sits below this gate now, so a banned spammer could otherwise turn
        // our own outbound into the problem.
        await sendMessage(botToken, {
          chat_id: update.message.chat.id,
          text: 'This account is suspended.',
        });
      }
    } catch (error) {
      logger.warn({ error, characterId, telegramUserId }, 'Could not deliver suspension notice');
    }

    return true;
  }

  /**
   * Refuse a conversation with an 18+ character until the user has answered
   * the age question. Returns true when it was refused.
   *
   * Fails CLOSED, unlike refuseIfBanned directly above. That one fails open
   * because a lookup blip there costs one more message from an account we
   * already decided to ban; a blip here would put a minor in an 18+
   * conversation. Different cost of being wrong.
   *
   * The bot carries its own copy of the question, because a user who arrived
   * by deep link has never seen the Mini App and pointing them at a button
   * there would leave them stuck.
   */
  private async refuseIfUndeclared(
    characterId: string,
    update: TgUpdate,
    telegramUserId: number,
  ): Promise<boolean> {
    // The answers to the question itself must get through the gate.
    const callbackData = update.callback_query?.data ?? '';
    if (callbackData === 'age:yes' || callbackData === 'age:no') return false;

    // Cheapest check first: nobody is asked their age to talk to a SFW bot.
    let character;
    try {
      character = await prisma.character.findUnique({
        where: { id: characterId },
        select: { isAdult: true },
      });
    } catch (error) {
      logger.error({ error, characterId }, 'Age gate could not read the character');
      return true;
    }
    if (!character?.isAdult) return false;

    let user;
    try {
      // Read-only, like refuseIfBanned: an unknown Telegram id is gated
      // without creating a row, so first contact stays first contact.
      user = await userService.getUserByTelegramId(BigInt(telegramUserId));
    } catch (error) {
      logger.error({ error, characterId, telegramUserId }, 'Age gate lookup failed');
      return true;
    }

    if (user?.ageDeclaredAt && user.isAdultEnabled) return false;

    const botToken = await this.getBotToken(characterId);
    if (!botToken) return true;

    try {
      if (update.callback_query) {
        await answerCallbackQuery(botToken, update.callback_query.id, {
          text: 'This character is 18+. Confirm your age first.',
          show_alert: true,
        });
      } else if (
        update.message?.chat.id !== undefined &&
        (await this.claimAgeNotice(characterId, telegramUserId))
      ) {
        await sendMessage(botToken, {
          chat_id: update.message.chat.id,
          text: 'This character is for adults only. Are you 18 or older?',
          reply_markup: {
            inline_keyboard: [
              [{ text: 'I am 18 or older', callback_data: 'age:yes' }],
              [{ text: 'I am under 18', callback_data: 'age:no' }],
            ],
          },
        });
      }
    } catch (error) {
      logger.warn({ error, characterId, telegramUserId }, 'Could not deliver the age question');
    }

    return true;
  }

  /** One age question per user per character per hour. */
  private async claimAgeNotice(characterId: string, telegramUserId: number): Promise<boolean> {
    try {
      const claimed = await redis.set(
        `age-notice:${characterId}:${telegramUserId}`,
        '1',
        'EX',
        3600,
        'NX',
      );
      return claimed === 'OK';
    } catch {
      // Closed, as with the suspension notice: a Redis blip costs a prompt,
      // not a flood.
      return false;
    }
  }

  /** One suspension notice per user per character per hour. */
  private async claimBannedNotice(characterId: string, telegramUserId: number): Promise<boolean> {
    try {
      const claimed = await redis.set(
        `banned-notice:${characterId}:${telegramUserId}`,
        '1',
        'EX',
        3600,
        'NX',
      );
      return claimed === 'OK';
    } catch {
      // Fail closed here: a Redis blip should cost a notice, not risk a flood.
      return false;
    }
  }

  /**
   * Claim an update id so it is processed exactly once.
   *
   * Returns false when this delivery has already been claimed. The window is
   * generous because Telegram's own retry schedule spans minutes.
   */
  private async claimUpdate(characterId: string, updateId: number | undefined): Promise<boolean> {
    if (typeof updateId !== 'number') return true;

    try {
      const claimed = await redis.set(
        `update:${characterId}:${updateId}`,
        '1',
        'EX',
        MessageHandlerService.UPDATE_DEDUPE_TTL_SECONDS,
        'NX',
      );
      return claimed === 'OK';
    } catch (error) {
      // Never let a Redis blip drop a real message — fail open.
      logger.warn({ error, characterId, updateId }, 'Update dedupe unavailable, processing anyway');
      return true;
    }
  }

  /**
   * Verify the webhook secret from Telegram.
   */
  verifyWebhookSecret(characterId: string, secretToken: string | undefined): boolean {
    return verifySecretToken(secretToken, characterWebhookSecret(characterId));
  }

  // ==========================================================================
  // MESSAGE HANDLING
  // ==========================================================================

  private async handleMessage(characterId: string, message: TgMessage): Promise<void> {
    // Ignore non-private chats and bot messages
    if (message.chat.type !== 'private' || message.from?.is_bot) return;

    const telegramUserId = message.from?.id;
    if (!telegramUserId) return;

    // Serialize per-(character, user) so concurrent LLM streams don't fight
    // over the same draft message slot in the Telegram chat.
    const lockKey = `${characterId}:${telegramUserId}`;
    const prev = this.messageLocks.get(lockKey) ?? Promise.resolve();
    // `.catch()` before chaining: a rejected predecessor would otherwise skip
    // this callback entirely and propagate, so one failed message silently
    // swallowed every message already queued behind it for that user. The
    // caller still sees its own rejection below.
    const next = prev
      .catch(() => undefined)
      .then(() => this.handleMessageBody(characterId, message, telegramUserId));
    this.messageLocks.set(lockKey, next);
    try {
      await next;
    } finally {
      if (this.messageLocks.get(lockKey) === next) {
        this.messageLocks.delete(lockKey);
      }
    }
  }

  /**
   * Send character text, falling back to plain text if Telegram rejects the
   * markup.
   *
   * Replies are raw LLM output sent with parse_mode: 'HTML' and no escaping,
   * so anything containing `<3`, `<-` or a stray tag came back as a 400. That
   * threw, the user got nothing, and — before the lock fix above — it also
   * dropped every message queued behind it.
   */
  private async sendCharacterText(
    botToken: string,
    options: SendMessageOptions,
  ): Promise<TgMessage | null> {
    try {
      return await sendMessage(botToken, options);
    } catch (error) {
      const isParseFailure =
        error instanceof TelegramBotApiError &&
        error.errorCode === 400 &&
        /can't parse entities|unsupported start tag|unclosed start tag/i.test(error.description ?? '');

      if (!isParseFailure) throw error;

      logger.warn(
        { chatId: options.chat_id, description: (error as TelegramBotApiError).description },
        'Telegram rejected the markup; resending as plain text',
      );

      const { parse_mode: _dropped, ...plain } = options;
      return sendMessage(botToken, plain);
    }
  }

  /**
   * Shown when the model returns nothing usable. Deliberately plain and out of
   * character — inventing a line here would be indistinguishable from the
   * character actually saying it, and it is not billed.
   */
  private composeStreamFailureText(userText: string): string {
    // Script detection only — no character default. This is a system message,
    // not the character speaking, so falling back to the character's configured
    // language would be wrong.
    const t = userText || '';
    const lang = /[а-яё]/i.test(t)
      ? 'ru'
      : /[áéíóúñ¿¡]/i.test(t)
        ? 'es'
        : /[äöüß]/i.test(t)
          ? 'de'
          : /[àâçèêëîïôûùœæ]/i.test(t)
            ? 'fr'
            : 'en';
    const byLang: Record<string, string> = {
      ru: 'Что-то пошло не так, попробуй ещё раз.',
      es: 'Algo ha fallado, inténtalo de nuevo.',
      de: 'Da ist etwas schiefgelaufen, bitte versuche es erneut.',
      fr: "Quelque chose s'est mal passé, réessaie.",
      en: 'Something went wrong, please try again.',
    };
    return byLang[lang] ?? byLang.en!;
  }

  private async handleMessageBody(
    characterId: string,
    message: TgMessage,
    telegramUserId: number,
  ): Promise<void> {
    const startTime = Date.now();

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
        reply_markup: await this.buildMiniAppButton('Upgrade to Plus', `/plus`),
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

    // Cached for both LLM context and downstream branches (photo intent, history)
    const userText = message.text || message.caption || '';

    // Streaming eligibility — decide upfront whether to stream the reply via
    // editMessageText. We bail out of streaming whenever a different output
    // modality (voice or photo) is likely, because those flows need the
    // complete text before delivery.
    const messageTypeForVoice = this.detectMessageType(message);
    const userSentVoiceForStream = messageTypeForVoice === 'VOICE' || !!message.voice;
    const userAskedForVoiceForStream = !userSentVoiceForStream && VOICE_REQUEST.test(userText);
    const userMayWantPhoto =
      EXPLICIT_PHOTO_REQUEST.test(userText) ||
      PHOTO_KEYWORD.test(userText) ||
      YES_PATTERNS.test(userText.trim());
    const voiceLikely =
      character.hasVoice &&
      !!character.voiceStyle &&
      ttsService.isAvailable() &&
      (userSentVoiceForStream || userAskedForVoiceForStream);
    const canStream = env.STREAM_RESPONSES && !voiceLikely && !userMayWantPhoto;

    // Process with LLM (streaming or one-shot).
    let result: ProcessedResult;
    let streamingDelivered = false;
    try {
      if (canStream) {
        const streamed = await this.streamWithLLM(
          character,
          userText,
          user.id,
          botToken,
          message.chat.id,
        );
        result = streamed;
        streamingDelivered = streamed.delivered === true;
      } else {
        result = await this.processWithLLM(character, message, user.id);
      }
    } catch (error) {
      logger.error({ error, characterId, userId: user.id }, 'LLM processing failed');
      await sendMessage(botToken, {
        chat_id: message.chat.id,
        text: 'Sorry, I\'m having trouble thinking right now. Please try again in a moment.',
      });
      return;
    }

    // Safety net: when the previous bot turn asked for photo confirmation and
    // the user just confirmed, but the LLM didn't emit a <photo> tag this turn
    // (Euryale sometimes hallucinates "here you go!" instead of actually
    // emitting the tag), force-inject the tag using the user's original photo
    // request as the scene prompt — so the photo actually gets generated.
    if (
      !result.isFallback &&
      character.hasPhoto &&
      !PHOTO_TAG_REGEX.test(result.responseText) &&
      YES_PATTERNS.test(userText.trim()) &&
      imageGenService.isAvailable()
    ) {
      const recent = await this.getConversationHistory(user.id, characterId);
      const prevAssistant = [...recent].reverse().find((m) => m.role === 'assistant');
      const askedAboutPhoto = !!prevAssistant && PHOTO_CONFIRM_ASK.test(prevAssistant.content);
      if (askedAboutPhoto) {
        // The actual scene prompt is built inside maybeSendGeneratedPhoto via
        // buildPhotoScene, which already looks back through history when the
        // user just typed a confirmation. Here we only need to make the tag
        // exist so the downstream branch fires — the tag body is a marker.
        logger.info(
          { characterId },
          'LLM skipped <photo> tag after confirmation — force-injecting marker',
        );
        result.responseText = `<photo>auto</photo>${result.responseText ? '\n' + result.responseText : ''}`;
      }
    }

    // Check whether the LLM asked the platform to generate a photo.
    // If it did AND the user actually asked for one (or clearly confirmed),
    // generate the image, charge the extra energy, and send a photo back.
    // Otherwise the tag is stripped and we send the cleaned text only.
    // Skip when the reply was already delivered via streaming — the streaming
    // path runs only when photo intent is absent, and any stray <photo> tag
    // was already stripped from the streamed text.
    const photoOutcome = streamingDelivered
      ? { handled: false, cleanedText: result.responseText }
      : await this.maybeSendGeneratedPhoto(
          result.responseText,
          userText,
          character,
          user,
          botToken,
          message.chat.id,
        );

    result.responseText = photoOutcome.cleanedText;

    // Decide voice routing BEFORE sending text — when we're going to send a
    // voice reply we don't also want to send the same content as a text bubble.
    const userSentVoice = messageType === 'VOICE' || !!message.voice;
    const userAskedForVoice = !userSentVoice && VOICE_REQUEST.test(userText);
    const voiceIntent =
      character.hasVoice &&
      character.voiceStyle &&
      ttsService.isAvailable() &&
      (userSentVoice || userAskedForVoice);

    // Voice costs ~30× chat. If the user wants voice but can't afford it, we
    // don't silently downgrade to text — we still deliver the text reply (so
    // they get the answer) but append a one-line note telling them voice
    // needs more energy. Without this, users assume the bot just can't talk.
    const voiceCost = env.ENERGY_COST_VOICE;
    const balanceForVoice = voiceIntent ? await energyService.getEnergyBalance(user.id, characterId) : null;
    const canAffordVoice = !!balanceForVoice && balanceForVoice.totalAvailable >= voiceCost;
    const voiceSkippedForEnergy = !!voiceIntent && !canAffordVoice;
    const shouldSendVoice = voiceIntent && canAffordVoice;

    logger.debug(
      {
        characterId,
        userSentVoice,
        userAskedForVoice,
        hasVoice: character.hasVoice,
        voiceStyle: character.voiceStyle,
        ttsAvailable: ttsService.isAvailable(),
        voiceIntent,
        canAffordVoice,
        voiceSkippedForEnergy,
        shouldSendVoice,
      },
      'Voice routing decision',
    );

    // Try voice first. If it fails (TTS error, bad audio, etc.) we still want
    // to deliver *something*, so fall through to the text-send path below.
    // Skip entirely when the reply was already streamed as text.
    let voiceDelivered = false;
    if (shouldSendVoice && !photoOutcome.handled && !streamingDelivered) {
      voiceDelivered = await this.sendVoiceResponse(
        botToken,
        message.chat.id,
        result.responseText,
        character,
        user.id,
        characterId,
      );
    }

    if (!photoOutcome.handled && !voiceDelivered && !streamingDelivered) {
      // Build the text payload. When the user asked for voice but couldn't
      // afford it, attach a small note + Buy Energy button so they understand
      // why they got text and how to unlock voice next time.
      if (voiceSkippedForEnergy) {
        const have = balanceForVoice?.totalAvailable ?? 0;
        const note = this.composeNeedMoreVoiceEnergyText(character, have, voiceCost, userText);
        await sendMessage(botToken, {
          chat_id: message.chat.id,
          text: `${photoOutcome.cleanedText}\n\n${note}`,
          parse_mode: 'HTML',
          reply_markup: await this.buildMiniAppButton('⚡ Buy Energy', `/catalog/${characterId}?buy=energy`),
        });
      } else {
        await this.sendCharacterText(botToken, {
          chat_id: message.chat.id,
          text: photoOutcome.cleanedText,
          parse_mode: 'HTML',
        });
      }
    }

    // On LLM fallback the user only received a generic error string. Don't
    // charge energy for it and don't poison the conversation history with the
    // fallback text — otherwise the next real LLM response will see the error
    // in context and tend to echo it back.
    if (result.isFallback) {
      logger.warn(
        { userId: user.id, characterId },
        'LLM fallback fired — skipping energy deduction and history write',
      );
    } else {
      // Store conversation messages in Redis for context window
      this.storeConversationMessage(user.id, characterId, 'user', userText).catch(() => {});
      this.storeConversationMessage(user.id, characterId, 'assistant', result.responseText).catch(() => {});

      // Deduct energy AFTER successful response. Chat = 1⚡ baseline; voice
      // costs an additional (ENERGY_COST_VOICE - 1)⚡ because TTS is ~30× the
      // cost of a chat token. Image cost is deducted separately at the
      // generation site.
      const chatCost = env.ENERGY_COST_CHAT;
      const voiceExtra = voiceDelivered ? Math.max(0, env.ENERGY_COST_VOICE - chatCost) : 0;
      const totalCost = chatCost + voiceExtra;

      const energyResult = await energyService.useEnergy(user.id, characterId, totalCost);
      if (!energyResult.success) {
        logger.warn(
          { userId: user.id, characterId, totalCost, voiceDelivered },
          'Failed to deduct energy (message already sent)',
        );
      } else {
        // Per-message creator attribution. Free daily energy generates no
        // revenue; paid energy (subscription grant / one-off pack) does.
        // The LLM cost is on the bot's response — estimate it now so we can
        // pass an accurate api cost to the attribution call.
        const llmCostUsd =
          result.inputTokens && result.outputTokens && result.model
            ? llmService.estimateCost(result.model, result.inputTokens, result.outputTokens).totalCost
            : 0;
        // Approximate TTS cost from the response length. Exact spend was
        // already incurred by the TTS provider; this is for the rev-share calc.
        const ttsCostUsd = voiceDelivered
          ? Math.min(result.responseText.length, 2000) * env.COST_PER_TTS_CHARACTER
          : 0;

        revenueService
          .attributePaidMessage({
            characterId,
            userId: user.id,
            source: energyResult.source,
            // Only the paid portion earns — a spend can straddle the free
            // daily allowance and the paid pool.
            energyConsumed: energyResult.paidAmount,
            apiCostUsd: llmCostUsd + ttsCostUsd,
          })
          .catch((err) => logger.error({ err }, 'Failed to attribute message revenue'));
      }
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
        const keyboard = await this.buildMenuKeyboard(characterId, name);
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
                `⚡ Energy: ${energy.totalAvailable}\n\n` +
                (energy.totalAvailable < 5 ? `Running low? Buy more energy!` : `You're good to go! 🚀`),
              reply_markup: energy.totalAvailable < 5
                ? await this.buildMiniAppButton('Buy Energy', `/catalog/${characterId}?buy=energy`)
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
    buttons.push([await miniAppButton('🌐 Open in App', `/catalog/${characterId}`)]);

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
      } else if (data === 'age:yes' || data === 'age:no') {
        await this.handleAgeDeclarationCallback(characterId, botToken, query, data === 'age:yes');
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

    const keyboard = await this.buildMenuKeyboard(characterId, name);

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
          `⚡ Energy: ${energy.totalAvailable}`,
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
            [await miniAppButton('⚡ Buy Energy', `/catalog/${characterId}?buy=energy`)],
          ],
        },
      }).catch(() => {});
    }
  }

  /**
   * "View Profile" button — acknowledge and direct to Mini App.
   */
  /**
   * The user's answer to the age question, given in the bot.
   *
   * Writes through the same service the Mini App route uses, so there is one
   * place that records a declaration. A "no" is recorded too — it is an
   * answer, and it stops the bot asking again on the next message.
   */
  private async handleAgeDeclarationCallback(
    characterId: string,
    botToken: string,
    query: TgCallbackQuery,
    isAdult: boolean,
  ): Promise<void> {
    // getOrCreate here, not the read-only lookup the gate uses: this is the
    // point where a first-contact user acquires a row to record against.
    // getOrCreateUser reads its identity fields off message.from, so the
    // callback's own `from` is passed in that shape.
    const user = await this.getOrCreateUser(query.from.id, { from: query.from } as TgMessage);
    if (!user) {
      await answerCallbackQuery(botToken, query.id, {
        text: 'Something went wrong. Please try again.',
      });
      return;
    }

    await userService.recordAgeDeclaration(user.id, isAdult);

    await answerCallbackQuery(botToken, query.id, {
      text: isAdult ? 'Thanks — send that again.' : 'No problem.',
    });

    if (query.message?.chat.id) {
      await sendMessage(botToken, {
        chat_id: query.message.chat.id,
        text: isAdult
          ? 'Thanks. Send your message again and we can carry on.'
          : "No problem — this character is 18+, so we'll stop here. Tap the button above if that changes.",
      }).catch(() => {});
    }

    logger.info({ characterId, userId: user.id, isAdult }, 'Age declaration recorded from the bot');
  }

  private async handleViewProfileCallback(
    characterId: string,
    botToken: string,
    query: TgCallbackQuery,
  ): Promise<void> {
    await answerCallbackQuery(botToken, query.id, {
      text: 'Opening character profile...',
    });

    if (query.message?.chat.id) {
      await sendMessage(botToken, {
        chat_id: query.message.chat.id,
        text: '🌐 Tap below to view the full profile:',
        reply_markup: {
          inline_keyboard: [
            [await miniAppButton('🌐 Open Profile', `/catalog/${characterId}`)],
          ],
        },
      }).catch(() => {});
    }
  }

  /**
   * Build the main menu inline keyboard for a character bot.
   */
  private async buildMenuKeyboard(
    characterId: string,
    _characterName: string,
  ): Promise<Record<string, unknown>> {
    return {
      inline_keyboard: [
        [
          await miniAppButton('🌐 View Profile', `/catalog/${characterId}`),
          await miniAppButton('⚡ Buy Energy', `/catalog/${characterId}?buy=energy`),
        ],
        [
          { text: '⭐ Rate Character', callback_data: 'rate_start' },
          { text: '🔄 Check Energy', callback_data: 'refresh_energy' },
        ],
      ],
    };
  }

  // ==========================================================================
  // PHOTO GENERATION
  // ==========================================================================

  /**
   * If the LLM emitted a <photo>...</photo> tag, decide whether to actually
   * generate and send a photo. Returns whether the photo branch fully handled
   * the response (so the caller skips sending the text), and the text with the
   * tag stripped out either way.
   */
  private async maybeSendGeneratedPhoto(
    rawText: string,
    userText: string,
    character: CharacterContext,
    user: { id: string; isPlus: boolean },
    botToken: string,
    chatId: number,
  ): Promise<{ handled: boolean; cleanedText: string }> {
    const match = rawText.match(PHOTO_TAG_REGEX);
    if (!match) {
      return { handled: false, cleanedText: rawText };
    }

    // PHOTO_PROTOCOL is appended whenever Replicate is configured, not when the
    // character actually has photos enabled — so a character created with
    // photos off could still emit a <photo> tag, and the user was charged 15
    // for a capability their creator never turned on. Strip the tag and carry
    // on with text.
    if (!character.hasPhoto) {
      logger.debug(
        { characterId: character.characterId },
        'Photo tag emitted for a character with photos disabled — ignoring',
      );
      return { handled: false, cleanedText: rawText.replace(PHOTO_TAG_REGEX, '').trim() };
    }

    const llmInlineScene = match[1]?.trim() ?? '';
    const cleanedText = rawText.replace(PHOTO_TAG_REGEX, '').trim();

    // Service not configured — strip the tag and fall back to text-only.
    if (!imageGenService.isAvailable()) {
      logger.warn({ characterId: character.characterId }, 'LLM emitted <photo> tag but Replicate is not configured');
      return { handled: false, cleanedText };
    }

    // Always rebuild the scene prompt from the character profile via the
    // focused prompt-engineer LLM call. The bot's main LLM produces sloppy,
    // stereotype-laden prompts (leather jacket / brick wall / cigarette) and
    // sometimes parrots the protocol example outright; buildPhotoScene is a
    // separate, structured call that pulls specifics from the character's
    // stored description and outputs SDXL-optimized keywords.
    //
    // If the user's message is just a confirmation ("yes"), look back in
    // history for the real photo request so buildPhotoScene has something
    // concrete to anchor on.
    let intent = userText;
    if (YES_PATTERNS.test(userText.trim())) {
      const recent = await this.getConversationHistory(user.id, character.characterId);
      const originalRequest = [...recent].reverse().find(
        (m) => m.role === 'user' && (PHOTO_KEYWORD.test(m.content) || EXPLICIT_PHOTO_REQUEST.test(m.content)),
      );
      if (originalRequest) intent = originalRequest.content;
    }

    let scenePrompt = await this.buildPhotoScene(character, intent);

    // Belt-and-braces: if the focused call fell back to its template, but the
    // bot's inline <photo> content looks usable (passes the parrot/gender
    // sanity check), prefer that over the bare template.
    if (
      !scenePrompt &&
      llmInlineScene &&
      !this.looksLikeTemplateOrMismatch(llmInlineScene, character)
    ) {
      scenePrompt = llmInlineScene;
    }

    if (!scenePrompt) {
      return { handled: false, cleanedText };
    }

    // Belt-and-braces: only honor the tag when the user's message looks like
    // a request OR a confirmation. This protects against the model emitting
    // the tag unprompted (which would charge the user energy unfairly).
    const looksLikeRequest = EXPLICIT_PHOTO_REQUEST.test(userText) || PHOTO_KEYWORD.test(userText);
    const looksLikeConfirmation = YES_PATTERNS.test(userText.trim());
    if (!looksLikeRequest && !looksLikeConfirmation) {
      logger.info(
        { characterId: character.characterId, userText: userText.slice(0, 80) },
        'LLM emitted <photo> tag but user did not request one — suppressing',
      );
      return { handled: false, cleanedText };
    }

    // Check + reserve the image-gen energy cost.
    const costEnergy = env.ENERGY_COST_IMAGE_GEN;
    const balance = await energyService.getEnergyBalance(user.id, character.characterId);
    if (!balance || balance.totalAvailable < costEnergy) {
      await sendMessage(botToken, {
        chat_id: chatId,
        text:
          `${cleanedText || ''}\n\n⚡ A photo costs ${costEnergy} energy and you don't have enough. ` +
          `Top up to unlock pics 💕`.trim(),
        parse_mode: 'HTML',
        reply_markup: await this.buildMiniAppButton('Buy Energy', `/catalog/${character.characterId}?buy=energy`),
      }).catch(() => {});
      return { handled: true, cleanedText };
    }

    // "Uploading photo" indicator while Replicate runs.
    sendChatAction(botToken, chatId, 'upload_photo').catch(() => {});

    let imageUrl: string;
    try {
      imageUrl = await this.generatePhotoWithRetry(character, scenePrompt);
    } catch (error) {
      const isImageErr = error instanceof ImageGenError;
      logger.error(
        {
          characterId: character.characterId,
          retryable: isImageErr ? error.retryable : false,
          errorMessage: (error as Error)?.message,
        },
        'Image generation failed',
      );
      // Fall back to text-only on failure — DO NOT charge. The fallback line
      // stays in-character (no system-y "couldn't generate" wording) and uses
      // HTML italics since parse_mode is HTML, not Markdown.
      await sendMessage(botToken, {
        chat_id: chatId,
        text: this.composePhotoFailText(cleanedText, character, 'generate', userText),
        parse_mode: 'HTML',
      }).catch(() => {});
      return { handled: true, cleanedText };
    }

    // Telegram's sendPhotoByUrl needs an absolute HTTPS URL — when our storage
    // backend is local disk it returns relative paths like "/uploads/...". Make
    // it absolute using the public tunnel/CDN base.
    const base = (env.CDN_URL || env.TELEGRAM_MINI_APP_URL || '').replace(/\/$/, '');
    const absoluteImageUrl = /^https?:\/\//i.test(imageUrl)
      ? imageUrl
      : (base ? `${base}${imageUrl.startsWith('/') ? '' : '/'}${imageUrl}` : imageUrl);

    // Send the photo. 18+ characters → mark as spoiler so users have to tap.
    try {
      await sendPhotoByUrl(botToken, chatId, absoluteImageUrl, {
        caption: cleanedText || undefined,
        parse_mode: cleanedText ? 'HTML' : undefined,
        has_spoiler: character.isAdult,
      });
    } catch (error) {
      logger.error(
        { errorMessage: (error as Error)?.message, characterId: character.characterId, absoluteImageUrl },
        'sendPhoto failed',
      );
      // Photo wasn't delivered — don't charge.
      await sendMessage(botToken, {
        chat_id: chatId,
        text: this.composePhotoFailText(cleanedText, character, 'deliver', userText),
        parse_mode: 'HTML',
      }).catch(() => {});
      return { handled: true, cleanedText };
    }

    // Photo delivered — charge the energy now (after success, like the text path).
    const energyResult = await energyService.useEnergy(user.id, character.characterId, costEnergy);
    if (!energyResult.success) {
      logger.warn(
        { userId: user.id, characterId: character.characterId, costEnergy },
        'Photo sent but energy deduction failed',
      );
    } else {
      // Attribute paid-energy spend to the bot's creator.
      revenueService
        .attributePaidMessage({
          characterId: character.characterId,
          userId: user.id,
          source: energyResult.source,
          // Paid portion only — see the text path.
          energyConsumed: energyResult.paidAmount,
          apiCostUsd: env.COST_PER_IMAGE_GENERATION,
        })
        .catch((err) => logger.error({ err }, 'Failed to attribute photo revenue'));
    }

    // Track as a PHOTO message for analytics.
    prisma.message.create({
      data: {
        userId: user.id,
        characterId: character.characterId,
        type: 'PHOTO',
        isFromUser: false,
        aiCost: env.COST_PER_IMAGE_GENERATION,
      },
    }).catch((err) => logger.error({ err }, 'Failed to track generated-photo message'));

    analyticsService.trackFeatureUsage('photo').catch(() => {});

    return { handled: true, cleanedText };
  }

  /**
   * Call Replicate, retrying once on retryable errors (timeout, 5xx, transient
   * network issues). Hides most cold-start blips from the user — the second
   * attempt usually lands on a warm worker.
   */
  private async generatePhotoWithRetry(
    character: CharacterContext,
    scenePrompt: string,
  ): Promise<string> {
    try {
      const r = await imageGenService.generate({
        characterId: character.characterId,
        scenePrompt,
        referenceImageUrl: character.avatarUrl,
        isAdult: character.isAdult,
        artStyle: character.artStyle,
      });
      return r.imageUrl;
    } catch (err) {
      const retryable = err instanceof ImageGenError ? err.retryable : false;
      if (!retryable) throw err;
      logger.warn(
        { characterId: character.characterId, errorMessage: (err as Error).message },
        'Photo gen failed, retrying once',
      );
      const r = await imageGenService.generate({
        characterId: character.characterId,
        scenePrompt,
        referenceImageUrl: character.avatarUrl,
        isAdult: character.isAdult,
        artStyle: character.artStyle,
      });
      return r.imageUrl;
    }
  }

  /**
   * Build a user-facing "photo didn't work" line. Stays in-character (no
   * system-y "couldn't generate" wording), uses HTML italics since the
   * message goes out with parse_mode=HTML, and matches the character's
   * primary language so a Russian-speaking character doesn't suddenly
   * apologize in English.
   */
  /**
   * Detect the chat language from the user's last message text. Cheap script-
   * based heuristic — covers the only practical case we need (Cyrillic vs
   * Latin script). Falls back to the character's configured language and then
   * English. We use this for system-emitted messages so a Russian-speaking
   * user doesn't suddenly get English error notes injected mid-conversation.
   */
  private detectChatLang(userText: string, character: CharacterContext): string {
    const t = userText || '';
    if (/[а-яё]/i.test(t)) return 'ru';
    // No u-umlaut here: it appears in German and French far more often than in
    // Spanish (where it is confined to words like "pinguino"), and this branch
    // is tested first — so every German and French message was detected as
    // Spanish. The remaining characters are unambiguous Spanish signals.
    if (/[áéíóúñ¿¡]/i.test(t)) return 'es';
    if (/[äöüß]/i.test(t)) return 'de';
    if (/[àâçéèêëîïôûùüÿœæ]/i.test(t)) return 'fr';
    return (character.languages?.[0] || 'en').toLowerCase();
  }

  private composePhotoFailText(
    leadingText: string,
    character: CharacterContext,
    _kind: 'generate' | 'deliver',
    userText = '',
  ): string {
    const lang = this.detectChatLang(userText, character);
    const phrases: Record<string, string> = {
      ru: 'секунду, не получилось — попробуем ещё раз 💕',
      en: "one sec — that didn't work, try again 💕",
      es: 'un momento, no salió — inténtalo de nuevo 💕',
      de: 'einen Moment, hat nicht geklappt — versuch es nochmal 💕',
      fr: 'une seconde, ça n\'a pas marché — réessaie 💕',
    };
    const phrase = phrases[lang] ?? phrases.en!;
    const italic = `<i>${phrase}</i>`;
    const lead = leadingText?.trim();
    return lead ? `${lead}\n\n${italic}` : italic;
  }

  /**
   * Detect when the LLM has copied the PHOTO_PROTOCOL example verbatim (or
   * produced a description whose gender clearly disagrees with the character).
   * The most common failure mode on Euryale: it parrots the example "young
   * woman with long auburn hair…" no matter what character it's playing,
   * including male characters. Returns true if the prompt should be discarded
   * and rebuilt from the character profile.
   */
  private looksLikeTemplateOrMismatch(
    scenePrompt: string,
    character: CharacterContext,
  ): boolean {
    const lowered = scenePrompt.toLowerCase();

    // Strong signals of the verbatim example from PHOTO_PROTOCOL.
    const templatePhrases = [
      'young woman with long auburn hair',
      'soft hazel eyes',
      'black silk dress, leaning against a window at sunset',
    ];
    if (templatePhrases.some((p) => lowered.includes(p))) return true;

    // Gender-mismatch heuristic. We infer the character's gender bucket from
    // their description + name (cheap regex, not perfect, but good enough to
    // catch the obvious case). If we're confident they're male and the prompt
    // describes a woman (or vice versa), rebuild.
    const profile = `${character.name} ${character.description ?? ''} ${character.tagline}`.toLowerCase();
    const charLooksMale =
      /\b(man|male|guy|boyfriend|husband|father|brother|king|prince|lord|sir|mafia\s*(?:boyfriend|boss|man)|gentleman|he\/him|his\b|он\b|мужчин|парень|муж)\b/.test(
        profile,
      );
    const charLooksFemale =
      /\b(woman|female|girl|girlfriend|wife|mother|sister|queen|princess|lady|miss|mrs|she\/her|her\b|она\b|женщин|девушк|девочк|жена)\b/.test(
        profile,
      );

    const promptDescribesWoman = /\b(woman|female|girl|she|her|wearing\s+a\s+(?:dress|skirt|gown)|long\s+(?:hair|locks))\b/.test(
      lowered,
    );
    const promptDescribesMan = /\b(man\b|male\b|guy\b|he\b|his\b|beard|mustache|stubble|suit\s+and\s+tie|broad\s+shoulders)\b/.test(
      lowered,
    );

    if (charLooksMale && !charLooksFemale && promptDescribesWoman && !promptDescribesMan) return true;
    if (charLooksFemale && !charLooksMale && promptDescribesMan && !promptDescribesWoman) return true;

    return false;
  }

  /**
   * Build the "voice costs more than you have" note appended to the text
   * reply when the user asked for a voice message but is short on energy.
   * Localised to the character's primary language so we don't suddenly
   * switch to English on a Russian-speaking character.
   */
  private composeNeedMoreVoiceEnergyText(
    character: CharacterContext,
    have: number,
    cost: number,
    userText = '',
  ): string {
    const lang = this.detectChatLang(userText, character);
    const phrases: Record<string, (h: number, c: number) => string> = {
      ru: (h, c) => `🎙️ Голосовое сообщение стоит ${c}⚡, а у тебя только ${h}⚡. Пополни баланс, чтобы услышать мой голос.`,
      en: (h, c) => `🎙️ A voice reply costs ${c}⚡ — you only have ${h}⚡. Top up to hear my voice.`,
      es: (h, c) => `🎙️ Un mensaje de voz cuesta ${c}⚡ y solo tienes ${h}⚡. Recarga para escuchar mi voz.`,
      de: (h, c) => `🎙️ Eine Sprachnachricht kostet ${c}⚡, du hast nur ${h}⚡. Lade auf, um meine Stimme zu hören.`,
      fr: (h, c) => `🎙️ Un message vocal coûte ${c}⚡, il ne te reste que ${h}⚡. Recharge pour entendre ma voix.`,
    };
    const fn = phrases[lang] ?? phrases.en!;
    return `<i>${fn(have, cost)}</i>`;
  }

  /**
   * Synthesize an SDXL-optimized English scene prompt from (character profile,
   * user intent). This is now the PRIMARY path for every generated photo —
   * the bot's main LLM only decides *whether* to send a photo; the actual
   * prompt is built here so it (a) consistently uses the character's stored
   * description / tagline / personality tags instead of the model inventing
   * a generic stereotype, and (b) follows SDXL/Flux best-practice structure
   * (subject → outfit → action → setting → lighting → photography terms).
   */
  private async buildPhotoScene(
    character: CharacterContext,
    userIntent: string,
  ): Promise<string> {
    // Refuse before spending an LLM call on it. The synthesised scene prompt
    // is checked again in imagegen.service — the model rewrites its input, so
    // checking only one of the two leaves the other as the way through.
    const intentVerdict = checkImagePrompt(userIntent);
    if (!intentVerdict.allowed) {
      logRefusal({ characterId: character.characterId, stage: 'user-intent' }, intentVerdict);
      throw new ImageGenError('Prompt refused by content policy', false);
    }

    const description = character.description?.slice(0, 800) ?? '';
    const tags = character.personalityTags?.slice(0, 8).join(', ') ?? '';
    const tagline = character.tagline ?? '';
    const genres = character.genres?.slice(0, 4).join(', ') ?? '';
    const fallback = [
      character.name,
      description,
      tags,
      `cinematic lighting, sharp focus, detailed, masterpiece`,
    ].filter(Boolean).join(', ');

    // Stronger system prompt: gives the LLM an explicit slot structure to
    // fill, hard rules about avoiding stereotypes, and an output format the
    // image model actually responds well to. We deliberately do NOT show a
    // concrete keyword example here — roleplay LLMs parrot examples (that's
    // exactly what caused the auburn-haired-woman bug earlier).
    const systemPrompt =
      `You are a prompt engineer for SDXL / Flux image-generation models. ` +
      `Convert a (character profile, user request) pair into ONE LINE of comma-separated visual keywords describing a SOLO PORTRAIT of this character. ` +
      `The user of the bot is the character's romantic partner — the photo is for them, of the character alone, as if the character took a selfie/photo to send. ` +
      `\n\n` +
      `Output rules:\n` +
      `- ONE line, 50-90 words, comma-separated visual keywords. No prose. No quotes. No preamble. No headings.\n` +
      `- English only. Translate any non-English intent into English keywords.\n` +
      `- Structure: [solo, subject + identifying features from the profile], [outfit], [pose/action], [setting/background], [mood + lighting], [camera/lens + photography terms].\n` +
      `- Always identify gender, age range, body type, hair (colour/length/style), skin tone, and a defining facial feature in the FIRST clause. Begin with "solo," to make it explicit.\n` +
      `- Pull as many specifics as possible directly from the character description (eye colour, scars, tattoos, distinctive clothing, profession, setting). Do NOT invent details that contradict the description.\n` +
      `- If the user specified an outfit / pose / scene, use exactly that. If not, pick one that matches the character's vibe and tagline.\n` +
      `- End with 3-5 photography/quality terms: e.g. cinematic lighting, shallow depth of field, 85mm lens, golden hour, dramatic shadows, sharp focus, masterpiece.\n` +
      `- AVOID lazy stereotypes (no "leather jacket, brick wall, cigarette" unless the description specifically calls for it).\n` +
      `- NEVER describe a different person than the character profile (gender, age range, hair colour must match).\n` +
      `- ABSOLUTELY NO OTHER PEOPLE IN THE FRAME. Solo only. The character is alone in the photo — no woman, no man, no partner, no friends, no crowd, no holding hands, no embrace, no kiss with someone else. The user is the implied recipient, NOT depicted. Even if the character's description mentions a girlfriend / boyfriend / partner / possessive personality, the photo MUST still be a solo shot.`;

    const userMessage =
      `CHARACTER PROFILE:\n` +
      `Name: ${character.name}\n` +
      (tagline ? `Tagline: ${tagline}\n` : '') +
      (description ? `Description: ${description}\n` : '') +
      (tags ? `Personality: ${tags}\n` : '') +
      (genres ? `Genres: ${genres}\n` : '') +
      `Adult character: ${character.isAdult ? 'yes' : 'no'}\n` +
      `\n` +
      `USER REQUESTED: ${userIntent}\n` +
      `\n` +
      `Output the single-line visual scene description:`;

    try {
      const res = await llmService.chat({
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userMessage },
        ],
        // Lower temperature = more deterministic, less drift into clichés.
        temperature: 0.3,
        // Was 180; bumped so the model can produce a richer prompt without
        // getting truncated mid-clause.
        maxTokens: 320,
      });
      let text = res.text.trim()
        .replace(/^["']|["']$/g, '')
        .replace(/\s+/g, ' ')
        // Roleplay-tuned models sometimes wrap output in fake formatting —
        // strip leading "Prompt:" / "Scene:" labels and any **bold** noise.
        .replace(/^(?:scene|prompt|description|visual scene description)\s*:\s*/i, '')
        .replace(/\*\*/g, '');
      if (!text || res.isFallback) return fallback;
      // Hard cap so a runaway response can't blow past SDXL's prompt limits.
      if (text.length > 900) text = text.slice(0, 900);
      return text;
    } catch (err) {
      logger.warn(
        { err: (err as Error).message, characterId: character.characterId },
        'buildPhotoScene LLM call failed — using template fallback',
      );
      return fallback;
    }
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
        isFallback: true,
      };
    }

    // Build conversation history from recent messages
    const history = await this.getConversationHistory(userId, character.characterId);

    // Augment the system prompt with capability protocols:
    // - PHOTO_PROTOCOL: lets the model emit a <photo> tag the platform fulfills
    // - VOICE_PROTOCOL: stops the model from denying that it can "speak" when
    //   the platform will, in fact, synthesize and deliver audio.
    const protocols: string[] = [];
    // Gated on the character's own setting, not just on Replicate being
    // configured. Attaching the protocol regardless told every character it
    // could send photos, including ones whose creator turned photos off.
    if (character.hasPhoto && imageGenService.isAvailable()) protocols.push(PHOTO_PROTOCOL);
    if (character.hasVoice && character.voiceStyle && ttsService.isAvailable()) {
      protocols.push(VOICE_PROTOCOL);
    }
    const augmentedPrompt = protocols.length > 0
      ? `${character.systemPrompt}\n\n${protocols.join('\n\n')}`
      : character.systemPrompt;

    // Build the messages array with system prompt + history + current message
    const messages = llmService.buildMessages(
      augmentedPrompt,
      history,
      userText,
    );

    // Call LLM. Floor the temperature: temperature ≈ 0 makes Euryale
    // deterministic and it will repeat the same reply forever (most-likely
    // next token always wins). Past-bug-era characters can have creativity
    // collapsed to ~1e-7 from compounded slider/scale mistakes — guard.
    const safeTemperature = Math.max(0.3, character.creativity || 0.7);
    const llmResponse = await llmService.chat({
      messages,
      temperature: safeTemperature,
    });

    return {
      responseText: llmResponse.text,
      inputTokens: llmResponse.inputTokens,
      outputTokens: llmResponse.outputTokens,
      responseTimeMs: llmResponse.latencyMs,
      model: llmResponse.model,
      isFallback: llmResponse.isFallback === true,
    };
  }

  /**
   * Stream the LLM reply directly into a Telegram message via editMessageText,
   * giving users a real-time "typing" UX similar to ChatGPT. Only called
   * when neither voice nor photo intent is detected — those modalities need
   * the complete text before they can render.
   *
   * Delivery happens inside this method (placeholder → progressive edits →
   * final formatted edit). Returns a ProcessedResult with `delivered: true`
   * so the caller skips the regular sendMessage step.
   */
  private async streamWithLLM(
    character: CharacterContext,
    userText: string,
    userId: string,
    botToken: string,
    chatId: number,
  ): Promise<ProcessedResult> {
    const startTime = Date.now();

    if (!llmService.hasProvider()) {
      // Mirror processWithLLM's no-provider behaviour but deliver via sendMessage.
      const text = `I'm <b>${this.escapeHtml(character.name)}</b>. LLM provider is not configured yet — please set OPENROUTER_API_KEY.`;
      await sendMessage(botToken, { chat_id: chatId, text, parse_mode: 'HTML' });
      return {
        responseText: text,
        inputTokens: 0,
        outputTokens: 0,
        responseTimeMs: Date.now() - startTime,
        model: 'none',
        isFallback: true,
        delivered: true,
      };
    }

    // Same prompt assembly as processWithLLM.
    const history = await this.getConversationHistory(userId, character.characterId);
    const protocols: string[] = [];
    if (imageGenService.isAvailable()) protocols.push(PHOTO_PROTOCOL);
    if (character.hasVoice && character.voiceStyle && ttsService.isAvailable()) {
      protocols.push(VOICE_PROTOCOL);
    }
    const augmentedPrompt = protocols.length > 0
      ? `${character.systemPrompt}\n\n${protocols.join('\n\n')}`
      : character.systemPrompt;
    const messages = llmService.buildMessages(augmentedPrompt, history, userText);
    const safeTemperature = Math.max(0.3, character.creativity || 0.7);

    // Draft ID — must be a non-zero random INT64 that is stable for the
    // lifetime of this stream. Telegram rejects predictable / sequential
    // IDs with RANDOM_ID_INVALID, so Date.now() does NOT work — it has to
    // be a proper cryptographically random integer. Note: crypto.randomInt
    // can only span up to 2^48 between min and max, so we cap there. 48
    // bits of entropy is plenty for collision-free draft IDs.
    const draftId = crypto.randomInt(1, 2 ** 48);

    // Strip mid-stream artefacts that aren't valid as plain text. We don't
    // apply parse_mode during streaming — partial HTML/Markdown (e.g. an
    // unclosed <b>) errors out the draft call.
    const stripForLiveDraft = (raw: string): string => {
      return raw
        .replace(/<photo>[\s\S]*?(<\/photo>|$)/gi, '') // suppress in-flight photo tags
        .replace(/<\/?[a-z][^>]*>?/gi, '') // strip any other HTML tags
        .trim();
    };

    // Helper that posts the current accumulated text as a draft frame. Soft-
    // fail: a draft post that errors (rate limit, transient 5xx) is non-fatal
    // — we just skip this frame and try again on the next chunk.
    const postDraft = async (text: string, parseMode?: 'HTML'): Promise<boolean> => {
      try {
        await sendMessageDraft(botToken, {
          chat_id: chatId,
          draft_id: draftId,
          text,
          ...(parseMode ? { parse_mode: parseMode } : {}),
        });
        return true;
      } catch (err) {
        const msg = err instanceof Error ? err.message : '';
        if (msg.includes('not modified')) return true; // identical to last frame
        return false;
      }
    };

    // Open the draft with a placeholder so the user sees the typing cursor
    // immediately even if the first token takes a second or two.
    let draftOpened = false;
    try {
      await sendMessageDraft(botToken, {
        chat_id: chatId,
        draft_id: draftId,
        text: '…',
      });
      draftOpened = true;
    } catch (err) {
      // Old bot token / older API / Bad Request → fall back to non-streaming.
      const msg = err instanceof Error ? err.message : String(err);
      logger.warn(
        { err: msg.slice(0, 200), chatId },
        'sendMessageDraft unsupported — falling back to non-streaming chat()',
      );
    }

    if (!draftOpened) {
      const fallback = await llmService.chat({ messages, temperature: safeTemperature });
      await sendMessage(botToken, {
        chat_id: chatId,
        text: fallback.text,
        parse_mode: 'HTML',
      }).catch(() => {});
      return {
        responseText: fallback.text,
        inputTokens: fallback.inputTokens,
        outputTokens: fallback.outputTokens,
        responseTimeMs: Date.now() - startTime,
        model: fallback.model,
        isFallback: fallback.isFallback === true,
        delivered: true,
      };
    }

    let accumulated = '';
    let lastFrameAt = 0;
    let lastFrameText = '…';
    let inputTokens = 0;
    let outputTokens = 0;
    let model = 'unknown';
    let streamFailed = false;
    let streamErrorMsg = '';

    // Throttle frame posts — Telegram animates the diff client-side, so we
    // don't need 1s edit intervals, but we also shouldn't fire one HTTP call
    // per token. 200ms = 5 frames/sec, which keeps animations smooth without
    // hammering the Bot API.
    const FRAME_INTERVAL_MS = 200;

    try {
      for await (const chunk of llmService.chatStream({
        messages,
        temperature: safeTemperature,
      })) {
        if (chunk.text) accumulated += chunk.text;
        if (typeof chunk.inputTokens === 'number') inputTokens = chunk.inputTokens;
        if (typeof chunk.outputTokens === 'number') outputTokens = chunk.outputTokens;
        if (chunk.model) model = chunk.model;

        const now = Date.now();
        if (now - lastFrameAt >= FRAME_INTERVAL_MS && accumulated) {
          const liveText = stripForLiveDraft(accumulated);
          if (liveText && liveText !== lastFrameText) {
            const ok = await postDraft(liveText);
            if (ok) {
              lastFrameText = liveText;
              lastFrameAt = now;
            }
          }
        }

        if (chunk.done) break;
      }
    } catch (err) {
      streamErrorMsg = err instanceof Error ? err.message : String(err);
      logger.warn({ err: streamErrorMsg, chatId }, 'LLM stream interrupted');
      streamFailed = true;
    }

    // Stream failed before any text arrived (typical: 429 on Euryale).
    // chatStream() has no model-fallback chain — chat() does. Retry via the
    // non-streaming path which walks Euryale 3.3 → 3.1 → Hermes. The draft
    // we already opened renders the eventual reply when we land the final
    // frame, so the user sees one smooth message.
    if (streamFailed && !accumulated) {
      logger.info(
        { chatId, error: streamErrorMsg.slice(0, 200) },
        'Stream failed early — falling back to non-streaming chat()',
      );
      try {
        const fallbackResp = await llmService.chat({
          messages,
          temperature: safeTemperature,
        });
        const text = fallbackResp.text;
        // Persist the final reply with a real sendMessage (drafts expire).
        try {
          await sendMessage(botToken, { chat_id: chatId, text, parse_mode: 'HTML' });
        } catch {
          await sendMessage(botToken, { chat_id: chatId, text }).catch(() => {});
        }
        return {
          responseText: text,
          inputTokens: fallbackResp.inputTokens,
          outputTokens: fallbackResp.outputTokens,
          responseTimeMs: Date.now() - startTime,
          model: fallbackResp.model,
          isFallback: fallbackResp.isFallback === true,
          delivered: true,
        };
      } catch (err) {
        logger.error({ err, chatId }, 'Non-streaming fallback also failed');
        const fallbackMsg = "I'm having trouble connecting right now. Please try again in a moment!";
        await sendMessage(botToken, { chat_id: chatId, text: fallbackMsg }).catch(() => {});
        return {
          responseText: fallbackMsg,
          inputTokens, outputTokens,
          responseTimeMs: Date.now() - startTime,
          model,
          isFallback: true,
          delivered: true,
        };
      }
    }

    // Photo-tag clean-up. Streaming runs only when the user didn't ask for a
    // photo, so any stray <photo> tag is the model going off-script — strip.
    const finalText = accumulated.replace(/<photo>[\s\S]*?<\/photo>/gi, '').trim();

    // Nothing usable came back. `|| lastFrameText` used to sit here, and
    // lastFrameText starts as '…' — so an empty stream sent a literal ellipsis
    // as the character's reply, billed the user for it, and wrote it into the
    // conversation history for the next turn to see. Treat it as a failure
    // instead: the caller skips the charge and the history write when
    // isFallback is set.
    if (!finalText) {
      logger.warn({ chatId, model }, 'Stream produced no usable text');
      await sendMessage(botToken, {
        chat_id: chatId,
        text: this.composeStreamFailureText(userText),
      }).catch(() => {});

      return {
        responseText: '',
        inputTokens,
        outputTokens,
        responseTimeMs: Date.now() - startTime,
        model,
        isFallback: true,
      };
    }

    // Drafts are ephemeral — they auto-expire ~30s after the last frame and
    // are NOT persisted in chat history. To leave the reply in the user's
    // chat we have to send a real message with the final text. Send that
    // first (the draft and the persisted message look identical because the
    // text is the same, so the user perceives one smooth handoff).
    try {
      await sendMessage(botToken, {
        chat_id: chatId,
        text: finalText,
        parse_mode: 'HTML',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      logger.warn({ err: msg, chatId }, 'Final sendMessage failed — retrying plain');
      await sendMessage(botToken, {
        chat_id: chatId,
        text: finalText,
      }).catch(() => {});
    }

    return {
      responseText: finalText,
      inputTokens,
      outputTokens,
      responseTimeMs: Date.now() - startTime,
      model,
      isFallback: false,
      delivered: true,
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

    // Skip if the previous entry for this role had identical content — otherwise
    // the LLM sees its own verbatim reply in context and tends to repeat it. The
    // user-message path is also deduped so back-to-back identical user messages
    // don't grow the history with no information gain.
    const last = await redis.lindex(key, -1);
    if (last) {
      try {
        const parsed = JSON.parse(last) as { role: string; content: string };
        if (parsed.role === role && parsed.content === content) {
          await redis.expire(key, 86400);
          return;
        }
      } catch { /* fall through */ }
    }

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
   * Returns true if the voice was delivered, false on any failure — caller
   * should fall back to sending a text reply on false.
   */
  private async sendVoiceResponse(
    botToken: string,
    chatId: number,
    responseText: string,
    character: CharacterContext,
    userId: string,
    characterId: string,
  ): Promise<boolean> {
    try {
      // Send "uploading voice" indicator
      await sendChatAction(botToken, chatId, 'upload_voice').catch(() => {});

      // Strip HTML tags AND markdown-style *roleplay actions* / _emphasis_ so
      // ElevenLabs doesn't literally narrate "asterisk laughs asterisk".
      const plainText = responseText
        .replace(/<[^>]*>/g, '')
        .replace(/\*[^*\n]+\*/g, '')
        .replace(/_[^_\n]+_/g, '')
        .replace(/\s+/g, ' ')
        .trim();
      if (!plainText) return false;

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

      return true;
    } catch (error) {
      if (error instanceof TTSError) {
        logger.warn({ error: error.message, characterId }, 'TTS failed — caller will fall back to text');
      } else {
        logger.error({ error, characterId }, 'Voice response failed');
      }
      return false;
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
        languages: true,
        hasVoice: true,
        voiceStyle: true,
        hasPhoto: true,
        artStyle: true,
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
      languages: character.languages,
      hasVoice: character.hasVoice,
      voiceStyle: character.voiceStyle,
      hasPhoto: character.hasPhoto,
      artStyle: character.artStyle,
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
      reply_markup: await this.buildMiniAppButton('Buy Energy', `/catalog/${characterId}?buy=energy`),
    });
  }

  private async buildMiniAppButton(
    text: string,
    path: string,
  ): Promise<Record<string, unknown>> {
    // Routed through the platform bot so Telegram signs the resulting initData
    // with TELEGRAM_BOT_TOKEN — see utils/mini-app-link.ts.
    return { inline_keyboard: [[await miniAppButton(text, path)]] };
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
