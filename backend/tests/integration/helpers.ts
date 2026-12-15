import { prisma } from '../../src/utils/db.js';
import { generateToken } from '../../src/utils/jwt.js';
import { sessionService } from '../../src/services/cache/session.service.js';
import { encrypt } from '../../src/utils/encryption.js';
import type { Character, User } from '@prisma/client';

let seq = 0;
const nextId = (): number => 500_000 + seq++;

export async function makeUser(
  overrides: Partial<{
    telegramId: number;
    isPlus: boolean;
    isCreator: boolean;
    isBanned: boolean;
    restrictedContentEnabled: boolean;
    ageDeclaredAt: Date | null;
    bonusEnergy: number;
    dailyEnergyUsed: number;
  }> = {}
): Promise<User> {
  const telegramId = overrides.telegramId ?? nextId();

  return prisma.user.create({
    data: {
      telegramId: BigInt(telegramId),
      firstName: `User${telegramId}`,
      username: `user${telegramId}`,
      isPlus: overrides.isPlus ?? false,
      isCreator: overrides.isCreator ?? false,
      isBanned: overrides.isBanned ?? false,
      restrictedContentEnabled: overrides.restrictedContentEnabled ?? false,
      ageDeclaredAt: overrides.ageDeclaredAt ?? null,
      bonusEnergy: overrides.bonusEnergy ?? 0,
      dailyEnergyUsed: overrides.dailyEnergyUsed ?? 0,
    },
  });
}

export async function makeCharacter(
  creator: User,
  overrides: Partial<{
    name: string;
    botToken: string;
    status: string;
    isAgeRestricted: boolean;
    genres: string[];
    avatarUrl: string | null;
  }> = {}
): Promise<Character> {
  const name = overrides.name ?? `Character ${nextId()}`;

  return prisma.character.create({
    data: {
      creatorId: creator.id,
      name,
      tagline: 'A test character',
      description: 'A character created by the integration suite.',
      systemPrompt: 'You are a test character used only by the integration suite.',
      welcomeMessage: 'Hello from the test suite.',
      status: (overrides.status ?? 'PUBLISHED') as Character['status'],
      isAgeRestricted: overrides.isAgeRestricted ?? false,
      // makeCharacter left genres empty, which is the ONLY thing
      // validateForPublish rejects for this fixture — so a publish test would
      // 400 on validation and look like the guard under test had fired.
      genres: (overrides.genres ?? []) as Character['genres'],
      ...(overrides.avatarUrl !== undefined ? { avatarUrl: overrides.avatarUrl } : {}),
      ...(overrides.botToken ? { botToken: encrypt(overrides.botToken) } : {}),
    },
  });
}

/**
 * Bearer header for a user, minted the way the real login path mints one:
 * a live session in the store plus its opaque token in the `sessionId` claim.
 *
 * A token without a session is rejected — that is the point of C1 — so this
 * has to create one rather than just sign a payload.
 */
export async function authHeader(user: User): Promise<string> {
  const { token } = await sessionService.createSession({
    userId: user.id,
    telegramId: user.telegramId.toString(),
    firstName: user.firstName,
    isPlus: user.isPlus,
    isCreator: user.isCreator,
    ...(user.username ? { username: user.username } : {}),
  });

  return `Bearer ${generateToken({
    userId: user.id,
    telegramId: user.telegramId.toString(),
    sessionId: token,
  })}`;
}

/** Current daily + bonus energy straight from the row, bypassing any cache. */
export async function readEnergy(userId: string): Promise<{ dailyUsed: number; bonus: number }> {
  const row = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: { dailyEnergyUsed: true, bonusEnergy: true },
  });
  return { dailyUsed: row.dailyEnergyUsed, bonus: row.bonusEnergy };
}
