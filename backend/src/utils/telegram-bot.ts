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

/**
 * Set the bot's profile photo (Bot API 9.4+, Feb 2026).
 *
 * Telegram requires the file as JPEG, multipart upload, and the `photo`
 * JSON field references the attached binary via `attach://<name>`.
 */
export async function setMyProfilePhoto(token: string, jpegBuffer: Buffer): Promise<boolean> {
  const formData = new FormData();
  const attachName = 'profile_photo';
  formData.append('photo', JSON.stringify({ type: 'static', photo: `attach://${attachName}` }));
  formData.append(attachName, new Blob([jpegBuffer], { type: 'image/jpeg' }), 'avatar.jpg');
  return callApiMultipart<boolean>(token, 'setMyProfilePhoto', formData);
}

/**
 * Remove the bot's profile photo (Bot API 9.4+, Feb 2026).
 */
export async function removeMyProfilePhoto(token: string): Promise<boolean> {
  return callApi<boolean>(token, 'removeMyProfilePhoto', {});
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
  // Payment fields
  successful_payment?: TgSuccessfulPayment;
  refunded_payment?: TgRefundedPayment;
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
  pre_checkout_query?: TgPreCheckoutQuery;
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
 * Send (or update) a streaming message draft.
 *
 * Bot API 9.3+ (Dec 2025, opened to all bots in 9.5 / Mar 2026). Designed
 * specifically for AI bots streaming partial replies — Telegram clients
 * render incremental updates with a native typing cursor and smooth
 * character-by-character animation. The bot doesn't issue editMessageText
 * calls or fight the edit-rate-limit; it just calls sendMessageDraft
 * repeatedly with the same `draft_id` and the FULL text so far. Telegram
 * animates the diff on the client.
 *
 * Important: drafts are EPHEMERAL — they auto-expire after ~30 seconds
 * client-side and DO NOT persist in the chat history. After the stream
 * completes, the caller MUST follow up with a regular `sendMessage` call
 * containing the final text so the reply remains visible to the user.
 *
 * Returns `true` on success (NOT a Message object).
 */
export async function sendMessageDraft(
  token: string,
  options: {
    chat_id: number | string;
    /** Non-zero draft ID. Same value on successive calls = animated update. */
    draft_id: number;
    /** Full accumulated text so far. NOT a delta. */
    text: string;
    parse_mode?: 'HTML' | 'Markdown' | 'MarkdownV2';
    entities?: Array<Record<string, unknown>>;
    link_preview_options?: Record<string, unknown>;
    reply_parameters?: Record<string, unknown>;
    message_thread_id?: number;
    reply_markup?: Record<string, unknown>;
  },
): Promise<boolean> {
  return callApi<boolean>(token, 'sendMessageDraft', options as unknown as Record<string, unknown>);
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

export interface SendPhotoOptions {
  caption?: string;
  parse_mode?: 'HTML' | 'Markdown' | 'MarkdownV2';
  reply_to_message_id?: number;
  has_spoiler?: boolean;
}

/**
 * Send a photo by URL. Telegram fetches the image directly from the URL,
 * so this avoids re-uploading the bytes via the bot.
 */
/**
 * Send a photo as bytes.
 *
 * Replaces sendPhotoByUrl. Generated images are no longer uploaded to our own
 * storage first, so there is no URL for Telegram to fetch — and nothing of
 * ours to take down later.
 *
 * has_spoiler is appended as the STRING 'true'. Multipart carries strings
 * only, and a JSON boolean here silently does nothing, which would deliver
 * every 18+ image unblurred.
 */
export async function sendPhotoBytes(
  token: string,
  chatId: number | string,
  photo: Buffer,
  options?: SendPhotoOptions,
): Promise<TgMessage> {
  const formData = new FormData();
  formData.append('chat_id', chatId.toString());
  formData.append('photo', new Blob([new Uint8Array(photo)], { type: 'image/jpeg' }), 'photo.jpg');
  if (options?.caption) formData.append('caption', options.caption);
  if (options?.parse_mode) formData.append('parse_mode', options.parse_mode);
  if (options?.reply_to_message_id) {
    formData.append('reply_to_message_id', options.reply_to_message_id.toString());
  }
  if (options?.has_spoiler) formData.append('has_spoiler', 'true');

  return callApiMultipart<TgMessage>(token, 'sendPhoto', formData);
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

// ============================================================================
// PAYMENTS API (Telegram Stars)
// ============================================================================

export interface LabeledPrice {
  label: string;
  amount: number;
}

export interface CreateInvoiceLinkOptions {
  title: string;
  description: string;
  payload: string;
  prices: LabeledPrice[];
  /** Set to 2592000 (30 days) for subscriptions */
  subscription_period?: number;
  photo_url?: string;
  photo_size?: number;
  photo_width?: number;
  photo_height?: number;
}

export interface SendInvoiceOptions {
  chat_id: number | string;
  title: string;
  description: string;
  payload: string;
  prices: LabeledPrice[];
  subscription_period?: number;
  photo_url?: string;
  photo_size?: number;
  photo_width?: number;
  photo_height?: number;
  start_parameter?: string;
  reply_markup?: Record<string, unknown>;
}

export interface TgPreCheckoutQuery {
  id: string;
  from: {
    id: number;
    is_bot: boolean;
    first_name: string;
    last_name?: string;
    username?: string;
    language_code?: string;
  };
  currency: string;
  total_amount: number;
  invoice_payload: string;
}

export interface TgSuccessfulPayment {
  currency: string;
  total_amount: number;
  invoice_payload: string;
  telegram_payment_charge_id: string;
  provider_payment_charge_id: string;
  subscription_expiration_date?: number;
  is_recurring?: true;
  is_first_recurring?: true;
}

export interface TgRefundedPayment {
  currency: string;
  total_amount: number;
  invoice_payload: string;
  telegram_payment_charge_id: string;
  provider_payment_charge_id?: string;
}

export interface StarTransaction {
  id: string;
  amount: number;
  nanostar_amount?: number;
  date: number;
  source?: Record<string, unknown>;
  receiver?: Record<string, unknown>;
}

/**
 * Create a shareable invoice link for Stars payment.
 */
export async function createInvoiceLink(
  token: string,
  options: CreateInvoiceLinkOptions,
): Promise<string> {
  return callApi<string>(token, 'createInvoiceLink', {
    title: options.title,
    description: options.description,
    payload: options.payload,
    provider_token: '',
    currency: 'XTR',
    prices: options.prices,
    subscription_period: options.subscription_period,
    photo_url: options.photo_url,
    photo_size: options.photo_size,
    photo_width: options.photo_width,
    photo_height: options.photo_height,
  });
}

/**
 * Send an invoice message directly to a chat.
 */
export async function sendInvoice(
  token: string,
  options: SendInvoiceOptions,
): Promise<TgMessage> {
  return callApi<TgMessage>(token, 'sendInvoice', {
    chat_id: options.chat_id,
    title: options.title,
    description: options.description,
    payload: options.payload,
    provider_token: '',
    currency: 'XTR',
    prices: options.prices,
    subscription_period: options.subscription_period,
    photo_url: options.photo_url,
    photo_size: options.photo_size,
    photo_width: options.photo_width,
    photo_height: options.photo_height,
    start_parameter: options.start_parameter,
    reply_markup: options.reply_markup,
  });
}

/**
 * Respond to a pre-checkout query (must respond within 10 seconds).
 */
export async function answerPreCheckoutQuery(
  token: string,
  preCheckoutQueryId: string,
  ok: boolean,
  errorMessage?: string,
): Promise<boolean> {
  return callApi<boolean>(token, 'answerPreCheckoutQuery', {
    pre_checkout_query_id: preCheckoutQueryId,
    ok,
    error_message: errorMessage,
  });
}

/**
 * Refund a Stars payment.
 */
export async function refundStarPayment(
  token: string,
  userId: number,
  telegramPaymentChargeId: string,
): Promise<boolean> {
  return callApi<boolean>(token, 'refundStarPayment', {
    user_id: userId,
    telegram_payment_charge_id: telegramPaymentChargeId,
  });
}

/**
 * Get the bot's Star transaction history.
 */
export async function getStarTransactions(
  token: string,
  offset?: number,
  limit?: number,
): Promise<{ transactions: StarTransaction[] }> {
  return callApi<{ transactions: StarTransaction[] }>(token, 'getStarTransactions', {
    offset,
    limit: limit ?? 100,
  });
}

/**
 * Get the bot's current Star balance.
 */
export async function getMyStarBalance(
  token: string,
): Promise<{ amount: number; nanostar_amount?: number }> {
  return callApi<{ amount: number; nanostar_amount?: number }>(token, 'getMyStarBalance');
}

/**
 * Cancel or re-enable a user's Star subscription.
 */
export async function editUserStarSubscription(
  token: string,
  userId: number,
  telegramPaymentChargeId: string,
  isCanceled: boolean,
): Promise<boolean> {
  return callApi<boolean>(token, 'editUserStarSubscription', {
    user_id: userId,
    telegram_payment_charge_id: telegramPaymentChargeId,
    is_canceled: isCanceled,
  });
}
