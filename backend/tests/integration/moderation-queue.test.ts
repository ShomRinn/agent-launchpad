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
    expect((res.body.data.characters as Array<{ id: string }>).map((c) => c.id)).toContain(character.id);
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
});
