/**
 * Safe parsing for pagination query parameters.
 *
 * Routes were doing `Math.max(1, Number(req.query.page ?? 1))` and
 * `Math.min(50, parseInt(req.query.limit as string) || 20)` inline. Both
 * produce NaN for a non-numeric value — `Number('abc')` is NaN, and NaN
 * survives Math.min/Math.max — which reaches Prisma as `take: NaN` and comes
 * back as a 500. `?limit=abc` was enough to break several endpoints.
 *
 * Every helper here is total: any input yields a usable number inside the
 * documented bounds.
 */

function toFiniteInt(raw: unknown): number | null {
  if (Array.isArray(raw)) return toFiniteInt(raw[0]);
  if (raw === undefined || raw === null || raw === '') return null;

  const parsed = Number(raw);
  return Number.isFinite(parsed) ? Math.trunc(parsed) : null;
}

/** 1-based page number. Anything unusable becomes 1. */
export function parsePage(raw: unknown): number {
  const value = toFiniteInt(raw);
  return value === null || value < 1 ? 1 : value;
}

/** Row count, clamped into [1, max]. Anything unusable becomes `def`. */
export function parseLimit(
  raw: unknown,
  { def, max, min = 1 }: { def: number; max: number; min?: number }
): number {
  const value = toFiniteInt(raw);
  if (value === null) return def;
  return Math.min(max, Math.max(min, value));
}

/** Non-negative row offset. Anything unusable becomes 0. */
export function parseOffset(raw: unknown): number {
  const value = toFiniteInt(raw);
  return value === null || value < 0 ? 0 : value;
}
