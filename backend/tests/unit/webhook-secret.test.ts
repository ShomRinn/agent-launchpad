import crypto from 'crypto';
import { describe, expect, it } from 'vitest';
import { env } from '../../src/config/index.js';
import {
  characterWebhookSecret,
  mainBotWebhookSecret,
  verifySecretToken,
} from '../../src/utils/webhook-secret.js';

const CHARACTER_ID = 'clx0000000000000000000000';

/**
 * Regression lock for the unauthenticated denial of service.
 *
 * `crypto.timingSafeEqual` throws `RangeError` when the two buffers differ in
 * length. The character-bot webhook called it on the raw request header inside
 * an unwrapped async Express 4 handler, so a single POST with a short
 * `x-telegram-bot-api-secret-token` produced an unhandled rejection, which the
 * process-level handler turned into `process.exit(1)` — taking every character
 * bot down with it, repeatably, with no authentication.
 *
 * Every case below must return false WITHOUT throwing.
 */
describe('verifySecretToken', () => {
  const expected = characterWebhookSecret(CHARACTER_ID);

  it('accepts the exact secret', () => {
    expect(verifySecretToken(expected, expected)).toBe(true);
  });

  it('rejects a secret of the same length that differs by one character', () => {
    const wrong = (expected[0] === 'a' ? 'b' : 'a') + expected.slice(1);
    expect(wrong).toHaveLength(expected.length);
    expect(verifySecretToken(wrong, expected)).toBe(false);
  });

  it.each([
    ['undefined', undefined],
    ['empty string', ''],
    ['one character', 'x'],
    ['one byte short', 'a'.repeat(63)],
    ['one byte long', 'a'.repeat(65)],
    ['far too long', 'a'.repeat(4096)],
    ['multibyte — 64 chars but 128 bytes', 'é'.repeat(64)],
    ['emoji', '🔐'.repeat(16)],
    ['null byte', '\0'.repeat(64)],
  ])('rejects %s without throwing', (_label, provided) => {
    expect(() => verifySecretToken(provided, expected)).not.toThrow();
    expect(verifySecretToken(provided, expected)).toBe(false);
  });

  it('holds for the main bot secret too', () => {
    const main = mainBotWebhookSecret();
    expect(verifySecretToken(main, main)).toBe(true);
    expect(() => verifySecretToken('short', main)).not.toThrow();
    expect(verifySecretToken('short', main)).toBe(false);
  });
});

describe('secret derivation', () => {
  it('is deterministic per character', () => {
    expect(characterWebhookSecret(CHARACTER_ID)).toBe(characterWebhookSecret(CHARACTER_ID));
  });

  it('differs between characters', () => {
    expect(characterWebhookSecret('a')).not.toBe(characterWebhookSecret('b'));
  });

  it('differs from the main bot secret', () => {
    expect(characterWebhookSecret(CHARACTER_ID)).not.toBe(mainBotWebhookSecret());
  });

  it('produces a Telegram-legal 64-char token', () => {
    // Telegram allows 1-256 chars of A-Z a-z 0-9 _ -
    expect(characterWebhookSecret(CHARACTER_ID)).toMatch(/^[A-Za-z0-9_-]{64}$/);
    expect(mainBotWebhookSecret()).toMatch(/^[A-Za-z0-9_-]{64}$/);
  });

  it('matches the derivation the bot registration code has always used', () => {
    // Locks the wire format: existing webhooks registered with Telegram keep
    // working after this was pulled into a shared module.
    const legacy = (data: string): string =>
      crypto.createHmac('sha256', env.JWT_SECRET).update(data).digest('hex').slice(0, 64);

    expect(characterWebhookSecret(CHARACTER_ID)).toBe(legacy(`webhook:${CHARACTER_ID}`));
    expect(mainBotWebhookSecret()).toBe(legacy('main-bot-webhook'));
  });
});

describe('messageHandler.verifyWebhookSecret', () => {
  it('survives a malformed header instead of killing the process', async () => {
    const { messageHandler } = await import('../../src/services/message-handler.service.js');

    for (const junk of [undefined, '', 'x', 'a'.repeat(63), 'a'.repeat(65), 'é'.repeat(64)]) {
      expect(() => messageHandler.verifyWebhookSecret(CHARACTER_ID, junk)).not.toThrow();
      expect(messageHandler.verifyWebhookSecret(CHARACTER_ID, junk)).toBe(false);
    }
  });

  it('still accepts the real secret', async () => {
    const { messageHandler } = await import('../../src/services/message-handler.service.js');

    expect(messageHandler.verifyWebhookSecret(CHARACTER_ID, characterWebhookSecret(CHARACTER_ID))).toBe(true);
  });
});
