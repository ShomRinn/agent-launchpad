import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { prisma } from '../../src/utils/db.js';
import { authHeader, makeCharacter, makeUser } from './helpers.js';

const app = createApp();
const API = '/api/v1';

/**
 * Resolving a report used to stamp the report and stop there.
 *
 * Pressing "Ban user" in the operator console produced a report labelled
 * USER_BANNED, removed the card from the queue, and left the user unbanned and
 * their character still serving traffic. The audit trail asserted an action
 * that had not happened — worse than having no button, because it looks handled.
 *
 * Found by pressing the button in a real browser. Nothing in the type system,
 * the linter or the existing tests could see it: every layer was individually
 * correct, and the endpoint returned 200.
 */

const ADMIN_TELEGRAM_ID = 900_001;

async function reportedCharacter() {
  const creator = await makeUser({ isCreator: true });
  const character = await makeCharacter(creator);
  const reporter = await makeUser();
  const report = await prisma.report.create({
    data: { reporterId: reporter.id, characterId: character.id, reason: 'spam' },
  });
  return { creator, character, report };
}

/** telegramId is unique, so the operator is created once per test. */
async function asOperator() {
  const admin = await makeUser({ telegramId: ADMIN_TELEGRAM_ID });
  const auth = await authHeader(admin);
  return {
    admin,
    resolve: (reportId: string, action: string, note?: string) =>
      request(app)
        .post(`${API}/admin/reports/${reportId}/resolve`)
        .set('Authorization', auth)
        .send({ action, note }),
  };
}

