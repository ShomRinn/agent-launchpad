import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app.js';
import { messageHandler } from '../../src/services/message-handler.service.js';
import { ttsService } from '../../src/services/tts.service.js';
import { characterWebhookSecret } from '../../src/utils/webhook-secret.js';
import { authHeader, makeCharacter, makeUser } from './helpers.js';

const app = createApp();
const API = '/api/v1';

/**
 * Regression locks for C4.
 *
 * The global limiter's keyGenerator read `req.telegramUserId`, a field nothing
 * assigns, so every request fell through to the IP — everyone behind one NAT
 * shared a single bucket, and Telegram's webhook deliveries (all from a few
 * Telegram IPs) counted against it too.
 *
 * Separately, `update_id` was only ever logged. Telegram retries an update
 * until it gets a 200 and the route ACKs before processing, so a dropped
 * response replayed the whole thing: another LLM call, another energy charge,
 * another billed image.
 */
describe('rate limit keying', () => {
  it('separates two users on the same address', async () => {
    const a = await makeUser();
    const b = await makeUser();
    const authA = await authHeader(a);
    const authB = await authHeader(b);

    const [resA, resB] = await Promise.all([
      request(app).get(`${API}/users/me/energy`).set('Authorization', authA),
      request(app).get(`${API}/users/me/energy`).set('Authorization', authB),
    ]);

    expect(resA.status).toBe(200);
    expect(resB.status).toBe(200);

    // Both requests came from the same address; the key must be the user.
    expect(resA.headers['ratelimit-remaining']).toBe(resB.headers['ratelimit-remaining']);
  });

  it('does not count a bot webhook against any bucket', async () => {
    const creator = await makeUser();
    const character = await makeCharacter(creator);

    const res = await request(app)
      .post(`${API}/bots/webhook/${character.id}`)
      .set('x-telegram-bot-api-secret-token', characterWebhookSecret(character.id))
      .send({ update_id: 99_001 });

    expect(res.status).toBe(200);
    // Skipped requests carry no rate-limit headers.
    expect(res.headers['ratelimit-limit']).toBeUndefined();
  });
});

describe('update_id dedupe', () => {
  it('processes a given update exactly once', async () => {
    const creator = await makeUser();
    const character = await makeCharacter(creator);

    // handleUpdate falls through to this for a plain message.
    const handleMessage = vi
      .spyOn(messageHandler as unknown as { handleMessage: () => Promise<void> }, 'handleMessage')
      .mockResolvedValue(undefined);

    const update = {
      update_id: 99_002,
      message: {
        message_id: 1,
        date: Math.floor(Date.now() / 1000),
        chat: { id: 5, type: 'private' },
        from: { id: 5, is_bot: false, first_name: 'Dup' },
        text: 'hello',
      },
    };

    await messageHandler.handleUpdate(character.id, update as never);
    await messageHandler.handleUpdate(character.id, update as never);
    await messageHandler.handleUpdate(character.id, update as never);

    expect(handleMessage).toHaveBeenCalledTimes(1);
  });

  it('scopes the claim per character', async () => {
    const creator = await makeUser();
    const a = await makeCharacter(creator, { name: 'A' });
    const b = await makeCharacter(creator, { name: 'B' });

    const handleMessage = vi
      .spyOn(messageHandler as unknown as { handleMessage: () => Promise<void> }, 'handleMessage')
      .mockResolvedValue(undefined);

    const update = {
      update_id: 99_003,
      message: {
        message_id: 1,
        date: Math.floor(Date.now() / 1000),
        chat: { id: 6, type: 'private' },
        from: { id: 6, is_bot: false, first_name: 'Dup' },
        text: 'hello',
      },
    };

    await messageHandler.handleUpdate(a.id, update as never);
    await messageHandler.handleUpdate(b.id, update as never);

    // Different bots legitimately number their updates independently.
    expect(handleMessage).toHaveBeenCalledTimes(2);
  });
});

describe('unauthenticated voice routes', () => {
  it('will not synthesise a draft character', async () => {
    const creator = await makeUser();
    const draft = await makeCharacter(creator, { status: 'DRAFT' });
    // CI has no TTS key; without this the route answers 503 before it looks at the character.
    vi.spyOn(ttsService, 'isAvailable').mockReturnValue(true);

    const res = await request(app).get(`${API}/characters/${draft.id}/welcome-voice`);

    expect(res.status).toBe(404);
  });
});
