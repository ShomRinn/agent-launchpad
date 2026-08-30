import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { prisma } from '../../src/utils/db.js';
import { characterWebhookSecret, mainBotWebhookSecret } from '../../src/utils/webhook-secret.js';
import { signInitData } from '../helpers/initdata.js';
import { authHeader, makeCharacter, makeUser, readEnergy } from './helpers.js';

const app = createApp();
const API = '/api/v1';

const PLATFORM_TOKEN = '111111:TEST-MAIN-BOT-TOKEN';
const CREATOR_BOT_TOKEN = '999999:A-BOT-TOKEN-A-CREATOR-SUPPLIED';

/**
 * These drive the real Express app against a real database. Each one is the
 * exploit as an attacker would send it — not a unit assertion about a helper.
 */

describe('character bot webhook', () => {
  it('survives a malformed secret header and keeps serving', async () => {
    const creator = await makeUser();
    const character = await makeCharacter(creator);

    for (const junk of ['x', 'a'.repeat(63), 'a'.repeat(65), 'é'.repeat(64), '']) {
      const res = await request(app)
        .post(`${API}/bots/webhook/${character.id}`)
        .set('x-telegram-bot-api-secret-token', junk)
        .send({ update_id: 1 });

      expect(res.status).toBe(401);
    }

    // The whole point: the process is still up and the next request is served.
    const health = await request(app).get('/api/health');
    expect(health.status).toBe(200);
  });

  it('rejects a missing secret header', async () => {
    const creator = await makeUser();
    const character = await makeCharacter(creator);

    const res = await request(app)
      .post(`${API}/bots/webhook/${character.id}`)
      .send({ update_id: 1 });

    expect(res.status).toBe(401);
  });

  it('accepts the real secret', async () => {
    const creator = await makeUser();
    const character = await makeCharacter(creator);

    const res = await request(app)
      .post(`${API}/bots/webhook/${character.id}`)
      .set('x-telegram-bot-api-secret-token', characterWebhookSecret(character.id))
      .send({ update_id: 1 });

    expect(res.status).toBe(200);
  });

  it('rejects one character secret used on another character', async () => {
    const creator = await makeUser();
    const a = await makeCharacter(creator, { name: 'A' });
    const b = await makeCharacter(creator, { name: 'B' });

    const res = await request(app)
      .post(`${API}/bots/webhook/${b.id}`)
      .set('x-telegram-bot-api-secret-token', characterWebhookSecret(a.id))
      .send({ update_id: 1 });

    expect(res.status).toBe(401);
  });
});

describe('login', () => {
  it('accepts initData signed by the platform bot', async () => {
    const telegramId = 700_001;

    const res = await request(app)
      .post(`${API}/auth/login`)
      .send({
        initData: signInitData(PLATFORM_TOKEN, {
          user: { id: telegramId, first_name: 'Real', username: 'real' },
        }),
      });

    expect(res.status).toBe(200);
    expect(res.body.data.user.telegramId).toBe(String(telegramId));
  });

  it('refuses initData signed by a creator-supplied bot token', async () => {
    // The exploit: a creator registers a bot, then signs initData naming
    // someone else's Telegram id with the token they control.
    const victim = await makeUser({ telegramId: 700_002 });
    const creator = await makeUser();
    await makeCharacter(creator, { botToken: CREATOR_BOT_TOKEN });

    const res = await request(app)
      .post(`${API}/auth/login`)
      .send({
        initData: signInitData(CREATOR_BOT_TOKEN, {
          user: { id: Number(victim.telegramId), first_name: 'Victim' },
        }),
      });

    expect(res.status).toBe(401);
  });

  it('refuses even when the forged identity is an admin', async () => {
    // ADMIN_TELEGRAM_IDS=900001 in the integration env.
    await makeUser({ telegramId: 900_001 });
    const creator = await makeUser();
    await makeCharacter(creator, { botToken: CREATOR_BOT_TOKEN });

    const res = await request(app)
      .post(`${API}/auth/login`)
      .send({
        initData: signInitData(CREATOR_BOT_TOKEN, {
          user: { id: 900_001, first_name: 'Admin' },
        }),
      });

    expect(res.status).toBe(401);
  });

  it('refuses a day-old initData', async () => {
    const res = await request(app)
      .post(`${API}/auth/login`)
      .send({
        initData: signInitData(PLATFORM_TOKEN, {
          user: { id: 700_003, first_name: 'Stale' },
          auth_date: Math.floor(Date.now() / 1000) - 86_400 + 60,
        }),
      });

    expect(res.status).toBe(401);
  });
});

