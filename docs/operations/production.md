# Production operations

This runbook covers what the code now guarantees and what an operator must
provide. Nothing here deploys anything; follow it only with approval for the
target environment.

## Configuration

`server/src/config/env.js` validates the environment at startup and reports
only field names, never values.

| Variable                                                 | Required       | Notes                                                                                                       |
| -------------------------------------------------------- | -------------- | ----------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`                                           | always         | PostgreSQL URL.                                                                                             |
| `NODE_ENV`                                               | always         | `production` enables `Secure` cookies, HSTS and the key checks below.                                       |
| `PORT`                                                   | no             | Default `3000`.                                                                                             |
| `TRUST_PROXY`                                            | behind a proxy | Number of trusted proxy hops. With `0`, every client behind a proxy shares one IP and one login rate limit. |
| `SHUTDOWN_TIMEOUT_MS`                                    | no             | Default `10000`.                                                                                            |
| `MALAZ_IDEMPOTENCY_HMAC_SECRET` / `_KEY_VERSION`         | production     | Base64, at least 32 random bytes.                                                                           |
| `MALAZ_TRACKING_DERIVATION_HMAC_SECRET` / `_KEY_VERSION` | production     | Base64, at least 32 random bytes.                                                                           |
| `MALAZ_IMPORT_TRACKING_HMAC_KEY`                         | production     | At least 32 bytes; also used to look up imported tracking codes.                                            |

In development the keys are optional and citizen submissions return 503 without
them. In production the process refuses to start if any is missing or too short.
Generate secrets with `openssl rand -base64 32` and store them in the platform's
secret manager, never in the repository.

### Key rotation readiness

- Tracking lookups already try every configured key and match the version stored
  on each request, but only key version 1 is wired. Rotating it requires adding a
  second key slot in code first; existing tracking digests must stay verifiable.
- Idempotency and tracking-derivation keys accept only the configured version. A
  pending idempotent retry made under an old version fails with 503 after a
  rotation. Rotate only after the idempotency retention window has passed, or add
  multi-version support first.
- Multi-version support is a security-sensitive change and needs review before it
  is implemented.

## HTTP hardening

- Every response carries `X-Content-Type-Options`, `X-Frame-Options: DENY`,
  `Referrer-Policy: no-referrer`, a `default-src 'none'` CSP, and an
  `X-Request-Id` (echoed from a well-formed incoming header or generated).
- HSTS is sent in production. TLS must terminate at the proxy.
- `Cache-Control: no-store` on every API response except public `GET` centers and
  guide data (`no-cache`). The service worker separately never caches staff or
  tracking responses.
- No CORS middleware: the API is same-origin only. Serve the client and `/api` from
  one origin through the proxy.
- Staff cookies are HttpOnly (session) and SameSite=Strict, and `Secure` in
  production. Every staff mutation requires the CSRF double-submit token.

## Rate limits

These are in-memory, fixed-window limits per client IP, and each process keeps its own:

| Endpoint                         | Limit                                     |
| -------------------------------- | ----------------------------------------- |
| `POST /api/v1/auth/login`        | 5 per 15 minutes                          |
| `POST /api/v1/requests`          | 5 per minute                              |
| `POST /api/v1/tracking/lookup`   | 10 per minute (+ short-code global guard) |
| `POST /api/v1/donations`         | 10 per minute                             |
| `GET /api/v1/stats/*`            | 60 per minute                             |
| `POST /api/v1/conversation/turn` | 40 per minute                             |
| `/api/v1/ai/*` (staff)           | 30 per minute                             |

A 429 response includes `Retry-After`. If more than one API instance runs, the limits apply per instance;
use a shared store before scaling horizontally (interface: `docs/release/security-review.md` §2.5).

## Health and shutdown

- `GET /api/v1/health` is liveness and does not touch the database.
- `GET /api/v1/health/ready` runs `SELECT 1` and returns 503 when the database is
  unavailable. Route traffic only to ready instances.
- On `SIGTERM`/`SIGINT` the server stops accepting connections, drains in-flight
  requests, closes the database pool and exits. After `SHUTDOWN_TIMEOUT_MS` it
  exits with code 1. Unhandled rejections and exceptions are logged and trigger the
  same shutdown.

## Logging

Logs are pino JSON lines on stdout, written synchronously so crash logs survive
exit. Each line carries `requestId`.

- Request text, tracking codes, cookies, CSRF tokens, idempotency keys and
  passwords are redacted.
- 5xx responses log the error and stack. 4xx responses log only code, method and route.
- Client error bodies include `requestId` so support can find the log line.

## Database migrations

1. Take and verify a backup (below).
2. `npm run db:migrate:status --workspace server` shows pending migrations.
3. `npm run db:migrate:deploy --workspace server` applies them. It never creates
   migrations and never resets data.
4. Confirm `GET /api/v1/health/ready` returns 200.

PostgreSQL integration tests run sequentially against an isolated database
named `malaz_migration_rehearsal`. Set `MALAZ_RUN_IDEMPOTENCY_DATABASE_TESTS=1`,
`MALAZ_RUN_OWNERSHIP_DATABASE_TESTS=1`, `MALAZ_RUN_CENTER_STATUS_DATABASE_TESTS=1`
and `MALAZ_RUN_REQUEST_HISTORY_DATABASE_TESTS=1`, then run
`npm run test:database --workspace server`.

Never edit an applied migration, because checksums are verified by Prisma and by the restore check.
Rehearse any new migration on a restored copy before applying it to production.

## Least-privilege runtime role

PostgreSQL lets a table owner disable or drop triggers. The API must
therefore connect with a role that does **not** own the tables; otherwise the
immutability triggers protect nothing against a compromised or buggy API
process. Migrations keep running as the owner.

```bash
# As a PostgreSQL superuser, after migrations (idempotent; re-run after each
# migration). Example for malaz_dev:
sudo -u postgres psql -d malaz_dev -v owner=malaz_app -v runtime=malaz_runtime \
  -f server/scripts/sql/runtime-role.sql
sudo -u postgres psql -d malaz_dev -c '\password malaz_runtime'   # interactive
```

Then, in the server environment (never committed):

- `DATABASE_URL`: the runtime role, used by the API;
- `MALAZ_MIGRATION_DATABASE_URL`: the owner, used only by
  `prisma migrate deploy` (`prisma.config.js` prefers it when set).

Check it with `psql "$DATABASE_URL" -c 'ALTER TABLE request_status_history
DISABLE TRIGGER request_status_history_immutable'`; this must fail with
"must be owner". The team preview does all of this automatically
(`scripts/preview/setup-database.sh`), and its guard refuses to start if the
API role is privileged. Retention and deletion implications:
`docs/security/data-retention.md`.

## Backups and restore verification

```bash
# Backup: custom format, written with mode 600. The file contains request text
# and staff password hashes, so store it encrypted.
npm run db:backup --workspace server -- /secure/path/malaz-YYYYMMDD.dump

# Restore drill into an EMPTY database whose name contains "restore".
RESTORE_DATABASE_URL=postgresql://.../malaz_restore_check \
  npm run db:verify-restore --workspace server -- /secure/path/malaz-YYYYMMDD.dump
```

The verifier refuses a target that is the source database, a name without
"restore", or a non-empty target. It then compares the row count of every table,
the applied migration checksums, and the immutability triggers between the source
and the restored copy. Run it against a quiet source, or expect live tables to
differ. Credentials go to the PostgreSQL tools through the environment, never on
the command line.

Verified on 1 Dec 2026 for `malaz_dev` after migration
`20261201090000_immutable_request_history`: all tables, 9 migrations and all 9
immutability triggers matched in the restored copy.

Backup scheduling, encryption and off-site retention belong to the hosting
platform and still need to be configured.

## PWA in production

- Serve over HTTPS. Service workers and background sync require a secure context.
- The service worker precaches the app shell and keeps a network-first copy of
  public centers and guide data. Staff, tracking and submission responses are
  never cached.
- New versions show an in-app update prompt (`registerType: 'prompt'`); the new
  service worker activates only after the user accepts.
- Staff and administration screens are code-split, so citizens download about 31%
  less JavaScript on first load.
