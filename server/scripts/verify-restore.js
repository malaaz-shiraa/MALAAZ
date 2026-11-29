import 'dotenv/config';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import pg from 'pg';

import {
  databaseName,
  pgEnvironment,
  sameDatabase,
} from './lib/pg-connection.js';

// Usage:
//   RESTORE_DATABASE_URL=postgresql://.../malaz_restore_check \
//   npm run db:verify-restore --workspace server -- <backup.dump>
//
// Restores a backup into an EMPTY scratch database whose name contains
// "restore", then proves it matches the source (DATABASE_URL): identical row
// counts per table, identical migration checksums, and the immutability
// triggers present. The source database is only read.
const dump = process.argv[2] && resolve(process.argv[2]);
const sourceUrl = process.env.DATABASE_URL;
const targetUrl = process.env.RESTORE_DATABASE_URL;

function fail(message) {
  console.error(message);
  process.exit(1);
}

if (!dump || !existsSync(dump))
  fail('Usage: verify-restore.js <backup.dump> (file must exist)');
if (!sourceUrl || !targetUrl)
  fail('DATABASE_URL and RESTORE_DATABASE_URL must both be set.');
if (sameDatabase(sourceUrl, targetUrl))
  fail('Refusing: the restore target is the source database.');
if (!/restore/i.test(databaseName(targetUrl)))
  fail('Refusing: the restore target database name must contain "restore".');

const connect = async (url) => {
  const client = new pg.Client({ connectionString: url.split('?')[0] });
  try {
    await client.connect();
  } catch (error) {
    // Driver errors can include connection details; report only the code.
    fail(
      `Cannot connect to the ${url === sourceUrl ? 'source' : 'restore target'} database (${error.code ?? 'connection error'}).`,
    );
  }
  return client;
};

const target = await connect(targetUrl);
try {
  const existing = await target.query(
    "SELECT count(*)::int AS count FROM pg_tables WHERE schemaname = 'public'",
  );
  if (existing.rows[0].count > 0)
    fail('Refusing: the restore target already contains tables.');
} finally {
  await target.end();
}

const restore = spawnSync(
  'pg_restore',
  [
    '--no-owner',
    '--no-privileges',
    '--exit-on-error',
    `--dbname=${databaseName(targetUrl)}`,
    dump,
  ],
  {
    env: { ...process.env, ...pgEnvironment(targetUrl) },
    stdio: ['ignore', 'ignore', 'pipe'],
  },
);
if (restore.status !== 0)
  fail(
    `Restore failed: ${String(restore.stderr).split('\n')[0] || 'pg_restore error'}`,
  );

async function snapshot(url) {
  const client = await connect(url);
  try {
    const tables = (
      await client.query(
        "SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY 1",
      )
    ).rows.map((row) => row.tablename);
    const counts = {};
    for (const table of tables) {
      const result = await client.query(
        `SELECT count(*)::bigint AS count FROM "${table.replaceAll('"', '""')}"`,
      );
      counts[table] = String(result.rows[0].count);
    }
    const migrations = (
      await client.query(
        'SELECT migration_name, checksum FROM _prisma_migrations WHERE finished_at IS NOT NULL ORDER BY 1',
      )
    ).rows.map((row) => `${row.migration_name}:${row.checksum}`);
    const triggers = (
      await client.query(
        'SELECT tgname FROM pg_trigger WHERE NOT tgisinternal ORDER BY 1',
      )
    ).rows.map((row) => row.tgname);
    return { counts, migrations, triggers };
  } finally {
    await client.end();
  }
}

const [source, restored] = await Promise.all([
  snapshot(sourceUrl),
  snapshot(targetUrl),
]);
const problems = [];
for (const table of new Set([
  ...Object.keys(source.counts),
  ...Object.keys(restored.counts),
]))
  if (source.counts[table] !== restored.counts[table])
    problems.push(
      `${table}: source ${source.counts[table] ?? 'missing'} vs restored ${restored.counts[table] ?? 'missing'}`,
    );
if (source.migrations.join('|') !== restored.migrations.join('|'))
  problems.push('migration checksums differ');
if (source.triggers.join('|') !== restored.triggers.join('|'))
  problems.push('trigger sets differ');

for (const [table, count] of Object.entries(restored.counts))
  console.log(`${table.padEnd(32)} ${count}`);
console.log(
  `migrations: ${restored.migrations.length}, triggers: ${restored.triggers.join(', ') || 'none'}`,
);
if (problems.length)
  fail(`Restore verification FAILED:\n- ${problems.join('\n- ')}`);
console.log('Restore verification passed.');
