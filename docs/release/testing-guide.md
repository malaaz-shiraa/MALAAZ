# Testing guide

Every suite runs locally without secrets. Gemini is never called by an
automated test: the Python suites use a fake Gemini client, and the
database, browser and CI suites force MALAZ's local AI providers.

## One command

```bash
npm run ci                                  # install, then every gate that needs no services
bash scripts/ci.sh --no-install --database --browser   # everything, reusing node_modules
```

`scripts/ci.sh` runs, in order:

1. `npm ci`;
2. Prisma client generation and `prisma validate`;
3. ESLint and Prettier;
4. `git diff --check`;
5. the secret scan;
6. client and server tests;
7. script tests;
8. the production build;
9. the Python tests, which create `ai/.venv` if needed.

`--database` and `--browser` add the suites below. CI uses a placeholder
`DATABASE_URL` that points at no server, because unit tests mock Prisma.

## Suites

| Suite                           | Command                                                                          | Needs                                       | What it covers                                                                                                                    |
| ------------------------------- | -------------------------------------------------------------------------------- | ------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Client                          | `npm test --workspace client`                                                    | Node                                        | Components, pages, offline queue, PWA config, tracking input, chatbot (Vitest, jsdom, Testing Library).                           |
| Server                          | `npm test --workspace server`                                                    | Node                                        | Services, API contracts (Supertest), the RBAC matrix, validation, hardening, AI fallback. Gated database suites are skipped here. |
| Python AI service               | `cd ai && .venv/bin/python -m pytest -q tests`                                   | `ai/.venv`                                  | Auth, limits, contracts, Gemini timeouts, quota and invalid output (fake Gemini), local config loading.                           |
| Database and AI integration     | `npm run test:database` (add `--no-drill` to skip the backup drill)              | PostgreSQL 16 binaries (`initdb`, `pg_ctl`) | The 8 PostgreSQL suites and the Express ↔ Python contract suite on a **throwaway** cluster, then the backup/restore drill.        |
| Browser (real Chrome)           | `npm run test:browser` (or `-- e2e`, `-- overlap`, `-- responsive`; `-- --keep`) | PostgreSQL 16 binaries, Google Chrome       | Throwaway cluster, production build, and the three suites below.                                                                  |
| Script tests                    | `npm run test:scripts`                                                           | bash                                        | Preview smoke-test cleanup.                                                                                                       |
| Lint / format                   | `npm run lint` · `npm run format:check`                                          | Node                                        | ESLint (JS, JSX, MJS), Prettier.                                                                                                  |
| Build                           | `npm run build`                                                                  | Node                                        | Production client and service worker precache.                                                                                    |
| Schema                          | `cd server && ../node_modules/.bin/prisma validate --config prisma.config.js`    | any `DATABASE_URL` value                    | Prisma schema.                                                                                                                    |
| Migration status (read-only)    | `npm run db:migrate:status --workspace server`                                   | the target database                         | Lists pending migrations. **Run it only against a database you're allowed to inspect.**                                           |
| Constraint verifier (read-only) | `npm run db:verify-constraints --workspace server`                               | a migrated database                         | Checks the expected constraints and triggers.                                                                                     |
| Secret scan                     | `npm run check:secrets`                                                          | Git                                         | Private files are ignored and untracked, no key-like values are present, and real local values don't appear anywhere committable. |

### Database suites in detail

The suites refuse any database except `malaz_migration_rehearsal`.
`tests/database/run.sh` creates it in a new cluster on 127.0.0.1:55441 and
runs them with:

```text
MALAZ_RUN_IDEMPOTENCY_DATABASE_TESTS  MALAZ_RUN_OWNERSHIP_DATABASE_TESTS
MALAZ_RUN_CENTER_STATUS_DATABASE_TESTS  MALAZ_RUN_REQUEST_HISTORY_DATABASE_TESTS
MALAZ_RUN_AI_REMOTE_DATABASE_TESTS  MALAZ_RUN_TRACKING_SHORT_DATABASE_TESTS
MALAZ_RUN_FINANCE_DATABASE_TESTS
MALAZ_RUN_AI_SERVICE_TESTS  MALAZ_RUN_AI_SERVICE_DATABASE_TESTS   (only when ai/.venv exists)
```

