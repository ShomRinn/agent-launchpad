import { describe, expect, it, vi } from 'vitest';
import { prisma } from '../../src/utils/db.js';
import { messageHandler } from '../../src/services/message-handler.service.js';
import { makeCharacter, makeUser } from './helpers.js';

type Handler = {
  handleMessageBody: (...args: unknown[]) => Promise<void>;
  handleCallbackQuery: (...args: unknown[]) => Promise<void>;
  getBotToken: (...args: unknown[]) => Promise<string | null>;
};

/**
 * The bot is the surface a user reaches without ever opening the Mini App.
 *
 * A deep link goes straight to a conversation, so the interstitial in the app
 * cannot be what enforces anything. There was no read of ageDeclaredAt or
 * restrictedContentEnabled anywhere in the message handler — its only isAgeRestricted reads were
 * the spoiler flag and the 18+ model routing, both of which assume the
 * conversation is already happening.
 *
 * These drive handleUpdate directly rather than the webhook route: that route
 * ACKs and then calls handleUpdate WITHOUT awaiting, so a "the spy was never
 * called" assertion against it races the dispatch and can pass for the wrong
 * reason.
 */

let nextId = 880_000;
const chatId = () => (nextId += 1);

function messageUpdate(telegramId: number, text = 'hi') {
  return {
    update_id: telegramId,
    message: {
      message_id: telegramId,
      date: Math.floor(Date.now() / 1000),
      chat: { id: telegramId, type: 'private' },
      from: { id: telegramId, is_bot: false, first_name: 'Chatter' },
      text,
    },
  };
}

function callbackUpdate(telegramId: number, data = 'refresh_energy') {
  return {
    update_id: telegramId + 400_000,
    callback_query: {
      id: `cb_${telegramId}`,
      from: { id: telegramId, is_bot: false, first_name: 'Chatter' },
      data,
      message: {
        message_id: telegramId,
        date: Math.floor(Date.now() / 1000),
        chat: { id: telegramId, type: 'private' },
      },
    },
  };
}

function silenceOutbound() {
  vi.spyOn(messageHandler as unknown as Handler, 'getBotToken').mockResolvedValue(null);
}

async function restrictedCharacter() {
  const creator = await makeUser({ isCreator: true });
  return makeCharacter(creator, { isAgeRestricted: true, genres: ['ROMANCE'] });
}

describe('the bot refuses an 18+ conversation until the age question is answered', () => {
  it('never reaches the message handler', async () => {
    const character = await restrictedCharacter();
    const telegramId = chatId();
    await makeUser({ telegramId });

    silenceOutbound();
    const body = vi
      .spyOn(messageHandler as unknown as Handler, 'handleMessageBody')
      .mockResolvedValue(undefined);

    await messageHandler.handleUpdate(character.id, messageUpdate(telegramId) as never);

    expect(body).not.toHaveBeenCalled();
  });

  it('never reaches a command', async () => {
    const character = await restrictedCharacter();
    const telegramId = chatId();
    await makeUser({ telegramId });

    silenceOutbound();
    const body = vi
      .spyOn(messageHandler as unknown as Handler, 'handleMessageBody')
      .mockResolvedValue(undefined);

    await messageHandler.handleUpdate(character.id, messageUpdate(telegramId, '/start') as never);

    expect(body).not.toHaveBeenCalled();
  });

  it('never reaches an inline button', async () => {
    const character = await restrictedCharacter();
    const telegramId = chatId();
    await makeUser({ telegramId });

    silenceOutbound();
    const callback = vi
      .spyOn(messageHandler as unknown as Handler, 'handleCallbackQuery')
      .mockResolvedValue(undefined);

    await messageHandler.handleUpdate(character.id, callbackUpdate(telegramId) as never);

    expect(callback).not.toHaveBeenCalled();
  });

  it('gates a Telegram id it has never seen, without creating a row for them', async () => {
    const character = await restrictedCharacter();
    const telegramId = chatId();

    silenceOutbound();
    const body = vi
      .spyOn(messageHandler as unknown as Handler, 'handleMessageBody')
      .mockResolvedValue(undefined);

    await messageHandler.handleUpdate(character.id, messageUpdate(telegramId) as never);

    expect(body).not.toHaveBeenCalled();
    // First contact stays first contact: the gate reads, it does not create.
    expect(await prisma.user.findFirst({ where: { telegramId: BigInt(telegramId) } })).toBeNull();
  });

  it('lets the answer to its own question through', async () => {
    const character = await restrictedCharacter();
    const telegramId = chatId();

    silenceOutbound();
    const callback = vi
      .spyOn(messageHandler as unknown as Handler, 'handleCallbackQuery')
      .mockResolvedValue(undefined);

    await messageHandler.handleUpdate(character.id, callbackUpdate(telegramId, 'age:yes') as never);

    // Otherwise the gate blocks the only control it offers, and the user is
    // stuck forever.
    expect(callback).toHaveBeenCalled();
  });

  it('lets a declared user through', async () => {
    const character = await restrictedCharacter();
    const telegramId = chatId();
    await makeUser({ telegramId, restrictedContentEnabled: true, ageDeclaredAt: new Date() });

    silenceOutbound();
    const body = vi
      .spyOn(messageHandler as unknown as Handler, 'handleMessageBody')
      .mockResolvedValue(undefined);

    await messageHandler.handleUpdate(character.id, messageUpdate(telegramId) as never);

    expect(body).toHaveBeenCalled();
  });

  it('keeps out a user who answered no', async () => {
    const character = await restrictedCharacter();
    const telegramId = chatId();
    await makeUser({ telegramId, restrictedContentEnabled: false, ageDeclaredAt: new Date() });

    silenceOutbound();
    const body = vi
      .spyOn(messageHandler as unknown as Handler, 'handleMessageBody')
      .mockResolvedValue(undefined);

    await messageHandler.handleUpdate(character.id, messageUpdate(telegramId) as never);

    expect(body).not.toHaveBeenCalled();
  });

  it('keeps out a user carrying the old flag with no declaration behind it', async () => {
    const character = await restrictedCharacter();
    const telegramId = chatId();
    await makeUser({ telegramId, restrictedContentEnabled: true, ageDeclaredAt: null });

    silenceOutbound();
    const body = vi
      .spyOn(messageHandler as unknown as Handler, 'handleMessageBody')
      .mockResolvedValue(undefined);

    await messageHandler.handleUpdate(character.id, messageUpdate(telegramId) as never);

    expect(body).not.toHaveBeenCalled();
  });

  it('never asks anyone their age to talk to a SFW character', async () => {
    const creator = await makeUser({ isCreator: true });
    const character = await makeCharacter(creator, { genres: ['ADVENTURE'] });
    const telegramId = chatId();
    await makeUser({ telegramId });

    silenceOutbound();
    const body = vi
      .spyOn(messageHandler as unknown as Handler, 'handleMessageBody')
      .mockResolvedValue(undefined);

    await messageHandler.handleUpdate(character.id, messageUpdate(telegramId) as never);

    expect(body).toHaveBeenCalled();
  });
});
