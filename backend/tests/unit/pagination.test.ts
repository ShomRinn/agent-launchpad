import { describe, expect, it } from 'vitest';
import { parseLimit, parseOffset, parsePage } from '../../src/utils/pagination.js';

/**
 * Regression lock for `?limit=abc` returning a 500.
 *
 * Routes parsed pagination inline with `Number(req.query.page ?? 1)` and
 * `parseInt(req.query.limit as string) || 20`. Both yield NaN for a
 * non-numeric value, NaN survives Math.min/Math.max, and Prisma receives
 * `take: NaN`. users.routes.ts additionally cast req.query to
 * `{ page?: number }`, so a raw string reached `take` directly.
 *
 * Every helper must be total: any input yields a usable number in range.
 */
describe('parsePage', () => {
  it.each([
    ['abc', 1],
    ['', 1],
    [undefined, 1],
    [null, 1],
    ['0', 1],
    ['-5', 1],
    ['NaN', 1],
    ['Infinity', 1],
    ['1e400', 1],
    ['3', 3],
    ['3.9', 3],
    [['4', '9'], 4],
  ])('%s -> %i', (raw, expected) => {
    expect(parsePage(raw)).toBe(expected);
  });

  it('is never NaN', () => {
    for (const raw of ['abc', {}, [], Symbol.iterator.toString()]) {
      expect(Number.isNaN(parsePage(raw))).toBe(false);
    }
  });
});

describe('parseLimit', () => {
  const opts = { def: 20, max: 50 };

  it.each([
    ['abc', 20],
    [undefined, 20],
    ['', 20],
    ['0', 1],
    ['-3', 1],
    ['10', 10],
    ['999999', 50],
    ['Infinity', 20],
    ['-Infinity', 20],
  ])('%s -> %i', (raw, expected) => {
    expect(parseLimit(raw, opts)).toBe(expected);
  });

  it('never exceeds the cap, whatever the input', () => {
    for (const raw of ['1e9', '99999999999', 'abc', '50.9']) {
      expect(parseLimit(raw, opts)).toBeLessThanOrEqual(opts.max);
      expect(parseLimit(raw, opts)).toBeGreaterThanOrEqual(1);
    }
  });
});

describe('parseOffset', () => {
  it.each([
    ['abc', 0],
    [undefined, 0],
    ['-1', 0],
    ['0', 0],
    ['25', 25],
  ])('%s -> %i', (raw, expected) => {
    expect(parseOffset(raw)).toBe(expected);
  });
});