describe('report resolutions are carried out', () => {
  it('bans the creator and pauses the character on USER_BANNED', async () => {
    const { creator, character, report } = await reportedCharacter();

    const { resolve } = await asOperator();
    const res = await resolve(report.id, 'USER_BANNED', 'repeated spam');
    expect(res.status).toBe(200);

    const bannedUser = await prisma.user.findUniqueOrThrow({ where: { id: creator.id } });
    expect(bannedUser.isBanned).toBe(true);
    expect(bannedUser.banReason).toBe('repeated spam');

    // A banned creator whose character is still PUBLISHED keeps serving users.
    const after = await prisma.character.findUniqueOrThrow({ where: { id: character.id } });
    expect(after.status).toBe('PAUSED');
  });

  it('holds the character in review on CHARACTER_SUSPENDED, without banning anyone', async () => {
    const { creator, character, report } = await reportedCharacter();

    const { resolve } = await asOperator();
    expect((await resolve(report.id, 'CHARACTER_SUSPENDED')).status).toBe(200);

    // IN_REVIEW rather than PAUSED: PAUSED is on the publish allowlist, so the
    // creator lifted the suspension in one call.
    const after = await prisma.character.findUniqueOrThrow({ where: { id: character.id } });
    expect(after.status).toBe('IN_REVIEW');
    expect(after.reviewReason).toBe('OPERATOR_SUSPENSION');
    expect((await prisma.user.findUniqueOrThrow({ where: { id: creator.id } })).isBanned).toBe(false);
  });

  it('takes the character out of the catalog on CONTENT_REMOVED', async () => {
    const { creator, character, report } = await reportedCharacter();

    const { resolve } = await asOperator();
    expect((await resolve(report.id, 'CONTENT_REMOVED')).status).toBe(200);

    expect((await prisma.character.findUniqueOrThrow({ where: { id: character.id } })).status).toBe('REJECTED');
    expect((await prisma.user.findUniqueOrThrow({ where: { id: creator.id } })).isBanned).toBe(false);
  });

  it('changes nothing but the report on DISMISSED', async () => {
    const { creator, character, report } = await reportedCharacter();

    const { resolve } = await asOperator();
    const res = await resolve(report.id, 'DISMISSED', 'looked fine');
    expect(res.status).toBe(200);

    expect((await prisma.character.findUniqueOrThrow({ where: { id: character.id } })).status).toBe('PUBLISHED');
    expect((await prisma.user.findUniqueOrThrow({ where: { id: creator.id } })).isBanned).toBe(false);

    const stored = await prisma.report.findUniqueOrThrow({ where: { id: report.id } });
    expect(stored.status).toBe('RESOLVED');
    expect(stored.resolution).toBe('DISMISSED');
    expect(stored.resolutionNote).toBe('looked fine');
  });

  it('records who resolved it, and what was done, in the audit log', async () => {
    const { creator, report } = await reportedCharacter();

    const { admin, resolve } = await asOperator();
    await resolve(report.id, 'USER_BANNED', 'repeated spam');

    const entries = await prisma.auditLog.findMany({
      where: { entityId: creator.id, action: 'BAN_USER' },
    });
    expect(entries).toHaveLength(1);
    expect(entries[0]!.userId).toBe(admin.id);
    expect((entries[0]!.newValue as { reportId: string }).reportId).toBe(report.id);
  });

  it('refuses to resolve the same report twice', async () => {
    const { creator, report } = await reportedCharacter();

    const { resolve } = await asOperator();
    expect((await resolve(report.id, 'USER_BANNED')).status).toBe(200);

    // An operator unbans, then someone re-resolves the closed report: without
    // the guard the ban silently comes back.
    await prisma.user.update({ where: { id: creator.id }, data: { isBanned: false } });

    const second = await resolve(report.id, 'USER_BANNED');
    expect(second.status).toBe(409);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: creator.id } })).isBanned).toBe(false);
  });

  it('refuses to ban an operator, so one click cannot lock everyone out', async () => {
    const operator = await makeUser({ telegramId: ADMIN_TELEGRAM_ID, isCreator: true });
    const character = await makeCharacter(operator);
    const reporter = await makeUser();
    const report = await prisma.report.create({
      data: { reporterId: reporter.id, characterId: character.id, reason: 'spam' },
    });

    const res = await request(app)
      .post(`${API}/admin/reports/${report.id}/resolve`)
      .set('Authorization', await authHeader(operator))
      .send({ action: 'USER_BANNED' });

    expect(res.status).toBe(403);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: operator.id } })).isBanned).toBe(false);
    // The report stays open rather than being closed on a refused action.
    expect((await prisma.report.findUniqueOrThrow({ where: { id: report.id } })).status).toBe('PENDING');
  });

  it('puts a brigaded character back online when the last report is dismissed', async () => {
    const creator = await makeUser({ isCreator: true });
    const character = await makeCharacter(creator);

    // Through the real report endpoint, so the threshold promotion actually
    // runs and stamps the reason it depends on.
    const reports = [];
    for (let i = 0; i < 3; i += 1) {
      const reporter = await makeUser();
      await request(app)
        .post(`${API}/characters/${character.id}/report`)
        .set('Authorization', await authHeader(reporter))
        .send({ category: 'spam', description: `report ${i}` });
    }
    reports.push(...(await prisma.report.findMany({ where: { characterId: character.id } })));
    expect(reports).toHaveLength(3);

    const held = await prisma.character.findUniqueOrThrow({ where: { id: character.id } });
    expect(held.status).toBe('IN_REVIEW');
    expect(held.reviewReason).toBe('REPORT_THRESHOLD');

    const { resolve } = await asOperator();
    for (const r of reports) {
      expect((await resolve(r.id, 'DISMISSED')).status).toBe(200);
    }

    const after = await prisma.character.findUniqueOrThrow({ where: { id: character.id } });
    expect(after.status).toBe('PUBLISHED');
    expect(after.reviewReason).toBeNull();
  });

  it('leaves it dark while any report is still pending', async () => {
    const creator = await makeUser({ isCreator: true });
    const character = await makeCharacter(creator);

    for (let i = 0; i < 3; i += 1) {
      const reporter = await makeUser();
      await request(app)
        .post(`${API}/characters/${character.id}/report`)
        .set('Authorization', await authHeader(reporter))
        .send({ category: 'spam', description: `report ${i}` });
    }
    const reports = await prisma.report.findMany({ where: { characterId: character.id } });

    const { resolve } = await asOperator();
    await resolve(reports[0]!.id, 'DISMISSED');
    await resolve(reports[1]!.id, 'DISMISSED');

    expect((await prisma.character.findUniqueOrThrow({ where: { id: character.id } })).status).toBe(
      'IN_REVIEW',
    );
  });

  it('never publishes a character that was never live', async () => {
    const creator = await makeUser({ isCreator: true });
    const character = await makeCharacter(creator);
    // REQUIRE_CHARACTER_REVIEW is parsed once at module load and the harness
    // cannot set it, so the row that flag would produce is built directly.
    await prisma.character.update({
      where: { id: character.id },
      data: { status: 'IN_REVIEW', reviewReason: 'PUBLISH_REVIEW' },
    });

    const reporter = await makeUser();
    const report = await prisma.report.create({
      data: { reporterId: reporter.id, characterId: character.id, reason: 'spam' },
    });

    const { resolve } = await asOperator();
    expect((await resolve(report.id, 'DISMISSED')).status).toBe(200);

    const after = await prisma.character.findUniqueOrThrow({ where: { id: character.id } });
    expect(after.status).toBe('IN_REVIEW');
    expect(after.reviewReason).toBe('PUBLISH_REVIEW');
  });

  it('does not restore a character its creator rewrote while it was held', async () => {
    const creator = await makeUser({ isCreator: true });
    const character = await makeCharacter(creator);

    for (let i = 0; i < 3; i += 1) {
      const reporter = await makeUser();
      await request(app)
        .post(`${API}/characters/${character.id}/report`)
        .set('Authorization', await authHeader(reporter))
        .send({ category: 'spam', description: `report ${i}` });
    }
    expect((await prisma.character.findUniqueOrThrow({ where: { id: character.id } })).status).toBe(
      'IN_REVIEW',
    );

    // The revert-to-DRAFT guard only fires on PUBLISHED, so this edit lands
    // silently: the content that was reported is no longer the content here.
    const edited = await request(app)
      .put(`${API}/characters/${character.id}`)
      .set('Authorization', await authHeader(creator))
      .send({
        systemPrompt:
          'You are something else entirely now. This rewrite replaces the persona that ' +
          'was reported, so nobody has reviewed what this character actually says.',
      });
    expect(edited.status).toBe(200);

    const { resolve } = await asOperator();
    for (const r of await prisma.report.findMany({ where: { characterId: character.id } })) {
      await resolve(r.id, 'DISMISSED');
    }

    const after = await prisma.character.findUniqueOrThrow({ where: { id: character.id } });
    expect(after.status).toBe('IN_REVIEW');
    expect(after.reviewReason).toBeNull();
  });
});
