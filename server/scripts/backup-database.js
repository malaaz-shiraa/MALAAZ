import 'dotenv/config';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';

import { databaseName, pgEnvironment } from './lib/pg-connection.js';

// Usage: npm run db:backup --workspace server -- <output.dump>
// Writes a compressed custom-format dump readable by pg_restore. The dump
// contains request text and staff password hashes: store it encrypted and
// with restricted access.
const output = process.argv[2];
if (!output) {
  console.error('Usage: backup-database.js <output.dump>');
  process.exit(1);
}
const target = resolve(output);
if (existsSync(target)) {
  console.error('Refusing to overwrite an existing file.');
  process.exit(1);
}
const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  console.error('DATABASE_URL is not set.');
  process.exit(1);
}

const result = spawnSync(
  'pg_dump',
  ['--format=custom', '--no-owner', '--no-privileges', '--file', target],
  {
    env: { ...process.env, ...pgEnvironment(databaseUrl) },
    stdio: ['ignore', 'ignore', 'pipe'],
  },
);
if (result.status !== 0) {
  // pg_dump's own message can name hosts/users; keep only the first line.
  console.error(
    `Backup failed: ${String(result.stderr).split('\n')[0] || 'pg_dump error'}`,
  );
  process.exit(1);
}
chmodSync(target, 0o600);
const digest = createHash('sha256').update(readFileSync(target)).digest('hex');
console.log(
  `Backup of "${databaseName(databaseUrl)}" written: ${statSync(target).size} bytes, sha256 ${digest}`,
);
