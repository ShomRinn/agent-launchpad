/**
 * Daily free-energy limits.
 *
 * These mirror DAILY_FREE_ENERGY / PLUS_DAILY_ENERGY in
 * backend/src/services/user.service.ts. They existed as three separate
 * hardcoded ladders (10/50 in the header pill, 10/20 on the profile page,
 * 10/50 in permissions) and two of them were wrong: the backend grants 20 to
 * Plus users, so the header's floor for a subscriber was 30 and the pill could
 * never reach zero — it showed "30⚡" to someone who could not send a message.
 *
 * Prefer the `limit` returned by `GET /users/me/energy`, which is
 * authoritative. Use these only as the pre-fetch fallback.
 */
export const DAILY_FREE_ENERGY = 10;
export const PLUS_DAILY_ENERGY = 20;

export function dailyEnergyLimit(isPlus: boolean | undefined): number {
  return isPlus ? PLUS_DAILY_ENERGY : DAILY_FREE_ENERGY;
}
