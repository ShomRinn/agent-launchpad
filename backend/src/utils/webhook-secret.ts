import crypto from 'crypto';
import { env } from '../config/index.js';

/**
 * Telegram webhook secret derivation and verification.
 *
 * This lived inline in five places — the bots route, the payments route,
 * bot.service, bot-runner.service and scripts/fix-webhooks.cjs — and the copies
 * had already drifted: only the payments one guarded the comparison. Keeping a
 * single implementation is the point.
 *
 * The value is sent to Telegram as `secret_token` on setWebhook and comes back
 * on every update in the `X-Telegram-Bot-Api-Secret-Token` header. Telegram
 * accepts 1-256 characters of `A-Z a-z 0-9 _ -`; a hex digest qualifies.
 */

function derive(data: string): string {
  // Falls back to JWT_SECRET so existing webhooks keep verifying. Setting
  // WEBHOOK_HMAC_KEY separates this from the JWT signing key, but invalidates
  // every registered webhook until scripts/fix-webhooks.cjs re-registers them.
  const secret = env.WEBHOOK_HMAC_KEY || env.JWT_SECRET;
  return crypto.createHmac('sha256', secret).update(data).digest('hex').slice(0, 64);
}

/** Secret for a character's own bot webhook. */
export function characterWebhookSecret(characterId: string): string {
  return derive(`webhook:${characterId}`);
}

/** Secret for the platform bot webhook, which carries payment updates. */
export function mainBotWebhookSecret(): string {
  return derive('main-bot-webhook');
}

/**
 * Constant-time comparison of an untrusted header against an expected secret.
 *
 * Both sides are hashed to a fixed 32 bytes before comparison. `timingSafeEqual`
 * throws `RangeError` on length mismatch, and the raw header is attacker
 * controlled — comparing digests means any input is a legal argument, so a
 * malformed header is rejected rather than raised.
 */
export function verifySecretToken(provided: string | undefined | null, expected: string): boolean {
  if (!provided) return false;

  const providedDigest = crypto.createHash('sha256').update(provided, 'utf8').digest();
  const expectedDigest = crypto.createHash('sha256').update(expected, 'utf8').digest();

  return crypto.timingSafeEqual(providedDigest, expectedDigest);
}
