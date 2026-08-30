/**
 * Create (or reset) the integration-test database and apply all migrations.
 *
 *   docker compose up -d postgres redis
 *   pnpm test:integration:setup
 *
 * Points at the compose Postgres. Override with TEST_DATABASE_URL.
 */
import { execFileSync } from 'child_process';
import { URL } from 'url';

const testUrl =
  process.env.TEST_DATABASE_URL ??
  'postgresql://postgres:postgres@127.0.0.1:5433/agent_launchpad_test?schema=public';

const parsed = new URL(testUrl);
const dbName = parsed.pathname.replace(/^\//, '');
const adminUrl = new URL(testUrl);
adminUrl.pathname = '/postgres';

function psql(sql: string): void {
  execFileSync('npx', ['prisma', 'db', 'execute', '--url', adminUrl.toString(), '--stdin'], {
    input: sql,
    stdio: ['pipe', 'inherit', 'inherit'],
    shell: process.platform === 'win32',
  });
}

console.log(`Resetting ${dbName}...`);
psql(`DROP DATABASE IF EXISTS "${dbName}" WITH (FORCE);`);
psql(`CREATE DATABASE "${dbName}";`);

console.log('Applying migrations...');
execFileSync('npx', ['prisma', 'migrate', 'deploy'], {
  env: { ...process.env, DATABASE_URL: testUrl },
  stdio: 'inherit',
  shell: process.platform === 'win32',
});

console.log('Integration test database ready.');
