import { createChildLogger } from './logger.js';

const logger = createChildLogger('telegram-bot-api');

const TG_API_BASE = 'https://api.telegram.org/bot';

// ============================================================================
// TYPES
// ============================================================================

export interface TgBotUser {
  id: number;
  is_bot: boolean;
  first_name: string;
  username?: string;
  can_join_groups?: boolean;
  can_read_all_group_messages?: boolean;
  supports_inline_queries?: boolean;
}

interface TgApiResponse<T> {
  ok: boolean;
  result?: T;
  description?: string;
  error_code?: number;
}

export interface SetWebhookOptions {
  url: string;
  secret_token?: string;
  max_connections?: number;
  allowed_updates?: string[];
}

export class TelegramBotApiError extends Error {
  constructor(
    message: string,
    public readonly errorCode: number,
    public readonly description: string,
  ) {
    super(message);
    this.name = 'TelegramBotApiError';
  }
}

// ============================================================================
// API HELPERS
// ============================================================================

async function callApi<T>(token: string, method: string, body?: Record<string, unknown>): Promise<T> {
  const url = `${TG_API_BASE}${token}/${method}`;

  const options: RequestInit = {
    method: body ? 'POST' : 'GET',
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  };

  const res = await fetch(url, options);
  const json = (await res.json()) as TgApiResponse<T>;

  if (!json.ok) {
    throw new TelegramBotApiError(
      `Telegram API ${method} failed: ${json.description ?? 'Unknown error'}`,
      json.error_code ?? res.status,
      json.description ?? 'Unknown error',
    );
  }

  return json.result!;
}

/**
 * Call Telegram API with multipart/form-data (for file uploads).
 */
async function callApiMultipart<T>(
  token: string,
  method: string,
  formData: FormData,
): Promise<T> {
  const url = `${TG_API_BASE}${token}/${method}`;

  const res = await fetch(url, {
    method: 'POST',
    body: formData,
  });

  const json = (await res.json()) as TgApiResponse<T>;

  if (!json.ok) {
    throw new TelegramBotApiError(
      `Telegram API ${method} failed: ${json.description ?? 'Unknown error'}`,
      json.error_code ?? res.status,
      json.description ?? 'Unknown error',
    );
  }

  return json.result!;
}

// ============================================================================
// PUBLIC API
// ============================================================================

/**
 * Call getMe to verify a bot token and get bot info.
 */
export async function getMe(token: string): Promise<TgBotUser> {
  return callApi<TgBotUser>(token, 'getMe');
}

/**
 * Set webhook URL for a bot.
 */
export async function setWebhook(token: string, options: SetWebhookOptions): Promise<boolean> {
  const result = await callApi<boolean>(token, 'setWebhook', {
    url: options.url,
    secret_token: options.secret_token,
    max_connections: options.max_connections ?? 40,
    allowed_updates: options.allowed_updates ?? ['message', 'callback_query', 'pre_checkout_query'],
  });

  logger.info({ url: options.url }, 'Webhook set');
  return result;
}

/**
 * Remove webhook from a bot.
 */
export async function deleteWebhook(token: string, dropPending?: boolean): Promise<boolean> {
  return callApi<boolean>(token, 'deleteWebhook', {
    drop_pending_updates: dropPending ?? false,
  });
}

/**
 * Set bot commands (/start, /help, etc.).
 */
export async function setMyCommands(
  token: string,
  commands: { command: string; description: string }[],
): Promise<boolean> {
  return callApi<boolean>(token, 'setMyCommands', { commands });
}

/**
 * Set the bot's short description (shown in profile).
 */
export async function setMyShortDescription(token: string, shortDescription: string): Promise<boolean> {
  return callApi<boolean>(token, 'setMyShortDescription', {
    short_description: shortDescription.slice(0, 120),
  });
}

/**
 * Set the bot's about/description.
 */
export async function setMyDescription(token: string, description: string): Promise<boolean> {
  return callApi<boolean>(token, 'setMyDescription', {
    description: description.slice(0, 512),
  });
}

