import { env } from '../config/index.js';
import { getMe } from './telegram-bot.js';
import { createChildLogger } from './logger.js';

const logger = createChildLogger('mini-app-link');

/**
 * Build Mini App links that always open under the PLATFORM bot.
 *
 * A `web_app` button sent from a character bot makes Telegram sign the
 * resulting initData with THAT bot's token. Character bot tokens are supplied
 * by creators, so a signature from one proves nothing about who the user is —
 * the backend must only ever trust the platform token.
 *
 * Telegram's direct-link form solves this without losing the flow:
 *
 *     https://t.me/<platform_bot>?startapp=<payload>
 *
 * It opens the platform bot's Main Mini App (the one BotFather is already
 * pointed at per SETUP.md §1), so initData comes back signed with
 * TELEGRAM_BOT_TOKEN, and `payload` arrives as `start_param` for the client to
 * route on.
 *
 * `startapp` accepts up to 512 characters of `A-Z a-z 0-9 _ -`, which is
 * exactly base64url's alphabet once padding is stripped.
 */

let cachedUsername: string | null = null;
let lookupFailed = false;

/** Encode an in-app path (`/catalog/abc?buy=energy`) for the startapp param. */
export function encodeStartApp(path: string): string {
  return Buffer.from(path, 'utf8').toString('base64url');
}

/** Decode a startapp payload back to a path. Returns null if it isn't one. */
export function decodeStartApp(param: string): string | null {
  if (!/^[A-Za-z0-9_-]+$/.test(param)) return null;
  try {
    const decoded = Buffer.from(param, 'base64url').toString('utf8');
    // Same-origin paths only. `//host` is protocol-relative — a browser treats
    // it as an absolute URL, so it must be rejected alongside `https://host`.
    // components/start-param-router.tsx applies the identical rule.
    return decoded.startsWith('/') && !decoded.startsWith('//') ? decoded : null;
  } catch {
    return null;
  }
}

/** Platform bot @username, resolved once via getMe and cached for the process. */
export async function platformBotUsername(): Promise<string | null> {
  if (cachedUsername) return cachedUsername;
  if (lookupFailed) return null;

  try {
    const me = await getMe(env.TELEGRAM_BOT_TOKEN);
    cachedUsername = me.username ?? null;
    if (!cachedUsername) lookupFailed = true;
  } catch (error) {
    lookupFailed = true;
    logger.error(
      { error },
      'Could not resolve the platform bot username — character bot buttons will fall back to web_app links, whose initData the API will reject'
    );
  }

  return cachedUsername;
}

/** Reset the memoised lookup. Tests only. */
export function resetPlatformBotUsernameCache(): void {
  cachedUsername = null;
  lookupFailed = false;
}

/**
 * An inline-keyboard button that opens `path` in the Mini App.
 *
 * Falls back to a `web_app` button if the platform username can't be resolved,
 * which keeps the button present rather than dropping it from the keyboard.
 */
export async function miniAppButton(
  text: string,
  path: string
): Promise<{ text: string; url?: string; web_app?: { url: string } }> {
  const username = await platformBotUsername();
  if (username) {
    return { text, url: `https://t.me/${username}?startapp=${encodeStartApp(path)}` };
  }

  const baseUrl = (env.TELEGRAM_MINI_APP_URL || 'http://localhost:3000').replace(/\/$/, '');
  return { text, web_app: { url: `${baseUrl}${path}` } };
}
