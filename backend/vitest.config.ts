import fs from 'fs';
import path from 'path';
import { defineConfig, type Plugin } from 'vitest/config';

/**
 * The backend is compiled with `module: NodeNext`, so every relative import in
 * `src/` carries a `.js` extension that only exists after `tsc`. Vite resolves
 * specifiers literally and would fail on all of them, so rewrite
 * `./foo.js` -> `./foo.ts` for first-party files only. node_modules keeps its
 * own resolution.
 */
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

export default defineConfig({
  plugins: [resolveNodeNextExtensions()],
  resolve: {
    alias: {
      // `src/utils/redis.ts` opens a real socket at import time. Any module that
      // transitively imports it would hang the run, so the driver itself is
      // swapped for an in-memory double.
      ioredis: path.resolve(__dirname, 'tests/fakes/ioredis.ts'),
    },
  },
  test: {
    environment: 'node',
    include: ['tests/unit/**/*.test.ts'],
    // Integration specs need real Postgres and real Redis and have their own
    // config; the ioredis alias below would silently break them.
    exclude: ['tests/integration/**'],
    setupFiles: ['tests/setup.ts'],
    restoreMocks: true,
    // `src/config/env.ts` calls process.exit(1) on a failed parse, which would
    // kill the worker before a single test ran. Seed the required vars here so
    // they are present no matter which module gets imported first.
    env: {
      NODE_ENV: 'test',
      DATABASE_URL: 'postgresql://test:test@127.0.0.1:5432/test?schema=public',
      REDIS_URL: 'redis://127.0.0.1:6379',
      TELEGRAM_BOT_TOKEN: '111111:TEST-MAIN-BOT-TOKEN',
      JWT_SECRET: 'test-jwt-secret-value-at-least-32-chars-long',
      // Quietest level the env schema accepts — `silent` is not in the enum.
      LOG_LEVEL: 'fatal',
    },
  },
});
