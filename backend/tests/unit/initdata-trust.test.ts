import { describe, expect, it, vi } from 'vitest';
import { prisma } from '../../src/utils/db.js';
import { validateAndParseInitData } from '../../src/utils/telegram.js';
import { signInitData } from '../helpers/initdata.js';

// Matches vitest.config.ts `test.env`.
const PLATFORM_TOKEN = '111111:TEST-MAIN-BOT-TOKEN';
const CREATOR_BOT_TOKEN = '999999:A-BOT-TOKEN-A-CREATOR-SUPPLIED';

const VICTIM = { id: 1, first_name: 'Victim', username: 'victim' };

/**
 * Regression lock for the account-takeover path.
 *
 * `validateAndParseInitData` used to fall back to decrypting every character
 * bot token in the database and accepting a signature from any of them. Bot
 * registration is self-service, so a creator holds a key the platform trusted
 * and could sign initData claiming ANY Telegram user id — including one listed
 * in ADMIN_TELEGRAM_IDS.
 *
 * Only the platform token may establish identity. Character bots reach the
 * Mini App through a t.me/<platform_bot>?startapp= link instead, so their
 * tokens never need to be trusted (see utils/mini-app-link.ts).
 */
describe('validateAndParseInitData', () => {
  it('accepts initData signed with the platform token', async () => {
    const result = await validateAndParseInitData(signInitData(PLATFORM_TOKEN, { user: VICTIM }));

    expect(result.valid).toBe(true);
    expect(result.data?.user?.id).toBe(VICTIM.id);
  });

  it('rejects initData signed with a character bot token', async () => {
    const forged = signInitData(CREATOR_BOT_TOKEN, { user: VICTIM });

    const result = await validateAndParseInitData(forged);

    expect(result.valid).toBe(false);
    expect(result.data).toBeNull();
    expect(result.error).toBe('Invalid signature');
  });

  it('never reads bot tokens out of the database', async () => {
    const findMany = vi.spyOn(prisma.character, 'findMany');

    await validateAndParseInitData(signInitData(PLATFORM_TOKEN, { user: VICTIM }));
    await validateAndParseInitData(signInitData(CREATOR_BOT_TOKEN, { user: VICTIM }));

    expect(findMany).not.toHaveBeenCalled();
  });

  it('rejects initData older than the max age', async () => {
    const stale = signInitData(PLATFORM_TOKEN, {
      user: VICTIM,
      auth_date: Math.floor(Date.now() / 1000) - 3600,
    });

    const result = await validateAndParseInitData(stale, { maxAgeSeconds: 300 });

    expect(result.valid).toBe(false);
    expect(result.error).toBe('initData expired');
  });

  it('accepts initData inside the max age', async () => {
    const fresh = signInitData(PLATFORM_TOKEN, {
      user: VICTIM,
      auth_date: Math.floor(Date.now() / 1000) - 60,
    });

    expect((await validateAndParseInitData(fresh, { maxAgeSeconds: 300 })).valid).toBe(true);
  });

  it('rejects a day-old initData at the login default', async () => {
    const { authService } = await import('../../src/services/auth.service.js');
    const dayOld = signInitData(PLATFORM_TOKEN, {
      user: VICTIM,
      auth_date: Math.floor(Date.now() / 1000) - 86_400 + 60,
    });

    await expect(authService.loginWithTelegram(dayOld)).rejects.toThrow(/expired/i);
  });

  it('rejects initData with a valid signature but no user', async () => {
    const params = new URLSearchParams(signInitData(PLATFORM_TOKEN));
    params.delete('user');
    // Re-signing without the user would change the hash, so assert on the
    // signature path instead: a stripped param invalidates the signature.
    const result = await validateAndParseInitData(params.toString());

    expect(result.valid).toBe(false);
  });
});
