import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { prisma } from '../../src/utils/db.js';
import { authHeader, makeCharacter, makeUser } from './helpers.js';

const app = createApp();
const API = '/api/v1';

/**
 * An operator suspension the creator can lift is not a suspension.
 *
 * Both suspension paths set PAUSED, and PAUSED is on the publish allowlist. So
 * with review not required — the default configuration, and therefore the
 * exploitable one — the creator called /publish once and the character was
 * live again, while the report sat closed, the operator was never told, and
 * the audit log went on saying SUSPEND_CHARACTER.
 *
 * IN_REVIEW is off the allowlist, equally dark to the bot, and already has a
 * lift path an operator can see: it is what the queue tab renders.
 */

const ADMIN_TELEGRAM_ID = 900_001;

/**
 * A character that actually passes publish validation.
 *
 * makeCharacter leaves genres empty, which fails validateForPublish — so a
 * publish attempt returns 400 whatever the status is, and a test asserting
 * only the status code would pass without the fix under test. Every publish
 * assertion below also checks WHICH guard produced the 400.
 */
async function published() {
  const creator = await makeUser({ isCreator: true });
  const character = await makeCharacter(creator);
  await prisma.character.update({
    where: { id: character.id },
    data: { genres: ['ADVENTURE'] },
  });
  return { creator, character };
}

describe('an operator suspension holds', () => {
  it('a creator cannot republish a character an operator suspended', async () => {
    const { creator, character } = await published();
    const operator = await makeUser({ telegramId: ADMIN_TELEGRAM_ID });

    const suspended = await request(app)
      .post(`${API}/admin/characters/${character.id}/suspend`)
      .set('Authorization', await authHeader(operator))
      .send({ reason: 'impersonation, pending legal review' });
    expect(suspended.status).toBe(200);

    const republish = await request(app)
      .post(`${API}/characters/${character.id}/publish`)
      .set('Authorization', await authHeader(creator))
      .send();

    expect(republish.status).toBe(400);
    // The status guard, not a validation failure — otherwise this test passes
    // with or without the fix.
    expect(republish.body.error.message).toContain('IN_REVIEW');
    const after = await prisma.character.findUniqueOrThrow({ where: { id: character.id } });
    expect(after.status).toBe('IN_REVIEW');
    expect(after.reviewReason).toBe('OPERATOR_SUSPENSION');
  });

  it('a creator can still republish a character they paused themselves', async () => {
    const { creator, character } = await published();
    const auth = await authHeader(creator);

    const unpublished = await request(app)
      .post(`${API}/characters/${character.id}/unpublish`)
      .set('Authorization', auth)
      .send();
    expect(unpublished.status).toBe(200);

    const republish = await request(app)
      .post(`${API}/characters/${character.id}/publish`)
      .set('Authorization', auth)
      .send();

    // The fix must not over-block: a creator pausing their own character is
    // ordinary, and PAUSED stays publishable.
    expect(republish.status).toBe(200);
    expect((await prisma.character.findUniqueOrThrow({ where: { id: character.id } })).status).toBe(
      'PUBLISHED',
    );
  });

  it('dismissing a report does not undo an operator suspension', async () => {
    const { character } = await published();
    const operator = await makeUser({ telegramId: ADMIN_TELEGRAM_ID });
    const auth = await authHeader(operator);

    await request(app)
      .post(`${API}/admin/characters/${character.id}/suspend`)
      .set('Authorization', auth)
      .send({ reason: 'legal' });

    const reporter = await makeUser();
    const report = await prisma.report.create({
      data: { reporterId: reporter.id, characterId: character.id, reason: 'spam' },
    });

    await request(app)
      .post(`${API}/admin/reports/${report.id}/resolve`)
      .set('Authorization', auth)
      .send({ action: 'DISMISSED' });

    // An operator judgement is lifted only by an operator judgement.
    const after = await prisma.character.findUniqueOrThrow({ where: { id: character.id } });
    expect(after.status).toBe('IN_REVIEW');
    expect(after.reviewReason).toBe('OPERATOR_SUSPENSION');
  });

  it('a ban still leaves the reported character paused, not in the queue', async () => {
    const { character } = await published();
    const operator = await makeUser({ telegramId: ADMIN_TELEGRAM_ID });
    const reporter = await makeUser();
    const report = await prisma.report.create({
      data: { reporterId: reporter.id, characterId: character.id, reason: 'spam' },
    });

    await request(app)
      .post(`${API}/admin/reports/${report.id}/resolve`)
      .set('Authorization', await authHeader(operator))
      .send({ action: 'USER_BANNED', reason: 'repeat offender' });

    // Deliberately not IN_REVIEW. A banned creator is refused before /publish,
    // so PAUSED holds — and the queue's only verbs are Approve, which would
    // republish a banned creator's reported character, and Reject.
    const after = await prisma.character.findUniqueOrThrow({ where: { id: character.id } });
    expect(after.status).toBe('PAUSED');
  });

  it('an operator can lift their own suspension through the queue', async () => {
    const { character } = await published();
    const operator = await makeUser({ telegramId: ADMIN_TELEGRAM_ID });
    const auth = await authHeader(operator);

    await request(app)
      .post(`${API}/admin/characters/${character.id}/suspend`)
      .set('Authorization', auth)
      .send({ reason: 'checking a claim' });

    const queue = await request(app)
      .get(`${API}/admin/characters/queue`)
      .set('Authorization', auth);
    expect((queue.body.data.characters as Array<{ id: string }>).map((c) => c.id)).toContain(
      character.id,
    );

    const approved = await request(app)
      .post(`${API}/admin/characters/${character.id}/approve`)
      .set('Authorization', auth)
      .send();
    expect(approved.status).toBe(200);

    const after = await prisma.character.findUniqueOrThrow({ where: { id: character.id } });
    expect(after.status).toBe('PUBLISHED');
    expect(after.reviewReason).toBeNull();
  });
});
