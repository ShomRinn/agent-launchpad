import { describe, expect, it } from 'vitest';
import { decrypt, encrypt } from '../../src/utils/encryption.js';

const BOT_TOKEN = '8123456789:AAH-fake-bot-token-for-tests-only-000000';

describe('bot token encryption', () => {
  it('round-trips a bot token', () => {
    expect(decrypt(encrypt(BOT_TOKEN))).toBe(BOT_TOKEN);
  });

  it('produces a different ciphertext each time (random IV)', () => {
    expect(encrypt(BOT_TOKEN)).not.toBe(encrypt(BOT_TOKEN));
  });

  it('round-trips unicode and empty strings', () => {
    for (const value of ['', 'токен-с-кириллицей', '🔐 emoji token']) {
      expect(decrypt(encrypt(value))).toBe(value);
    }
  });

  it('rejects a tampered ciphertext instead of returning garbage', () => {
    const packed = Buffer.from(encrypt(BOT_TOKEN), 'base64');
    // Flip a bit in the ciphertext body, past the 12-byte IV and 16-byte tag.
    const last = packed.length - 1;
    packed.writeUInt8(packed.readUInt8(last) ^ 0xff, last);

    expect(() => decrypt(packed.toString('base64'))).toThrow();
  });

  it('rejects a tampered auth tag', () => {
    const packed = Buffer.from(encrypt(BOT_TOKEN), 'base64');
    packed.writeUInt8(packed.readUInt8(12) ^ 0xff, 12);

    expect(() => decrypt(packed.toString('base64'))).toThrow();
  });

  it('rejects input too short to contain an IV and tag', () => {
    expect(() => decrypt(Buffer.alloc(20).toString('base64'))).toThrow(/too short/i);
  });
});
