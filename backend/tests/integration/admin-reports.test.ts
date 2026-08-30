import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { prisma } from '../../src/utils/db.js';
import { authHeader, makeCharacter, makeUser } from './helpers.js';

const app = createApp();
const API = '/api/v1';

async function admin(): Promise<string> {
  // ADMIN_TELEGRAM_IDS=900001 in the integration env.
  return authHeader(await makeUser({ telegramId: 900_001 }));
}

async function fileReport(reporterId: string, characterId: string, detail: string) {
  return prisma.report.create({
    data: { reporterId, characterId, reason: 'other', detail },
  });
}

/**
 * Regression locks for the admin report surface.
 *
 * The "pending" filter used `{ path: ['resolved'], equals: undefined }` —
 * Prisma drops `equals: undefined`, so it was a no-op and returned resolved
 * reports too.
 *
 * Resolve was worse: `update({ where: { id } })` with a whole new newValue and
 * no `action: 'REPORT'` scoping. Any audit-log row could be overwritten by id,
 * including the ban and suspend records this same router writes, and the
 * replacement destroyed the report's own content — the evidence that anything
 * was acted on.
 */
describe('admin reports', () => {
  it('resolving keeps the original report content', async () => {
    const auth = await admin();
    const reporter = await makeUser();
    const creator = await makeUser();
    const character = await makeCharacter(creator);
    const report = await fileReport(reporter.id, character.id, 'impersonation');

    const res = await request(app)
      .post(`${API}/admin/reports/${report.id}/resolve`)
      .set('Authorization', auth)
      .send({ action: 'CONTENT_REMOVED', note: 'removed' });

    expect(res.status).toBe(200);

    const after = await prisma.report.findUniqueOrThrow({ where: { id: report.id } });

    // The reporter's own words survive being resolved.
    expect(after.detail).toBe('impersonation');
    expect(after.status).toBe('RESOLVED');
    expect(after.resolution).toBe('CONTENT_REMOVED');
    expect(after.resolvedById).not.toBeNull();
  });

  it('cannot be used to overwrite a non-report audit row', async () => {
    const auth = await admin();
    const actor = await makeUser();

    // Reports no longer share a table with audit rows at all, so an audit id
    // simply is not a report id.
    const banRecord = await prisma.auditLog.create({
      data: {
        userId: actor.id,
        action: 'BAN_USER',
        entityType: 'User',
        entityId: actor.id,
        newValue: { reason: 'spam', bannedBy: 'admin' },
      },
    });

    const res = await request(app)
      .post(`${API}/admin/reports/${banRecord.id}/resolve`)
      .set('Authorization', auth)
      .send({ action: 'DISMISSED' });

    expect(res.status).toBe(404);

    const after = await prisma.auditLog.findUniqueOrThrow({ where: { id: banRecord.id } });
    expect(after.newValue).toEqual({ reason: 'spam', bannedBy: 'admin' });
  });

  it('the pending filter excludes resolved reports', async () => {
    const auth = await admin();
    const reporter = await makeUser();
    const creator = await makeUser();
    const character = await makeCharacter(creator);

    const open = await fileReport(reporter.id, character.id, 'still open');
    const closed = await fileReport(reporter.id, character.id, 'already handled');

    await request(app)
      .post(`${API}/admin/reports/${closed.id}/resolve`)
      .set('Authorization', auth)
      .send({ action: 'DISMISSED' });

    const res = await request(app)
      .get(`${API}/admin/reports?status=pending`)
      .set('Authorization', auth);

    expect(res.status).toBe(200);
    const ids = (res.body.data.reports as Array<{ id: string }>).map((r) => r.id);

    expect(ids).toContain(open.id);
    expect(ids).not.toContain(closed.id);
  });

  it('rejects an unknown resolution action', async () => {
    const auth = await admin();
    const reporter = await makeUser();
    const creator = await makeUser();
    const character = await makeCharacter(creator);
    const report = await fileReport(reporter.id, character.id, 'spam');

    const res = await request(app)
      .post(`${API}/admin/reports/${report.id}/resolve`)
      .set('Authorization', auth)
      .send({ action: 'delete_everything' });

    expect(res.status).toBe(400);
  });

  it('names the creator the ban button would hit', async () => {
    const auth = await admin();
    const reporter = await makeUser();
    const creator = await makeUser();
    const character = await makeCharacter(creator);
    await fileReport(reporter.id, character.id, 'impersonation');

    const res = await request(app)
      .get(`${API}/admin/reports?status=pending`)
      .set('Authorization', auth);

    expect(res.status).toBe(200);
    const listed = (res.body.data.reports as Array<{ character: { id: string; creator?: { username: string | null } } }>)
      .find((r) => r.character.id === character.id);

    // The USER_BANNED resolution bans the character's creator, so the payload
    // the card renders from has to carry them.
    expect(listed?.character.creator?.username).toBe(creator.username);
  });

  it('rejects an over-long ban reason', async () => {
    const auth = await admin();
    const target = await makeUser();

    const res = await request(app)
      .post(`${API}/admin/users/${target.id}/ban`)
      .set('Authorization', auth)
      .send({ reason: 'x'.repeat(5000) });

    expect(res.status).toBe(400);
  });
});
