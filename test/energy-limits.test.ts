import { describe, expect, it } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { DAILY_FREE_ENERGY, PLUS_DAILY_ENERGY, dailyEnergyLimit } from '@/lib/energy';

/**
 * Regression lock for the energy pill showing a number the user cannot spend.
 *
 * Three separate ladders were hardcoded in the frontend — 10/50 in the header
 * pill, 10/20 on the profile page, 10/50 in permissions — while the backend
 * grants 20 to Plus users. Because the DB caps dailyEnergyUsed at the real
 * limit, the header's floor for a subscriber was 30: it displayed "30⚡" to
 * someone who could not send a message.
 */
describe('daily energy ladder', () => {
  it('matches the backend constants', () => {
    const backend = readFileSync(
      join(process.cwd(), 'backend/src/services/user.service.ts'),
      'utf8'
    );

    const free = backend.match(/export const DAILY_FREE_ENERGY = (\d+)/);
    const plus = backend.match(/export const PLUS_DAILY_ENERGY = (\d+)/);

    expect(free, 'DAILY_FREE_ENERGY not found in the backend').not.toBeNull();
    expect(plus, 'PLUS_DAILY_ENERGY not found in the backend').not.toBeNull();

    expect(DAILY_FREE_ENERGY).toBe(Number(free![1]));
    expect(PLUS_DAILY_ENERGY).toBe(Number(plus![1]));
  });

  it('resolves per plan', () => {
    expect(dailyEnergyLimit(false)).toBe(DAILY_FREE_ENERGY);
    expect(dailyEnergyLimit(true)).toBe(PLUS_DAILY_ENERGY);
    expect(dailyEnergyLimit(undefined)).toBe(DAILY_FREE_ENERGY);
  });

  it('leaves no stale ladder hardcoded in the UI', () => {
    for (const file of [
      'components/app-shell.tsx',
      'app/profile/page.tsx',
      'lib/telegram/permissions.ts',
    ]) {
      const src = readFileSync(join(process.cwd(), file), 'utf8');
      expect(src, `${file} still hardcodes a daily ladder`).not.toMatch(/isPlus\w*\s*\?\s*(50|20)\s*:\s*10/);
    }
  });
});
