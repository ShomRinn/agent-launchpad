import { describe, expect, it } from 'vitest';
import crypto from 'crypto';
import { decrypt, encrypt, isLegacyCiphertext } from '../../src/utils/encryption.js';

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

  it('marks new ciphertexts as versioned', () => {
    const sealed = encrypt(BOT_TOKEN);
    expect(sealed.startsWith('v1:')).toBe(true);
    expect(isLegacyCiphertext(sealed)).toBe(false);
  });

  it('still decrypts a pre-versioning ciphertext', () => {
    // Exactly what encrypt() produced before the version prefix existed:
    // base64 of iv + authTag + ciphertext, sealed with the same derived key.
    const secret = 'test-jwt-secret-value-at-least-32-chars-long';
    const key = Buffer.from(
      crypto.hkdfSync('sha256', secret, 'bot-token-encryption', 'aes-256-gcm-key', 32)
    );
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv, { authTagLength: 16 });
    const body = Buffer.concat([cipher.update(BOT_TOKEN, 'utf8'), cipher.final()]);
    const legacy = Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64');

    expect(isLegacyCiphertext(legacy)).toBe(true);
    expect(decrypt(legacy)).toBe(BOT_TOKEN);
  });

  it('rejects a versioned blob whose body is not decryptable', () => {
    const packed = Buffer.from(encrypt(BOT_TOKEN).slice(3), 'base64');
    packed.writeUInt8(packed.readUInt8(packed.length - 1) ^ 0xff, packed.length - 1);

    expect(() => decrypt('v1:' + packed.toString('base64'))).toThrow();
  });
});
