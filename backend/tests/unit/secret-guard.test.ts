import { describe, expect, it } from 'vitest';
import { checkJwtSecret } from '../../src/config/secret-guard.js';

describe('checkJwtSecret', () => {
  it('rejects the secret docker-compose.yml used to hardcode', () => {
    expect(checkJwtSecret('development-secret-key-change-in-production')).not.toBeNull();
  });

  it('rejects the placeholder from .env.example', () => {
    expect(checkJwtSecret('your-super-secret-jwt-key-change-in-production')).not.toBeNull();
  });

  it('is case- and whitespace-insensitive', () => {
    expect(checkJwtSecret('  Development-Secret-Key-Change-In-Production  ')).not.toBeNull();
  });

  it('rejects a single repeated character that passes the length check', () => {
    expect(checkJwtSecret('a'.repeat(64))).not.toBeNull();
  });

  it('rejects a long value with almost no variety', () => {
    expect(checkJwtSecret('abcabcabcabcabcabcabcabcabcabcabcabc')).not.toBeNull();
  });

  it('accepts a real `openssl rand -hex 32` value', () => {
    expect(checkJwtSecret('9f2c1b7a4e8d0356af91c24b7e6d8039152ca7be40df6182c93a05e7bd48f1c6')).toBeNull();
  });

  it('accepts the deterministic value the test env uses', () => {
    expect(checkJwtSecret('test-jwt-secret-value-at-least-32-chars-long')).toBeNull();
  });
});
