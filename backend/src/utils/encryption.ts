import crypto from 'crypto';
import { env } from '../config/index.js';

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12;
const AUTH_TAG_LENGTH = 16;
const KEY_LENGTH = 32;

/**
 * Envelope format for encrypted bot tokens.
 *
 * Ciphertexts written before versioning are bare base64 of
 * `iv(12) + authTag(16) + ciphertext(N)`. New ones carry a `v1:` prefix.
 * The prefix is what makes key rotation possible at all: without it there is
 * no way to tell which key a stored value was sealed with, so changing the key
 * bricks every creator's bot token with no path back.
 *
 * Rotating:
 *   1. set BOT_ENCRYPTION_KEY_PREVIOUS to the current key
 *   2. set BOT_ENCRYPTION_KEY to the new one
 *   3. run `pnpm tsx scripts/reencrypt-bot-tokens.ts`
 *   4. unset BOT_ENCRYPTION_KEY_PREVIOUS
 *
 * Decryption accepts the previous key throughout, so step 3 can take as long
 * as it needs and nothing breaks in between.
 */
const VERSION_PREFIX = 'v1:';

function deriveKey(secret: string): Buffer {
  return Buffer.from(
    crypto.hkdfSync('sha256', secret, 'bot-token-encryption', 'aes-256-gcm-key', KEY_LENGTH)
  );
}

/** Secret currently used for new ciphertexts. */
function currentSecret(): string {
  return env.BOT_ENCRYPTION_KEY || env.JWT_SECRET;
}

/** Every secret a stored ciphertext might have been sealed with, newest first. */
function candidateSecrets(): string[] {
  const secrets = [currentSecret()];
  if (env.BOT_ENCRYPTION_KEY_PREVIOUS) secrets.push(env.BOT_ENCRYPTION_KEY_PREVIOUS);
  return secrets;
}

/**
 * Encrypt plaintext with AES-256-GCM.
 * Returns `v1:` + base64 of iv + authTag + ciphertext.
 */
export function encrypt(plaintext: string): string {
  const key = deriveKey(currentSecret());
  const iv = crypto.randomBytes(IV_LENGTH);

  const cipher = crypto.createCipheriv(ALGORITHM, key, iv, { authTagLength: AUTH_TAG_LENGTH });
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();

  const packed = Buffer.concat([iv, authTag, encrypted]);
  return VERSION_PREFIX + packed.toString('base64');
}

function decryptWith(packed: Buffer, secret: string): string {
  const key = deriveKey(secret);
  const iv = packed.subarray(0, IV_LENGTH);
  const authTag = packed.subarray(IV_LENGTH, IV_LENGTH + AUTH_TAG_LENGTH);
  const ciphertext = packed.subarray(IV_LENGTH + AUTH_TAG_LENGTH);

  const decipher = crypto.createDecipheriv(ALGORITHM, key, iv, { authTagLength: AUTH_TAG_LENGTH });
  decipher.setAuthTag(authTag);

  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
}

/**
 * Decrypt a stored ciphertext, versioned or legacy, under the current key or
 * the previous one.
 */
export function decrypt(encoded: string): string {
  const body = encoded.startsWith(VERSION_PREFIX) ? encoded.slice(VERSION_PREFIX.length) : encoded;
  const packed = Buffer.from(body, 'base64');

  // A valid envelope is iv(12) + authTag(16) + ciphertext(N>=0), so 28 bytes
  // is the legitimate minimum — an empty plaintext encrypts to exactly that.
  if (packed.length < IV_LENGTH + AUTH_TAG_LENGTH) {
    throw new Error('Invalid encrypted data: too short');
  }

  let lastError: unknown;
  for (const secret of candidateSecrets()) {
    try {
      return decryptWith(packed, secret);
    } catch (error) {
      lastError = error;
    }
  }

  throw lastError instanceof Error ? lastError : new Error('Failed to decrypt');
}

/** True when a ciphertext predates versioning and should be re-encrypted. */
export function isLegacyCiphertext(encoded: string): boolean {
  return !encoded.startsWith(VERSION_PREFIX);
}
