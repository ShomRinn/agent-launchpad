import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app.js';
import { messageHandler } from '../../src/services/message-handler.service.js';
import { authHeader, makeCharacter, makeUser } from './helpers.js';

const app = createApp();
const API = '/api/v1';

type Handler = {
  handleMessageBody: (...args: unknown[]) => Promise<void>;
  handleCallbackQuery: (...args: unknown[]) => Promise<void>;
  getBotToken: (...args: unknown[]) => Promise<string | null>;
};

/**
 * A ban has to reach the surface the abuse happens on.
 *
 * It blocked Mini App login and every API call, and there were zero isBanned
 * checks in the whole message handler — so an operator pressed the platform's
 * terminal button and the abuser carried on talking to the bot. The console
 * said the account was suspended; the bot kept answering it.
 *
 * The inline-button case matters as much as the message one: callback queries
 * are dispatched before messages in handleUpdate, so a gate placed inside the
 * message path would leave every button in every bot menu open to a banned
 * account, and a message-only test would pass over that hole.
 */

let nextId = 870_000;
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
    update_id: telegramId + 500_000,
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

/** No bot token, so the refusal never tries to call Telegram. */
function silenceOutbound() {
  vi.spyOn(messageHandler as unknown as Handler, 'getBotToken').mockResolvedValue(null);
}

describe('the bot refuses a banned account', () => {
  it('never reaches the message handler', async () => {
    const creator = await makeUser();
    const character = await makeCharacter(creator);
    const telegramId = chatId();
    await makeUser({ telegramId, isBanned: true });

    silenceOutbound();
    const body = vi
      .spyOn(messageHandler as unknown as Handler, 'handleMessageBody')
      .mockResolvedValue(undefined);

    await messageHandler.handleUpdate(character.id, messageUpdate(telegramId) as never);

    expect(body).not.toHaveBeenCalled();
  });

  it('never reaches a command', async () => {
    const creator = await makeUser();
    const character = await makeCharacter(creator);
    const telegramId = chatId();
    await makeUser({ telegramId, isBanned: true });

    silenceOutbound();
    const body = vi
      .spyOn(messageHandler as unknown as Handler, 'handleMessageBody')
      .mockResolvedValue(undefined);

    await messageHandler.handleUpdate(character.id, messageUpdate(telegramId, '/energy') as never);

    expect(body).not.toHaveBeenCalled();
  });

  it('cannot drive the inline buttons', async () => {
    const creator = await makeUser();
    const character = await makeCharacter(creator);
    const telegramId = chatId();
    await makeUser({ telegramId, isBanned: true });

    silenceOutbound();
    const callback = vi
      .spyOn(messageHandler as unknown as Handler, 'handleCallbackQuery')
      .mockResolvedValue(undefined);

    await messageHandler.handleUpdate(character.id, callbackUpdate(telegramId) as never);

    expect(callback).not.toHaveBeenCalled();
  });

  it('still lets an ordinary user through', async () => {
    const creator = await makeUser();
    const character = await makeCharacter(creator);
    const telegramId = chatId();
    await makeUser({ telegramId });

    silenceOutbound();
    const body = vi
      .spyOn(messageHandler as unknown as Handler, 'handleMessageBody')
      .mockResolvedValue(undefined);

    await messageHandler.handleUpdate(character.id, messageUpdate(telegramId) as never);

    expect(body).toHaveBeenCalled();
  });

  it('takes effect on the next update after the ban is issued', async () => {
    const creator = await makeUser();
    const character = await makeCharacter(creator);
    const telegramId = chatId();
    const chatter = await makeUser({ telegramId });
    const operator = await makeUser({ telegramId: 900_001 });

    silenceOutbound();
    const body = vi
      .spyOn(messageHandler as unknown as Handler, 'handleMessageBody')
      .mockResolvedValue(undefined);

    await messageHandler.handleUpdate(character.id, messageUpdate(telegramId) as never);
    expect(body).toHaveBeenCalledTimes(1);

    const banned = await request(app)
      .post(`${API}/admin/users/${chatter.id}/ban`)
      .set('Authorization', await authHeader(operator))
      .send({ reason: 'harassment' });
    expect(banned.status).toBe(200);

    // Reads through the same Redis-backed lookup the ban had to invalidate.
    await messageHandler.handleUpdate(character.id, {
      ...messageUpdate(telegramId),
      update_id: telegramId + 900_000,
    } as never);

    expect(body).toHaveBeenCalledTimes(1);
  });
});