describe('payment webhook', () => {
  const chargeId = (): string => `charge_${Math.random().toString(36).slice(2)}`;

  function successfulPayment(user: { telegramId: bigint }, overrides: Record<string, unknown> = {}) {
    return {
      update_id: 1,
      message: {
        message_id: 1,
        date: Math.floor(Date.now() / 1000),
        chat: { id: Number(user.telegramId), type: 'private' },
        from: { id: Number(user.telegramId), is_bot: false, first_name: 'Buyer' },
        successful_payment: {
          currency: 'XTR',
          total_amount: 700,
          invoice_payload: 'energy:productId=energy_large',
          telegram_payment_charge_id: chargeId(),
          provider_payment_charge_id: 'p',
          ...overrides,
        },
      },
    };
  }

  it('rejects an unsigned update even outside production', async () => {
    const user = await makeUser();

    const res = await request(app).post(`${API}/payments/webhook`).send(successfulPayment(user));

    expect(res.status).toBe(401);
    expect((await readEnergy(user.id)).bonus).toBe(0);
  });

  it('rejects a wrong secret', async () => {
    const user = await makeUser();

    const res = await request(app)
      .post(`${API}/payments/webhook`)
      .set('x-telegram-bot-api-secret-token', 'not-the-secret')
      .send(successfulPayment(user));

    expect(res.status).toBe(401);
    expect((await readEnergy(user.id)).bonus).toBe(0);
  });

  it('credits a correctly signed, correctly priced payment', async () => {
    const user = await makeUser();

    const res = await request(app)
      .post(`${API}/payments/webhook`)
      .set('x-telegram-bot-api-secret-token', mainBotWebhookSecret())
      .send(successfulPayment(user));

    expect(res.status).toBe(200);
    await expect.poll(async () => (await readEnergy(user.id)).bonus).toBe(3500);
  });

  it('does not mint 3,500 energy for one Star', async () => {
    const user = await makeUser();

    await request(app)
      .post(`${API}/payments/webhook`)
      .set('x-telegram-bot-api-secret-token', mainBotWebhookSecret())
      .send(successfulPayment(user, { total_amount: 1 }));

    await new Promise((r) => setTimeout(r, 300));
    expect((await readEnergy(user.id)).bonus).toBe(0);
    expect(await prisma.starTransaction.count({ where: { userId: user.id } })).toBe(0);
  });

  it('does not credit a payment in another currency', async () => {
    const user = await makeUser();

    await request(app)
      .post(`${API}/payments/webhook`)
      .set('x-telegram-bot-api-secret-token', mainBotWebhookSecret())
      .send(successfulPayment(user, { currency: 'USD' }));

    await new Promise((r) => setTimeout(r, 300));
    expect((await readEnergy(user.id)).bonus).toBe(0);
  });

  it('credits a repeated charge id only once', async () => {
    const user = await makeUser();
    const payment = successfulPayment(user);

    await request(app)
      .post(`${API}/payments/webhook`)
      .set('x-telegram-bot-api-secret-token', mainBotWebhookSecret())
      .send(payment);
    await expect.poll(async () => (await readEnergy(user.id)).bonus).toBe(3500);

    await request(app)
      .post(`${API}/payments/webhook`)
      .set('x-telegram-bot-api-secret-token', mainBotWebhookSecret())
      .send(payment);

    await new Promise((r) => setTimeout(r, 300));
    expect((await readEnergy(user.id)).bonus).toBe(3500);
  });
});

describe('bot lifecycle authorization', () => {
  const lifecycleRoutes = [
    ['post', 'bot/start'],
    ['post', 'bot/stop'],
    ['post', 'bot/restart'],
    ['post', 'bot/verify'],
    ['get', 'bot/status'],
  ] as const;

  it.each(lifecycleRoutes)('%s %s is refused for a non-owner', async (method, suffix) => {
    const owner = await makeUser({ isCreator: true });
    const intruder = await makeUser({ isCreator: true });
    const character = await makeCharacter(owner, { botToken: CREATOR_BOT_TOKEN });

    const res = await request(app)
      [method](`${API}/characters/${character.id}/${suffix}`)
      .set('Authorization', await authHeader(intruder));

    expect(res.status).toBe(404);
  });

  it('reports the same 404 for a non-owned character as for a missing one', async () => {
    const owner = await makeUser({ isCreator: true });
    const intruder = await makeUser({ isCreator: true });
    const character = await makeCharacter(owner);

    const notOwned = await request(app)
      .post(`${API}/characters/${character.id}/bot/stop`)
      .set('Authorization', await authHeader(intruder));
    const missing = await request(app)
      .post(`${API}/characters/clx0000000000000000000000/bot/stop`)
      .set('Authorization', await authHeader(intruder));

    expect(notOwned.status).toBe(missing.status);
    expect(notOwned.body).toEqual(missing.body);
  });

  it('lets the owner through the same route', async () => {
    const owner = await makeUser({ isCreator: true });
    const character = await makeCharacter(owner);

    const res = await request(app)
      .get(`${API}/characters/${character.id}/bot/status`)
      .set('Authorization', await authHeader(owner));

    expect(res.status).not.toBe(404);
    expect(res.status).toBeLessThan(500);
  });

  it.each(['/bots/fleet', '/bots/runner/stats'])('%s requires admin', async (route) => {
    const user = await makeUser({ isCreator: true });

    const res = await request(app).get(`${API}${route}`).set('Authorization', await authHeader(user));

    expect(res.status).toBe(403);
  });

  it('admin reaches the fleet view', async () => {
    const admin = await makeUser({ telegramId: 900_001 });

    const res = await request(app)
      .get(`${API}/bots/fleet`)
      .set('Authorization', await authHeader(admin));

    expect(res.status).toBe(200);
  });
});

describe('admin routes', () => {
  it.each(['/admin/stats', '/admin/users', '/admin/reports', '/admin/audit-log'])(
    '%s refuses a normal user',
    async (route) => {
      const user = await makeUser();

      const res = await request(app).get(`${API}${route}`).set('Authorization', await authHeader(user));

      expect(res.status).toBe(403);
    }
  );

  it('refuses an unauthenticated caller', async () => {
    const res = await request(app).get(`${API}/admin/stats`);
    expect(res.status).toBe(401);
  });
});
