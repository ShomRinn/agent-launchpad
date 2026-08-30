import fs from 'fs';
import path from 'path';
import { defineConfig, type Plugin } from 'vitest/config';

/** Same NodeNext `.js` -> `.ts` rewrite as the unit config. */
function resolveNodeNextExtensions(): Plugin {
  return {
    name: 'resolve-nodenext-js-to-ts',
    enforce: 'pre',
    resolveId(source, importer) {
      if (!importer || importer.includes('node_modules')) return null;
      if (!source.startsWith('.') || !source.endsWith('.js')) return null;

      const candidate = path.resolve(path.dirname(importer), source.replace(/\.js$/, '.ts'));
      return fs.existsSync(candidate) ? candidate : null;
    },
  };
}

/**
 * Integration tests run against REAL Postgres and REAL Redis, so ioredis is
 * deliberately NOT aliased here. Bring the datastores up first:
 *
 *   docker compose up -d postgres redis
 *   pnpm test:integration:setup
 *
 * Outbound HTTP is still faked — these tests must never call Telegram,
 * OpenRouter, Replicate or ElevenLabs for real.
 */
export default defineConfig({
  plugins: [resolveNodeNextExtensions()],
  test: {
    environment: 'node',
    include: ['tests/integration/**/*.test.ts'],
    setupFiles: ['tests/integration/setup.ts'],
    restoreMocks: true,
    // Shared database, so no parallel files racing on the same tables.
    fileParallelism: false,
    hookTimeout: 30_000,
    testTimeout: 30_000,
    env: {
      NODE_ENV: 'test',
      DATABASE_URL:
        process.env.TEST_DATABASE_URL ??
        'postgresql://postgres:postgres@127.0.0.1:5433/agent_launchpad_test?schema=public',
      REDIS_URL: process.env.TEST_REDIS_URL ?? 'redis://127.0.0.1:6379',
      TELEGRAM_BOT_TOKEN: '111111:TEST-MAIN-BOT-TOKEN',
      JWT_SECRET: 'test-jwt-secret-value-at-least-32-chars-long',
      ADMIN_TELEGRAM_IDS: '900001',
      // The suite drives hundreds of requests from one address. The global
      // limiter is keyed by IP (see C4), so the default 100/60s throttles the
      // tests themselves.
      RATE_LIMIT_MAX_REQUESTS: '100000',
      LOG_LEVEL: 'fatal',
    },
  },
});