// ============================================================================
// MESSAGING API
// ============================================================================

export interface TgMessage {
  message_id: number;
  from?: {
    id: number;
    is_bot: boolean;
    first_name: string;
    last_name?: string;
    username?: string;
    language_code?: string;
  };
  chat: {
    id: number;
    type: 'private' | 'group' | 'supergroup' | 'channel';
    first_name?: string;
    last_name?: string;
    username?: string;
  };
  date: number;
  text?: string;
  voice?: {
    file_id: string;
    file_unique_id: string;
    duration: number;
    mime_type?: string;
    file_size?: number;
  };
  photo?: Array<{
    file_id: string;
    file_unique_id: string;
    width: number;
    height: number;
    file_size?: number;
  }>;
  caption?: string;
}

export interface TgCallbackQuery {
  id: string;
  from: {
    id: number;
    is_bot: boolean;
    first_name: string;
    last_name?: string;
    username?: string;
    language_code?: string;
  };
  message?: TgMessage;
  data?: string;
}

export interface TgUpdate {
  update_id: number;
  message?: TgMessage;
  callback_query?: TgCallbackQuery;
}

export interface SendMessageOptions {
  chat_id: number | string;
  text: string;
  parse_mode?: 'HTML' | 'Markdown' | 'MarkdownV2';
  reply_markup?: Record<string, unknown>;
  reply_to_message_id?: number;
}

/**
 * Send a text message.
 */
export async function sendMessage(token: string, options: SendMessageOptions): Promise<TgMessage> {
  return callApi<TgMessage>(token, 'sendMessage', options as unknown as Record<string, unknown>);
}

/**
 * Send chat action (typing indicator, etc.).
 */
export async function sendChatAction(
  token: string,
  chatId: number | string,
  action: 'typing' | 'upload_voice' | 'upload_photo' | 'upload_document' = 'typing',
): Promise<boolean> {
  return callApi<boolean>(token, 'sendChatAction', { chat_id: chatId, action });
}

/**
 * Answer a callback query (acknowledge inline button press).
 */
export async function answerCallbackQuery(
  token: string,
  callbackQueryId: string,
  options?: { text?: string; show_alert?: boolean },
): Promise<boolean> {
  return callApi<boolean>(token, 'answerCallbackQuery', {
    callback_query_id: callbackQueryId,
    ...options,
  });
}

/**
 * Edit the text of a message sent by the bot.
 */
export async function editMessageText(
  token: string,
  chatId: number | string,
  messageId: number,
  text: string,
  options?: { parse_mode?: 'HTML' | 'Markdown' | 'MarkdownV2'; reply_markup?: Record<string, unknown> },
): Promise<TgMessage> {
  return callApi<TgMessage>(token, 'editMessageText', {
    chat_id: chatId,
    message_id: messageId,
    text,
    ...options,
  });
}

/**
 * Edit the reply markup (inline keyboard) of a message sent by the bot.
 */
export async function editMessageReplyMarkup(
  token: string,
  chatId: number | string,
  messageId: number,
  replyMarkup: Record<string, unknown>,
): Promise<TgMessage> {
  return callApi<TgMessage>(token, 'editMessageReplyMarkup', {
    chat_id: chatId,
    message_id: messageId,
    reply_markup: replyMarkup,
  });
}

/**
 * Send a voice message (OGG/Opus audio file).
 */
export async function sendVoice(
  token: string,
  chatId: number | string,
  voice: Buffer,
  options?: { caption?: string; reply_to_message_id?: number; duration?: number },
): Promise<TgMessage> {
  const formData = new FormData();
  formData.append('chat_id', chatId.toString());
  formData.append('voice', new Blob([voice], { type: 'audio/ogg' }), 'voice.ogg');
  if (options?.caption) formData.append('caption', options.caption);
  if (options?.reply_to_message_id) formData.append('reply_to_message_id', options.reply_to_message_id.toString());
  if (options?.duration) formData.append('duration', options.duration.toString());

  return callApiMultipart<TgMessage>(token, 'sendVoice', formData);
}
