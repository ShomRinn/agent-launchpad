import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { prisma } from '../../src/utils/db.js';
import { authHeader, makeCharacter, makeUser } from './helpers.js';

const app = createApp();
const API = '/api/v1';

/**
 * An operator has to be able to read what they are approving.
 *
 * Approve is the console's only publishing action and it validates nothing.
 * The queue card carried a name, a tagline, a creator and an 18+ flag, and
 * there was no route anywhere that would serve a queued character's prompt to
 * anyone but its owner — so an adult persona was approved off a one-line
 * summary written by the person asking for approval.
 */

const ADMIN_TELEGRAM_ID = 900_001;

describe('reading a character for review', () => {
  it('serves an operator the prompt the character will actually run', async () => {
    const creator = await makeUser({ isCreator: true });
    const character = await makeCharacter(creator);
    await prisma.character.update({
      where: { id: character.id },
      data: { status: 'IN_REVIEW', reviewReason: 'PUBLISH_REVIEW' },
    });

    const operator = await makeUser({ telegramId: ADMIN_TELEGRAM_ID });
    const res = await request(app)
      .get(`${API}/admin/characters/${character.id}`)
      .set('Authorization', await authHeader(operator));

    expect(res.status).toBe(200);
    expect(res.body.data.character.systemPrompt).toBe(character.systemPrompt);
    expect(res.body.data.character.welcomeMessage).toBe(character.welcomeMessage);
    expect(res.body.data.character.reviewReason).toBe('PUBLISH_REVIEW');
    expect(res.body.data.character.pendingReports).toBe(0);
    expect(res.body.data.character.creator.username).toBe(creator.username);
  });

  it('counts the reports still open against it', async () => {
    const creator = await makeUser({ isCreator: true });
    const character = await makeCharacter(creator);
    const reporter = await makeUser();
    await prisma.report.create({
      data: { reporterId: reporter.id, characterId: character.id, reason: 'spam' },
    });

    const operator = await makeUser({ telegramId: ADMIN_TELEGRAM_ID });
    const res = await request(app)
      .get(`${API}/admin/characters/${character.id}`)
      .set('Authorization', await authHeader(operator));

    expect(res.body.data.character.pendingReports).toBe(1);
  });

  it('refuses a non-admin', async () => {
    const creator = await makeUser({ isCreator: true });
    const character = await makeCharacter(creator);

    // Even its own creator: this is the operator surface, and the prompt is
    // served here without the ownership gate the public route applies.
    const res = await request(app)
      .get(`${API}/admin/characters/${character.id}`)
      .set('Authorization', await authHeader(creator));

    expect(res.status).toBe(403);
  });

  it('404s a deleted character', async () => {
    const creator = await makeUser({ isCreator: true });
    const character = await makeCharacter(creator);
    await prisma.character.update({ where: { id: character.id }, data: { status: 'DELETED' } });

    const operator = await makeUser({ telegramId: ADMIN_TELEGRAM_ID });
    const res = await request(app)
      .get(`${API}/admin/characters/${character.id}`)
      .set('Authorization', await authHeader(operator));

    expect(res.status).toBe(404);
  });

  it('404s a character that does not exist', async () => {
    const operator = await makeUser({ telegramId: ADMIN_TELEGRAM_ID });
    const res = await request(app)
      .get(`${API}/admin/characters/no-such-id`)
      .set('Authorization', await authHeader(operator));

    expect(res.status).toBe(404);
  });

  it('leaves the moderation queue reachable', async () => {
    // Express matches in registration order. A /characters/:id route above the
    // queue handler makes /admin/characters/queue resolve with id='queue', and
    // the queue tab goes permanently empty.
    const operator = await makeUser({ telegramId: ADMIN_TELEGRAM_ID });
    const res = await request(app)
      .get(`${API}/admin/characters/queue`)
      .set('Authorization', await authHeader(operator));

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.data.characters)).toBe(true);
  });
});
