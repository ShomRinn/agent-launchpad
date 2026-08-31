import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { prisma } from '../../src/utils/db.js';
import { authHeader, makeCharacter, makeUser } from './helpers.js';

const app = createApp();
const API = '/api/v1';

/**
 * Nothing ever assigned IN_REVIEW at runtime — publishing went straight
 * DRAFT -> PUBLISHED and only seed.ts ever set it — so the admin moderation
 * queue was empty by construction, not because everything was clean. An
 * operator console over that queue would have shown an empty screen forever.
 */
describe('moderation queue is reachable', () => {
  it('pulls a published character into review once reports pass the threshold', async () => {
    const creator = await makeUser({ isCreator: true });
    const character = await makeCharacter(creator);

    // REPORTS_BEFORE_REVIEW defaults to 3.
    for (let i = 0; i < 3; i += 1) {
      const reporter = await makeUser();
      const res = await request(app)
        .post(`${API}/characters/${character.id}/report`)
        .set('Authorization', await authHeader(reporter))
        .send({ category: 'spam', description: `report ${i}` });
      expect(res.status).toBe(200);
    }

    const after = await prisma.character.findUniqueOrThrow({ where: { id: character.id } });
    expect(after.status).toBe('IN_REVIEW');
    // Stamped so dismissing the reports can undo it. Without a reason the
    // restore cannot tell this apart from a character that was never live.
    expect(after.reviewReason).toBe('REPORT_THRESHOLD');
  });

  it('leaves a character alone below the threshold', async () => {
    const creator = await makeUser({ isCreator: true });
    const character = await makeCharacter(creator);

    const reporter = await makeUser();
    await request(app)
      .post(`${API}/characters/${character.id}/report`)
      .set('Authorization', await authHeader(reporter))
      .send({ category: 'spam' });

    const after = await prisma.character.findUniqueOrThrow({ where: { id: character.id } });
    expect(after.status).toBe('PUBLISHED');
  });

  it('surfaces queued characters to an admin', async () => {
    const creator = await makeUser({ isCreator: true });
    const character = await makeCharacter(creator);
    await prisma.character.update({ where: { id: character.id }, data: { status: 'IN_REVIEW' } });

    const admin = await makeUser({ telegramId: 900_001 });
    const res = await request(app)
      .get(`${API}/admin/characters/queue`)
      .set('Authorization', await authHeader(admin));

    expect(res.status).toBe(200);
    const listed = res.body.data.characters as Array<{
      id: string;
      reviewReason: string | null;
      pendingReports: number;
    }>;
    expect(listed.map((c) => c.id)).toContain(character.id);

    // The card has to say why a character is here and whether anything is
    // still open against it — "reported, 0 open" is the signal that an
    // automatic restore could not fire and an operator should approve.
    const queued = listed.find((c) => c.id === character.id)!;
    expect(queued).toHaveProperty('reviewReason');
    expect(queued.pendingReports).toBe(0);
  });

  it('counts open reports and pending reviews on the dashboard', async () => {
    const creator = await makeUser({ isCreator: true });
    const character = await makeCharacter(creator);
    await prisma.character.update({ where: { id: character.id }, data: { status: 'IN_REVIEW' } });

    const reporter = await makeUser();
    await prisma.report.create({
      data: { reporterId: reporter.id, characterId: character.id, reason: 'spam' },
    });

    const admin = await makeUser({ telegramId: 900_001 });
    const res = await request(app)
      .get(`${API}/admin/stats`)
      .set('Authorization', await authHeader(admin));

    expect(res.status).toBe(200);
    expect(res.body.data.pendingReviews).toBe(1);
    expect(res.body.data.totalReports).toBe(1);
  });

  it('reaches past the first page of the queue', async () => {
    const creator = await makeUser({ isCreator: true });
    const ids: string[] = [];
    for (let i = 0; i < 3; i += 1) {
      const c = await makeCharacter(creator, { name: `Queued ${i} ${Date.now()}` });
      await prisma.character.update({ where: { id: c.id }, data: { status: 'IN_REVIEW' } });
      ids.push(c.id);
    }

    const admin = await makeUser({ telegramId: 900_001 });
    const auth = await authHeader(admin);

    const first = await request(app)
      .get(`${API}/admin/characters/queue?limit=2&page=1`)
      .set('Authorization', auth);
    expect(first.status).toBe(200);
    expect(first.body.data.characters).toHaveLength(2);
    expect(first.body.data.pagination.hasMore).toBe(true);
    expect(first.body.data.pagination.total).toBe(3);

    const second = await request(app)
      .get(`${API}/admin/characters/queue?limit=2&page=2`)
      .set('Authorization', auth);
    expect(second.status).toBe(200);

    // Without a skip, page 2 returned the same first two rows forever and the
    // rest of the queue was unreachable at every layer, curl included.
    expect(second.body.data.characters).toHaveLength(1);
    expect(second.body.data.pagination.hasMore).toBe(false);

    const seen = [
      ...(first.body.data.characters as Array<{ id: string }>).map((c) => c.id),
      ...(second.body.data.characters as Array<{ id: string }>).map((c) => c.id),
    ];
    expect(new Set(seen).size).toBe(3);
    for (const id of ids) expect(seen).toContain(id);
  });
});
