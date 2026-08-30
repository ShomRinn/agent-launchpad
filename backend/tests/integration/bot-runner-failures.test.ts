import { describe, expect, it } from 'vitest';
import { httpFake } from '../fakes/http.js';
import { botRunner } from '../../src/services/bot-runner.service.js';
import { makeCharacter, makeUser } from './helpers.js';
import { prisma } from '../../src/utils/db.js';

const BOT_TOKEN = '999999:A-TOKEN-FOR-A-TEST-BOT';

type Runner = { bots: Map<string, { status: string; consecutiveFailures: number }> };
const tracked = (id: string) => (botRunner as unknown as Runner).bots.get(id);

async function characterWithBot() {
  const creator = await makeUser({ isCreator: true });
  const character = await makeCharacter(creator, { botToken: BOT_TOKEN });
  await prisma.botInstance.create({
    data: { characterId: character.id, status: 'OFFLINE' },
  });
  return character;
}

/**
 * Regression lock for a fleet that can never give up or ask for help.
 *
 * `this.bots.set` ran only on the success path, and incrementFailure() is a
 * no-op without a map entry — so a bot that never started successfully could
 * never accumulate a failure. consecutiveFailures stayed 0 forever, which made
 * the backoff, the give-up threshold and alertCreatorBotDown all unreachable:
 * a wedged bot retried at full speed and its creator was never told.
 */
describe('bot runner failure tracking', () => {
  it('tracks a bot whose token verification fails', async () => {
    const character = await characterWithBot();
    httpFake.onJson(/\/getMe/, { ok: false, description: 'Unauthorized' }, 401);

    await botRunner.startBot(character.id);

    const managed = tracked(character.id);
    expect(managed, 'bot was not tracked at all after a failed start').toBeDefined();
    expect(managed?.status).toBe('ERROR');
    expect(managed?.consecutiveFailures).toBe(1);
  });

  it('accumulates failures across attempts', async () => {
    const character = await characterWithBot();
    httpFake.onJson(/\/getMe/, { ok: false, description: 'Unauthorized' }, 401);

    await botRunner.startBot(character.id);
    await botRunner.startBot(character.id);
    await botRunner.startBot(character.id);

    expect(tracked(character.id)?.consecutiveFailures).toBe(3);
  });

  it('counts a failure when the webhook cannot be set', async () => {
    const character = await characterWithBot();
    httpFake.onJson(/\/getMe/, { ok: true, result: { id: 1, is_bot: true, username: 'b' } });
    httpFake.onJson(/\/setWebhook/, { ok: false, description: 'Bad webhook' }, 400);

    await botRunner.startBot(character.id);

    expect(tracked(character.id)?.consecutiveFailures).toBe(1);
    expect(tracked(character.id)?.status).toBe('ERROR');
  });

  it('clears the failure history once the bot starts', async () => {
    const character = await characterWithBot();
    httpFake.onJson(/\/getMe/, { ok: false, description: 'Unauthorized' }, 401);
    await botRunner.startBot(character.id);
    expect(tracked(character.id)?.consecutiveFailures).toBe(1);

    httpFake.reset();
    httpFake.onJson(/\/getMe/, { ok: true, result: { id: 1, is_bot: true, username: 'b' } });
    httpFake.onJson(/\/setWebhook/, { ok: true, result: true });
    await botRunner.startBot(character.id);

    expect(tracked(character.id)?.status).toBe('ONLINE');
    expect(tracked(character.id)?.consecutiveFailures).toBe(0);
  });
});
