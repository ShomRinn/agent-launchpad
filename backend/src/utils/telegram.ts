import crypto from 'crypto';
import { env } from '../config/index.js';
import { createChildLogger } from './logger.js';

const logger = createChildLogger('telegram');

/**
 * Telegram WebApp User data from initData
 */
export interface TelegramUser {
  id: number;
  first_name: string;
  last_name?: string;
  username?: string;
  language_code?: string;
  is_premium?: boolean;
  photo_url?: string;
  allows_write_to_pm?: boolean;
}

/**
 * Parsed Telegram initData
 */
export interface TelegramInitData {
  query_id?: string;
  user?: TelegramUser;
  receiver?: TelegramUser;
  chat?: {
    id: number;
    type: string;
    title?: string;
    username?: string;
    photo_url?: string;
  };
  chat_type?: string;
  chat_instance?: string;
  start_param?: string;
  can_send_after?: number;
  auth_date: number;
  hash: string;
}

/**
 * Validate Telegram Mini App initData against a specific bot token.
 * @see https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app
 */
export function validateInitData(initData: string, botToken: string = env.TELEGRAM_BOT_TOKEN): boolean {
  try {
    const urlParams = new URLSearchParams(initData);
    const hash = urlParams.get('hash');

    if (!hash) {
      logger.debug('No hash in initData');
      return false;
    }

    // Remove hash from params for validation
    urlParams.delete('hash');

    // Sort parameters alphabetically and create data-check-string
    const dataCheckArr: string[] = [];
    const sortedKeys = Array.from(urlParams.keys()).sort();

    for (const key of sortedKeys) {
      const value = urlParams.get(key);
      if (value !== null) {
        dataCheckArr.push(`${key}=${value}`);
      }
    }

    const dataCheckString = dataCheckArr.join('\n');

    // Create secret key: HMAC_SHA256(bot_token, "WebAppData")
    const secretKey = crypto
      .createHmac('sha256', 'WebAppData')
      .update(botToken)
      .digest();

    // Calculate hash: HMAC_SHA256(data_check_string, secret_key)
    const calculatedHash = crypto
      .createHmac('sha256', secretKey)
      .update(dataCheckString)
      .digest('hex');

    return calculatedHash === hash;
  } catch (error) {
    logger.error({ error }, 'Failed to validate initData');
    return false;
  }
}

/**
 * Parse initData string into structured object
 */
export function parseInitData(initData: string): TelegramInitData | null {
  try {
    const urlParams = new URLSearchParams(initData);

    const result: TelegramInitData = {
      auth_date: parseInt(urlParams.get('auth_date') ?? '0', 10),
      hash: urlParams.get('hash') ?? '',
    };

    // Parse user JSON
    const userStr = urlParams.get('user');
    if (userStr) {
      result.user = JSON.parse(decodeURIComponent(userStr));
    }

    // Parse receiver JSON
    const receiverStr = urlParams.get('receiver');
    if (receiverStr) {
      result.receiver = JSON.parse(decodeURIComponent(receiverStr));
    }

    // Parse chat JSON
    const chatStr = urlParams.get('chat');
    if (chatStr) {
      result.chat = JSON.parse(decodeURIComponent(chatStr));
    }

    // Simple string fields
    if (urlParams.has('query_id')) {
      result.query_id = urlParams.get('query_id') ?? undefined;
    }
    if (urlParams.has('chat_type')) {
      result.chat_type = urlParams.get('chat_type') ?? undefined;
    }
    if (urlParams.has('chat_instance')) {
      result.chat_instance = urlParams.get('chat_instance') ?? undefined;
    }
    if (urlParams.has('start_param')) {
      result.start_param = urlParams.get('start_param') ?? undefined;
    }
    if (urlParams.has('can_send_after')) {
      result.can_send_after = parseInt(urlParams.get('can_send_after') ?? '0', 10);
    }

    return result;
  } catch (error) {
    logger.error({ error }, 'Failed to parse initData');
    return null;
  }
}

/**
 * Check if initData is expired (older than 1 hour by default)
 */
export function isInitDataExpired(authDate: number, maxAgeSeconds: number = 3600): boolean {
  const now = Math.floor(Date.now() / 1000);
  return now - authDate > maxAgeSeconds;
}

/**
 * Validate and parse initData in one step.
 *
 * The Mini App always launches under the platform bot, so initData is always
 * signed with TELEGRAM_BOT_TOKEN. Character bots link in via
 * t.me/<platform_bot>?startapp=<path> rather than a `web_app` button, which
 * would be signed with their own creator-supplied token.
 */
export async function validateAndParseInitData(
  initData: string,
  options: { maxAgeSeconds?: number; skipExpiry?: boolean } = {}
): Promise<{ valid: boolean; data: TelegramInitData | null; error?: string }> {
  // Only the platform token may establish identity.
  //
  // This used to fall back to trying every character bot token in the DB.
  // Registration is self-service, so that handed every creator a key the
  // platform trusted: sign initData naming any Telegram user id and the login
  // succeeded as that account, admins included. Character bots reach the Mini
  // App through a t.me/<platform_bot>?startapp= link (utils/mini-app-link.ts),
  // so Telegram signs with TELEGRAM_BOT_TOKEN and their tokens are never
  // consulted here.
  const signatureOk = validateInitData(initData, env.TELEGRAM_BOT_TOKEN);

  if (!signatureOk) {
    return { valid: false, data: null, error: 'Invalid signature' };
  }

  // Parse data
  const data = parseInitData(initData);
  if (!data) {
    return { valid: false, data: null, error: 'Failed to parse initData' };
  }

  // Check expiry
  if (!options.skipExpiry && isInitDataExpired(data.auth_date, options.maxAgeSeconds)) {
    return { valid: false, data: null, error: 'initData expired' };
  }

  // Must have user
  if (!data.user) {
    return { valid: false, data: null, error: 'No user in initData' };
  }

  return { valid: true, data };
}

/**
 * Generate avatar URL from Telegram photo_url or fallback
 */
export function getAvatarUrl(user: TelegramUser): string | null {
  if (user.photo_url) {
    return user.photo_url;
  }
  return null;
}
