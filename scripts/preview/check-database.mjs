// Fail-closed pre-start guard for the team preview. Run with the preview
// environment loaded (scripts/preview/*.sh do this). Exits non-zero, and the
// preview does not start, unless every check passes:
//   - preview mode is on and the database name is an isolated QA database
//     (same rule the API enforces at startup: server/src/config/preview-guard.js)
//   - the preview does not share a database, a database server or any HMAC
//     secret with the developer configuration in server/.env
//   - the live connection really lands on that database
// Prints database names and ports only, never URLs, passwords or secrets.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

import {
  databaseNameOf,
  previewDatabaseIssue,
  protectedDatabasesFrom,
} from '../../server/src/config/preview-guard.js';

const root = path.resolve(import.meta.dirname, '../..');
const require = createRequire(path.join(root, 'server/package.json'));
const dotenv = require('dotenv');
const pg = require('pg');

const fail = (reason) => {
  console.error(`[malaz-preview] REFUSING TO START: ${reason}`);
  process.exit(1);
};
const endpoint = (url) => {
  const host = url.hostname === 'localhost' ? '127.0.0.1' : url.hostname;
  return `${host}:${url.port || '5432'}`;
};

const env = process.env;
if (env.MALAZ_PREVIEW_MODE !== '1') fail('MALAZ_PREVIEW_MODE=1 is not set');
const extraProtected = protectedDatabasesFrom(env.MALAZ_PROTECTED_DATABASES);
const issue = previewDatabaseIssue(env.DATABASE_URL, extraProtected);
if (issue) fail(issue);
const previewUrl = new URL(env.DATABASE_URL);
const name = databaseNameOf(env.DATABASE_URL);

// Every key must come from the preview environment; otherwise the server
// would silently fall back to the developer value in server/.env.
const isolatedKeys = [
  'MALAZ_IDEMPOTENCY_HMAC_SECRET',
  'MALAZ_IDEMPOTENCY_HMAC_KEY_VERSION',
  'MALAZ_TRACKING_DERIVATION_HMAC_SECRET',
  'MALAZ_TRACKING_DERIVATION_KEY_VERSION',
  'MALAZ_IMPORT_TRACKING_HMAC_KEY',
];
for (const key of isolatedKeys)
  if (!env[key]) fail(`${key} is not set in the preview environment`);

const devFile = path.join(root, 'server/.env');
if (fs.existsSync(devFile)) {
  const dev = dotenv.parse(fs.readFileSync(devFile));
  if (dev.DATABASE_URL) {
    const devName = databaseNameOf(dev.DATABASE_URL);
    if (devName === name)
      fail(`the preview database has the same name as server/.env (${name})`);
    try {
      if (
        endpoint(new URL(dev.DATABASE_URL)) === endpoint(previewUrl) &&
        env.MALAZ_PREVIEW_ALLOW_SHARED_SERVER !== '1'
      )
        fail(
          'the preview database runs on the same PostgreSQL server as server/.env; use the preview cluster',
        );
    } catch {
      // An unparsable developer URL cannot match the preview URL.
    }
    extraProtected.push(devName);
  }
  for (const key of isolatedKeys.filter(
    (item) => item.endsWith('SECRET') || item.endsWith('KEY'),
  ))
    if (dev[key] && dev[key] === env[key])
      fail(`${key} is shared with server/.env; the preview needs its own`);
}

// Live check: the server we actually reach must report the expected database.
const client = new pg.Client({
  connectionString: env.DATABASE_URL,
  connectionTimeoutMillis: 5000,
});
try {
  await client.connect();
  const { rows } = await client.query(
    'SELECT current_database() AS name, inet_server_port() AS port',
  );
  const live = rows[0];
  if (live.name !== name)
    fail(`connected to "${live.name}" instead of "${name}"`);
  const liveIssue = previewDatabaseIssue(
    `postgresql://x@h/${live.name}`,
    extraProtected,
  );
  if (liveIssue) fail(liveIssue);

  // The API must not connect as a table owner or privileged role: an owner
  // can disable or drop the immutability triggers (scripts/sql/runtime-role.sql).
  const {
    rows: [role],
  } = await client.query(`
    SELECT r.rolsuper, r.rolcreaterole, r.rolcreatedb, r.rolbypassrls,
           (SELECT count(*) FROM pg_tables
             WHERE schemaname = 'public' AND tableowner = r.rolname)::int AS owned,
           (SELECT count(*) FROM pg_auth_members m WHERE m.member = r.oid)::int AS memberships
    FROM pg_roles r WHERE r.rolname = current_user`);
  if (
    role.rolsuper ||
    role.rolcreaterole ||
    role.rolcreatedb ||
    role.rolbypassrls ||
    role.owned > 0 ||
    role.memberships > 0
  )
    fail(
      'the preview API role is privileged or owns tables, so it could disable the immutability triggers; run scripts/preview/setup-database.sh',
    );
  const { rows: tables } = await client.query(
    "SELECT to_regclass('public.request_status_history') AS t",
  );
  if (tables[0].t) {
    await client.query('BEGIN');
    try {
      await client.query(
        'ALTER TABLE request_status_history DISABLE TRIGGER request_status_history_immutable',
      );
      await client.query('ROLLBACK');
      fail('the preview API role can disable immutability triggers');
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      if (error.code !== '42501' && error.code !== '42704') throw error;
    }
  }
  console.log(
    `[malaz-preview] database ok: ${live.name} on ${endpoint(previewUrl)} (isolated, least-privilege role)`,
  );
} catch (error) {
  fail(`cannot verify the preview database (${error.code ?? error.message})`);
} finally {
  await client.end().catch(() => {});
}
