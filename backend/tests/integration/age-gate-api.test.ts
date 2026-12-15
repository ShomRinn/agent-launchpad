import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { prisma } from '../../src/utils/db.js';
import { authHeader, makeCharacter, makeUser } from './helpers.js';

const app = createApp();
const API = '/api/v1';

/**
 * An 18+ character's card is public; its pictures are not.
 *
 * The catalog served 18+ characters to everyone — the isAgeRestricted filter applied
 * only when a caller passed ?isAgeRestricted= explicitly, so with no parameter there
 * was no filter at all. Nothing else was gated either.
 *
 * The card stays visible on purpose: name, tagline, rating, the 18+ badge.
 * What an ungated caller does not get is the imagery, because blurring in CSS
 * leaves the real URL in the response for anyone who opens devtools.
 */

async function restrictedCharacter() {
  const creator = await makeUser({ isCreator: true });
  const character = await makeCharacter(creator, {
    isAgeRestricted: true,
    genres: ['ROMANCE'],
    avatarUrl: 'https://cdn.test/restricted-avatar.png',
  });
  await prisma.character.update({
    where: { id: character.id },
    data: { thumbnailUrl: 'https://cdn.test/restricted-thumb.png' },
  });
  return { creator, character };
}

const declared = () => makeUser({ restrictedContentEnabled: true, ageDeclaredAt: new Date() });

describe('18+ imagery behind the age declaration', () => {
  it('lists the card but withholds the picture from an undeclared user', async () => {
    const { character } = await restrictedCharacter();
    const viewer = await makeUser();

    const res = await request(app)
      .get(`${API}/characters?limit=50`)
      .set('Authorization', await authHeader(viewer));

    expect(res.status).toBe(200);
    const row = (res.body.data as Array<{ id: string; avatarUrl: string | null; restrictedLocked: boolean }>)
      .find((c) => c.id === character.id);

    // Visible…
    expect(row).toBeDefined();
    // …but with nothing to un-blur.
    expect(row!.avatarUrl).toBeNull();
    expect(row!.restrictedLocked).toBe(true);
  });

  it('gives the picture to a user who answered yes', async () => {
    const { character } = await restrictedCharacter();
    const viewer = await declared();

    const res = await request(app)
      .get(`${API}/characters?limit=50`)
      .set('Authorization', await authHeader(viewer));

    const row = (res.body.data as Array<{ id: string; avatarUrl: string | null; restrictedLocked: boolean }>)
      .find((c) => c.id === character.id);
    expect(row!.avatarUrl).toBe('https://cdn.test/restricted-avatar.png');
    expect(row!.restrictedLocked).toBe(false);
  });

  it('withholds it from a user whose flag is set but who never declared', async () => {
    // The old self-serve toggle could set this flag with nothing behind it, so
    // the flag alone must not be enough.
    const { character } = await restrictedCharacter();
    const viewer = await makeUser({ restrictedContentEnabled: true, ageDeclaredAt: null });

    const res = await request(app)
      .get(`${API}/characters?limit=50`)
      .set('Authorization', await authHeader(viewer));

    const row = (res.body.data as Array<{ id: string; avatarUrl: string | null }>)
      .find((c) => c.id === character.id);
    expect(row!.avatarUrl).toBeNull();
  });

  it('withholds it from a user who answered no', async () => {
    const { character } = await restrictedCharacter();
    const viewer = await makeUser({ restrictedContentEnabled: false, ageDeclaredAt: new Date() });

    const res = await request(app)
      .get(`${API}/characters?limit=50`)
      .set('Authorization', await authHeader(viewer));

    const row = (res.body.data as Array<{ id: string; avatarUrl: string | null }>)
      .find((c) => c.id === character.id);
    expect(row!.avatarUrl).toBeNull();
  });

  it('withholds it from an anonymous caller', async () => {
    const { character } = await restrictedCharacter();

    // optionalAuth leaves req.user undefined, and the listing was unfiltered.
    const res = await request(app).get(`${API}/characters?limit=50`);

    const row = (res.body.data as Array<{ id: string; avatarUrl: string | null }>)
      .find((c) => c.id === character.id);
    expect(row!.avatarUrl).toBeNull();
  });

  it('cannot be re-opened with ?isAgeRestricted=true', async () => {
    const { character } = await restrictedCharacter();
    const viewer = await makeUser();

    const res = await request(app)
      .get(`${API}/characters?limit=50&isAgeRestricted=true`)
      .set('Authorization', await authHeader(viewer));

    const row = (res.body.data as Array<{ id: string; avatarUrl: string | null }>)
      .find((c) => c.id === character.id);
    expect(row?.avatarUrl ?? null).toBeNull();
  });

  it('leaves a SFW character untouched', async () => {
    const creator = await makeUser({ isCreator: true });
    const character = await makeCharacter(creator, {
      genres: ['ADVENTURE'],
      avatarUrl: 'https://cdn.test/sfw.png',
    });
    const viewer = await makeUser();

    const res = await request(app)
      .get(`${API}/characters?limit=50`)
      .set('Authorization', await authHeader(viewer));

    const row = (res.body.data as Array<{ id: string; avatarUrl: string | null; restrictedLocked: boolean }>)
      .find((c) => c.id === character.id);
    expect(row!.avatarUrl).toBe('https://cdn.test/sfw.png');
    expect(row!.restrictedLocked).toBe(false);
  });

  it('keeps the detail page reachable, without the picture', async () => {
    const { character } = await restrictedCharacter();
    const viewer = await makeUser();

    const res = await request(app)
      .get(`${API}/characters/${character.id}`)
      .set('Authorization', await authHeader(viewer));

    // 200, not 404: a shared link should land on the age question, not a dead
    // end. What is withheld is the imagery.
    expect(res.status).toBe(200);
    expect(res.body.data.character.avatarUrl).toBeNull();
    expect(res.body.data.character.thumbnailUrl).toBeNull();
    expect(res.body.data.character.restrictedLocked).toBe(true);
    expect(res.body.data.character.name).toBe(character.name);
  });

  it('shows the creator their own 18+ character in full', async () => {
    const { creator, character } = await restrictedCharacter();

    const res = await request(app)
      .get(`${API}/characters/${character.id}`)
      .set('Authorization', await authHeader(creator));

    expect(res.body.data.character.avatarUrl).toBe('https://cdn.test/restricted-avatar.png');
    expect(res.body.data.character.restrictedLocked).toBe(false);
  });

  it('withholds it in the favourites list', async () => {
    const { character } = await restrictedCharacter();
    const viewer = await makeUser();
    await prisma.favorite.create({ data: { userId: viewer.id, characterId: character.id } });

    const res = await request(app)
      .get(`${API}/users/me/favorites`)
      .set('Authorization', await authHeader(viewer));

    const row = (res.body.data as Array<{ id: string; avatarUrl: string | null; restrictedLocked: boolean }>)
      .find((c) => c.id === character.id);
    expect(row!.avatarUrl).toBeNull();
    expect(row!.restrictedLocked).toBe(true);
  });
});
