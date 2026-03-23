#!/usr/bin/env npx tsx

/**
 * Database Reset Utility
 *
 * This script resets the database to a clean state with seed data.
 * Usage: pnpm db:reset
 *
 * Options:
 *   --no-seed    Reset without seeding data
 *   --force      Skip confirmation prompt
 */

import { execSync } from 'child_process';
import readline from 'readline';

const args = process.argv.slice(2);
const noSeed = args.includes('--no-seed');
const force = args.includes('--force');

async function confirm(message: string): Promise<boolean> {
  if (force) return true;

  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  return new Promise((resolve) => {
    rl.question(`${message} (y/N): `, (answer) => {
      rl.close();
      resolve(answer.toLowerCase() === 'y');
    });
  });
}

async function resetDatabase(): Promise<void> {
  console.log('🗄️  Database Reset Utility\n');

  const confirmed = await confirm(
    '⚠️  This will DELETE ALL DATA and reset the database. Are you sure?'
  );

  if (!confirmed) {
    console.log('❌ Aborted.');
    process.exit(0);
  }

  console.log('\n📦 Resetting database...\n');

  try {
    // Reset database (drops all tables and re-applies migrations)
    console.log('1️⃣  Dropping and recreating database schema...');
    execSync('npx prisma migrate reset --force --skip-seed', {
      stdio: 'inherit',
      cwd: process.cwd(),
    });

    if (!noSeed) {
      console.log('\n2️⃣  Seeding database with test data...');
      execSync('npx tsx prisma/seed.ts', {
        stdio: 'inherit',
        cwd: process.cwd(),
      });
    }

    console.log('\n✅ Database reset complete!');

    if (noSeed) {
      console.log('   (Seeding was skipped - database is empty)');
    }
  } catch (error) {
    console.error('\n❌ Reset failed:', error);
    process.exit(1);
  }
}

resetDatabase();
