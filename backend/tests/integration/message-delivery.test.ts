import { describe, expect, it, vi } from 'vitest';
import { messageHandler } from '../../src/services/message-handler.service.js';
import { makeCharacter, makeUser } from './helpers.js';

type Handler = { handleMessageBody: (...args: unknown[]) => Promise<void> };

function messageFrom(telegramId: number, updateId: number, text = 'hi') {
  return {
    update_id: updateId,
    message: {
      message_id: updateId,
      date: Math.floor(Date.now() / 1000),
      chat: { id: telegramId, type: 'private' },
      from: { id: telegramId, is_bot: false, first_name: 'Chatter' },
      text,
    },
  };
}

/**
 * Regression lock for silently vanishing messages.
 *
 * handleMessage serialises per (character, user) by chaining onto the previous
 * promise: `prev.then(() => handleMessageBody(...))`. A rejected `prev` skips
 * the callback entirely and propagates, so when one message failed — and any
 * reply containing `<3` did, because replies are raw LLM output sent with
 * parse_mode: 'HTML' and no escaping — every message already queued behind it
 * for that user was dropped without ever running.
 */
describe('per-user message queue', () => {
  it('keeps serving a user after one of their messages fails', async () => {
    const creator = await makeUser();
    const character = await makeCharacter(creator);
    const telegramId = 820_001;

    const seen: string[] = [];
    vi.spyOn(messageHandler as unknown as Handler, 'handleMessageBody').mockImplementation(
      async (_characterId, message) => {
        const text = (message as { text: string }).text;
        seen.push(text);
        if (text === 'boom') throw new Error('simulated send failure');
      }
    );

    // Fire three without awaiting, so the second and third really do queue
    // behind the failing first.
    const results = await Promise.allSettled([
      messageHandler.handleUpdate(character.id, messageFrom(telegramId, 1, 'boom') as never),
      messageHandler.handleUpdate(character.id, messageFrom(telegramId, 2, 'second') as never),
      messageHandler.handleUpdate(character.id, messageFrom(telegramId, 3, 'third') as never),
    ]);

    // handleUpdate swallows its own errors, so all three settle either way.
    expect(results.every((r) => r.status === 'fulfilled')).toBe(true);

    // The point: the two behind the failure actually ran.
    expect(seen).toEqual(['boom', 'second', 'third']);
  });

  it('still serialises them', async () => {
    const creator = await makeUser();
    const character = await makeCharacter(creator);
    const telegramId = 820_002;

    let inFlight = 0;
    let maxConcurrent = 0;

    vi.spyOn(messageHandler as unknown as Handler, 'handleMessageBody').mockImplementation(
      async () => {
        inFlight += 1;
        maxConcurrent = Math.max(maxConcurrent, inFlight);
        await new Promise((r) => setTimeout(r, 20));
        inFlight -= 1;
      }
    );

    await Promise.all([
      messageHandler.handleUpdate(character.id, messageFrom(telegramId, 11) as never),
      messageHandler.handleUpdate(character.id, messageFrom(telegramId, 12) as never),
      messageHandler.handleUpdate(character.id, messageFrom(telegramId, 13) as never),
    ]);

    expect(maxConcurrent).toBe(1);
  });

  it('does not serialise across different users', async () => {
    const creator = await makeUser();
    const character = await makeCharacter(creator);

    let inFlight = 0;
    let maxConcurrent = 0;

    vi.spyOn(messageHandler as unknown as Handler, 'handleMessageBody').mockImplementation(
      async () => {
        inFlight += 1;
        maxConcurrent = Math.max(maxConcurrent, inFlight);
        await new Promise((r) => setTimeout(r, 20));
        inFlight -= 1;
      }
    );

    await Promise.all([
      messageHandler.handleUpdate(character.id, messageFrom(820_003, 21) as never),
      messageHandler.handleUpdate(character.id, messageFrom(820_004, 22) as never),
    ]);

    expect(maxConcurrent).toBe(2);
  });
});