The AI service suites start the real Python service with a fake Gemini
server on loopback.

To run them by hand against your own rehearsal database, set the same
flags and `DATABASE_URL=…/malaz_migration_rehearsal`, then run
`npm run test:database --workspace server` and
`npm run test:ai-service --workspace server`.

### Browser suites in detail

`tests/browser/run.sh` does the following:

1. Creates a cluster on 127.0.0.1:55440 with database `malaz_browser_test`.
2. Applies all migrations.
3. Imports the approved datasets, including synthetic finance data.
4. Provisions five accounts with random passwords
   (`tests/browser/provision.mjs`):
   - `browser.platform`;
   - the ملاذ organization's admin, operator and viewer;
   - a partner organization's admin.
5. Builds the client and serves it with `vite preview`
   (127.0.0.1:4290 → API 127.0.0.1:3290, `NODE_ENV=production`,
   `AI_PROVIDER=mock`).
6. Runs the suites, restarting the API between them so the in-memory
   login limit starts fresh.
7. Stops everything it started (by PID) and deletes the cluster.

| Suite            | Checks                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `e2e.mjs`        | **Requests:** form request → tracking code → tracking. Chatbot request → tracking. Unknown code → 404.<br>**Staff work:** operator accepts and delivers with an expense, history is written, the citizen sees "delivered", statistics update.<br>**Donations:** concurrent and retried donations with one key are stored once; a changed body with the same key → 409.<br>**Transparency:** aggregates only.<br>**Access control:** the viewer is read-only and can't see donors; the partner organization is isolated; the platform admin sees everything; anonymous visitors get 401.<br>**Offline:** a queued request is synchronized exactly once; the service worker never caches private responses. |
| `overlap.mjs`    | The closed chat launcher covers no page content: every citizen page, top and bottom, at every width.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `responsive.mjs` | **Citizen and staff routes at every width:** no horizontal overflow, RTL, loading finished, launcher and tab bar present (citizens) or absent (staff).<br>**Interactive elements:** the chat panel fits, takes focus and closes with Escape; the donation dropdown fits; the staff menu and dialogs fit and close with Escape. No console or network errors.                                                                                                                                                                                                                                                                                                                                              |

**Widths:** 360, 390, 430, 768, 1024, 1280, 1440 and 1680 px. Override with
`MALAZ_BROWSER_WIDTHS=360,1280`.

**Other overrides:** `MALAZ_CHROME_PATH` (default: Playwright's `chrome`
channel), `MALAZ_PG_BIN`, `MALAZ_BROWSER_PG_PORT`, `MALAZ_BROWSER_API_PORT`,
`MALAZ_BROWSER_WEB_PORT`.

The suites use `playwright-core` (a root devDependency, pinned). It never
downloads browsers.

**Runtimes:** e2e about 1 minute, overlap about 3 minutes, responsive
about 15 minutes.

`--keep` keeps the logs and screenshots in the printed work directory
(`/tmp/malaz-browser-tests.*`). The database is always deleted.

## What is not automated

- **Live Gemini quality.** No automated test calls Gemini. Live checks are
  manual and approval-gated (`scripts/preview/ai-service.sh smoke-test`,
  synthetic text only). See [ai-operations.md](ai-operations.md).
- **External HTTPS, TLS, the CDN and real network conditions.** These
  depend on hosting.
- **Accessibility audit with axe.** The rc.1 audit was run by hand; the
  browser suites check focus, Escape, dialogs and RTL, but don't run
  axe.
- **Load testing.**

## Adding tests

- **Server.** Add a `*.test.js` file to `server/test/`. Anything that needs
  PostgreSQL must be gated behind a `MALAZ_RUN_*` flag, use
  `REHEARSAL_DATABASE` from `test/helpers/database-triggers.js`, and be
  added to `tests/database/run.sh` and the `test:database` script.
- **Browser.** Add steps to the suites in `tests/browser/`. Accounts come
  from `readAccounts()`; never hard-code passwords.
