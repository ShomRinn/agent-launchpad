/**
 * Refuse to run on a secret that is published in the repository.
 *
 * JWT_SECRET is not just the token signing key — it is also the HKDF source for
 * the bot-token encryption KEK (utils/encryption.ts) and the HMAC key for both
 * webhook secrets (utils/webhook-secret.ts). Anyone holding it can mint a token
 * for any user, forge either webhook, and decrypt every creator's BotFather
 * token out of a database dump.
 *
 * docker-compose.yml used to set it in `environment:`, which takes precedence
 * over `env_file`, so an operator who generated a real secret per SETUP.md had
 * it silently discarded. It was 43 characters, so `z.string().min(32)` never
 * complained.
 */

/** Values that have appeared in this repo or its docs. Never usable. */
const PUBLISHED_SECRETS = [
  'development-secret-key-change-in-production',
  'your-super-secret-jwt-key-change-in-production',
  'change-me',
  'changeme',
  'secret',
];

export interface SecretProblem {
  reason: string;
}

/**
 * Returns a problem if `secret` must not be used, or null if it is acceptable.
 *
 * Length is already enforced by the zod schema; this covers the cases a length
 * check cannot catch.
 */
export function checkJwtSecret(secret: string): SecretProblem | null {
  const normalized = secret.trim().toLowerCase();

  if (PUBLISHED_SECRETS.includes(normalized)) {
    return {
      reason:
        'JWT_SECRET is a placeholder published in this repository. Generate one with `openssl rand -hex 32` and set it in backend/.env.',
    };
  }

  if (/^(.)\1*$/.test(secret)) {
    return { reason: 'JWT_SECRET is a single repeated character.' };
  }

  if (new Set(secret).size < 8) {
    return { reason: 'JWT_SECRET has too little variety to be a random value.' };
  }

  return null;
}
