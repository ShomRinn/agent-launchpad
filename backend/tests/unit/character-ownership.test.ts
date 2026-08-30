import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { NextFunction, Request, Response } from 'express';
import { prisma } from '../../src/utils/db.js';
import { requireCharacterOwner } from '../../src/middleware/telegramAuth.js';

const OWNER = { id: 'creator_owner' };
const INTRUDER = { id: 'creator_intruder' };
const CHARACTER_ID = 'clx0000000000000000000000';

function makeReq(user: unknown, params: Record<string, string>): Request {
  return { user, params } as unknown as Request;
}

function makeRes(): { res: Response; status: () => number | undefined; body: () => unknown } {
  let statusCode: number | undefined;
  let payload: unknown;
  const res = {
    status(code: number) {
      statusCode = code;
      return this;
    },
    json(body: unknown) {
      payload = body;
      return this;
    },
  };
  return { res: res as unknown as Response, status: () => statusCode, body: () => payload };
}

/** Resolves once the middleware has called next() or written a response. */
function run(req: Request, res: Response): Promise<{ passed: boolean }> {
  return new Promise((resolve) => {
    const next: NextFunction = () => resolve({ passed: true });
    requireCharacterOwner(req, res, next);
    setTimeout(() => resolve({ passed: false }), 50);
  });
}

beforeEach(() => {
  vi.spyOn(prisma.character, 'findUnique').mockResolvedValue({
    creatorId: OWNER.id,
    status: 'PUBLISHED',
  } as never);
});

/**
 * Regression lock for the bot-lifecycle IDOR.
 *
 * POST /characters/:id/bot/{start,stop,restart} and friends took the character
 * id straight from the URL and never compared it to the caller. `requireCreator`
 * is not a gate — it auto-promotes every authenticated user — so anyone could
 * page through the public catalog and stop every competitor's bot. Nothing
 * restarts them automatically.
 */
describe('requireCharacterOwner', () => {
  it('lets the owner through', async () => {
    const { res } = makeRes();
    const result = await run(makeReq(OWNER, { id: CHARACTER_ID }), res);

    expect(result.passed).toBe(true);
  });

  it('blocks a different creator', async () => {
    const { res, status } = makeRes();
    const result = await run(makeReq(INTRUDER, { id: CHARACTER_ID }), res);

    expect(result.passed).toBe(false);
    expect(status()).toBe(404);
  });

  it('does not reveal that the character exists', async () => {
    const { res, body } = makeRes();
    await run(makeReq(INTRUDER, { id: CHARACTER_ID }), res);
    const intruderBody = JSON.stringify(body());

    vi.spyOn(prisma.character, 'findUnique').mockResolvedValue(null as never);
    const missing = makeRes();
    await run(makeReq(INTRUDER, { id: CHARACTER_ID }), missing.res);

    // Same response either way, so this can't enumerate ids.
    expect(intruderBody).toBe(JSON.stringify(missing.body()));
  });

  it('blocks a soft-deleted character even for its owner', async () => {
    vi.spyOn(prisma.character, 'findUnique').mockResolvedValue({
      creatorId: OWNER.id,
      status: 'DELETED',
    } as never);

    const { res, status } = makeRes();
    const result = await run(makeReq(OWNER, { id: CHARACTER_ID }), res);

    expect(result.passed).toBe(false);
    expect(status()).toBe(404);
  });

  it('rejects an unauthenticated caller', async () => {
    const { res, status } = makeRes();
    const result = await run(makeReq(undefined, { id: CHARACTER_ID }), res);

    expect(result.passed).toBe(false);
    expect(status()).toBe(401);
  });

  it('rejects a request with no character id', async () => {
    const { res, status } = makeRes();
    const result = await run(makeReq(OWNER, {}), res);

    expect(result.passed).toBe(false);
    expect(status()).toBe(400);
  });

  it('accepts the :characterId param name too', async () => {
    const { res } = makeRes();
    const result = await run(makeReq(OWNER, { characterId: CHARACTER_ID }), res);

    expect(result.passed).toBe(true);
  });

  it('fails closed if the ownership lookup throws', async () => {
    vi.spyOn(prisma.character, 'findUnique').mockRejectedValue(new Error('db down') as never);

    const { res, status } = makeRes();
    const result = await run(makeReq(OWNER, { id: CHARACTER_ID }), res);

    expect(result.passed).toBe(false);
    expect(status()).toBe(500);
  });
});
