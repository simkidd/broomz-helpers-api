import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import pg from 'pg';

/** Rebuilds the test database from the real migration SQL, then runs the real seed. */
export default async function setup() {
  const url = process.env.TEST_DATABASE_URL ?? 'postgresql://broomz:broomz@localhost:5432/broomz_test';
  if (!/test/i.test(new URL(url).pathname)) throw new Error(`Refusing to wipe "${url}" — the database name must contain "test"`);
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  await client.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await client.query(readFileSync(join(process.cwd(), 'prisma/migrations/20261213100000_init/migration.sql'), 'utf8'));
  await client.end();
  execFileSync('npx', ['tsx', 'prisma/seed.ts'], {
    stdio: 'inherit',
    env: { ...process.env, DATABASE_URL: url, SEED_SUPER_ADMIN_EMAIL: 'owner@e2e.test', SEED_SUPER_ADMIN_PASSWORD: 'OwnerPass12345' },
  });
}
