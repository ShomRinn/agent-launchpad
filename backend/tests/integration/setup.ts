import { afterAll, beforeAll, beforeEach } from 'vitest';
import { prisma } from '../../src/utils/db.js';
import { redis } from '../../src/utils/redis.js';
import { httpFake } from '../fakes/http.js';
// Importing the app applies its BigInt JSON patch (Prisma returns BigInt for
// telegramId, and outbound Telegram payloads are JSON.stringify'd).
import '../../src/app.js';

/**
 * Tables cleared between tests, children before parents. Truncate with CASCADE
 * would work too, but naming them keeps the failure loud if the schema grows a
 * table nobody thought about.
 */
const TABLES = [
  'reports',
  'creator_earnings',
  'star_transactions',
  'review_votes',
  'reviews',
  'favorites',
  'messages',
  'character_analytics_daily',
  'bot_instances',
  'user_character_energy',
  'audit_logs',
  'characters',
  'users',
];

beforeAll(async () => {
  // Outbound HTTP stays faked even here — an integration test must not reach
  // Telegram, OpenRouter, Replicate or ElevenLabs for real.
  httpFake.install();

  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch (error) {
    throw new Error(
      'Integration tests need a live database.\n' +
        '  docker compose up -d postgres redis\n' +
        '  pnpm test:integration:setup\n' +
        `Original error: ${(error as Error).message}`
    );
  }

  await redis.ping();
});

beforeEach(async () => {
  httpFake.reset();
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${TABLES.map((t) => `"${t}"`).join(', ')} CASCADE`);
  await redis.flushdb();
});

afterAll(async () => {
  await prisma.$disconnect();
  redis.disconnect();
});
