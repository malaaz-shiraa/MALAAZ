# Repository guide

One Git repository, an npm workspace monorepo (`client`, `server`) plus the
Python service in `ai/`. It is kept as a monorepo on purpose: the API
contract, client, migrations and test harnesses change together, and
`scripts/ci.sh` checks them together.

```text
.
├── client/                  React 19 + Vite PWA (citizen portal and staff dashboard)
├── server/                  Express 5 API, Prisma schema/migrations, operator scripts
├── ai/                      Python AI service (AI team), tests with a fake Gemini
├── data/                    Approved demo baseline datasets + data schema v1
├── docs/                    All documentation (start at docs/release/README.md)
├── scripts/                 CI, secret scan, team preview and live-AI demo tooling
├── tests/                   Throwaway-cluster harnesses: browser and database suites
├── package.json             Workspaces, root scripts, lint/format tooling, playwright-core
├── eslint.config.js         One ESLint config for JS/JSX/MJS everywhere
├── .prettierrc.json / .prettierignore
├── plan.pdf, plan-add.pdf   Original requirements and the donations/transparency addendum
└── README.md                Short project overview
```

## client/

| Path                                | Responsibility                                                                                                                                                                                                          |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/main.jsx`, `src/App.jsx`       | Entry point and routes: citizen routes, plus lazily loaded staff routes under `/staff`                                                                                                                                  |
| `src/api/client.js`                 | The only HTTP client: base URL, JSON, CSRF header, typed `ApiClientError` with `retryAfterMs`                                                                                                                           |
| `src/auth/`                         | Staff session context (`/auth/me`), platform-admin route guard                                                                                                                                                          |
| `src/pages/`                        | One component per screen: citizen (Home, Request, Conversation, Tracking, Centers, Guide, Donate, Transparency, OfflineQueue) and staff (Dashboard, Requests, Finance, Donations, Organizations, Users, Centers, Login) |
| `src/components/`                   | Layout, maps (Leaflet), the floating chat widget, finance widgets, UI kit (`ui/`: Button, Dialog, Dropdown, Field, Toast…)                                                                                              |
| `src/chat/`                         | Chatbot client logic: conversation state, draft storage, widget events                                                                                                                                                  |
| `src/offline/`                      | IndexedDB queue and exactly-once synchronizer for offline requests                                                                                                                                                      |
| `src/pwa/`, `src/service-worker.js` | Manifest and cache policy; service worker (precache plus network-first public data only)                                                                                                                                |
| `src/lib/`, `src/utils/`            | Formatting, labels, map tile policy, geo distance, idempotency keys, tracking-code input                                                                                                                                |
| `src/styles.css`                    | The single design-system stylesheet (Tailwind 4 plus custom properties), RTL                                                                                                                                            |
| `vite.config.js`                    | Build, PWA (injectManifest) and dev proxy `/api → :3000`                                                                                                                                                                |
| `vite.preview.config.js`            | Team preview: `vite preview` with the `/api` proxy, HTTPS-only rules for public hostnames, noindex                                                                                                                      |

Tests sit next to the code (`*.test.jsx`) and run in Vitest with jsdom.

## server/

| Path                                         | Responsibility                                                                                                                                                                                                                                                           |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `src/server.js`                              | Process: listen, graceful shutdown, crash handling                                                                                                                                                                                                                       |
| `src/app.js`                                 | `createApp()`: middleware order, dependency wiring (every service injectable for tests), health routes, logger with redaction                                                                                                                                            |
| `src/config/env.js`                          | Environment schema (zod), production requirements, preview guard                                                                                                                                                                                                         |
| `src/middleware/`                            | Staff authentication and RBAC (`authorization.js`), CSRF, validation, rate limiting, security headers and request IDs, error handler                                                                                                                                     |
| `src/modules/<feature>/`                     | `*.routes.js` (HTTP), `*.controller.js`, `*.service.js` (rules), `*.repository.js` (Prisma), `*.schemas.js` (zod)                                                                                                                                                        |
| ↳ `requests`, `tracking`                     | Citizen submissions, staff workflow, history; HMAC tracking lookup                                                                                                                                                                                                       |
| ↳ `donations`, `stats`, `dashboard`          | Donations (idempotent), public aggregates and shortages, staff finance and summary dashboards                                                                                                                                                                            |
| ↳ `centers`, `center-ownership`              | Public centers; ownership and operational status with history                                                                                                                                                                                                            |
| ↳ `admin`, `auth`                            | Organizations, staff, memberships, audit; login, logout, password change                                                                                                                                                                                                 |
| ↳ `ai`, `conversation`                       | Assessment and chatbot providers (local and remote), resilient fallback, contracts                                                                                                                                                                                       |
| ↳ `idempotency`, `imports`, `guide`          | Idempotency engine; dataset importer (pinned hashes); guide content                                                                                                                                                                                                      |
| `src/security/`                              | Tracking code derivation, keys, short-code guard                                                                                                                                                                                                                         |
| `src/lib/`                                   | `ApiError`, money (decimal-safe) helpers, Prisma error mapping                                                                                                                                                                                                           |
| `src/generated/prisma/`                      | Generated client (ignored by Git; `npm run prisma:generate --workspace server`)                                                                                                                                                                                          |
| `prisma/schema.prisma`, `prisma/migrations/` | Schema and the 11 applied migrations. `proposed-migrations/` is a historical draft, not applied                                                                                                                                                                          |
| `scripts/`                                   | `import-datasets.js`, `backup-database.js`, `verify-restore.js`, `verify-database-constraints.js`, `check-database.js`, `cleanup-idempotency-records.js`, `bootstrap-platform-admin.js`, `reset-platform-admin-password.js`, `provision-demo.js`, `sql/runtime-role.sql` |
| `test/`                                      | Vitest and Supertest suites; `*.database.test.js` are gated PostgreSQL suites; `support/` starts the real Python service with a fake Gemini                                                                                                                              |

## ai/

| Path                                                                                                                                                    | Responsibility                                                                                        |
| ------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `assess_api.py`                                                                                                                                         | **The deployed service**: `/v1/assess`, `/v1/conversation/turn`, `/health`; auth, limits, concurrency |
| `assess_core.py`, `conversation_core.py`                                                                                                                | Settings, Gemini gateway, prompts, strict output validation                                           |
| `local_env.py`, `gemini_setup.py`                                                                                                                       | Safe `ai/.env` loading (allow-list); `verify` (choose and validate models), `doctor`                  |
| `tests/`                                                                                                                                                | pytest with `fake_gemini.py` and `fake_gemini_server.py` (used by the server's contract suites)       |
| `requirements-assess.txt`, `requirements-dev.txt`, `requirements-dev.lock.txt`                                                                          | Runtime pins, plus test tools, plus the full resolved set                                             |
| `main.py`, `classifier.py`, `priority.py`, `fallback.py`, `llm_classification.py`, `evaluate.py`, `reviewed_summary.py`, `requirments.txt`, `README.md` | The AI team's original prototype and evaluation. **Not deployed**                                     |

## scripts/ and tests/

| Path                              | Responsibility                                                                                                              |
| --------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `scripts/ci.sh`                   | Platform-neutral CI entry point                                                                                             |
| `scripts/check-secrets.mjs`       | Secret scan (names only, never values)                                                                                      |
| `scripts/generate-icons.mjs`      | Regenerates every app icon and `favicon.ico` from the single source logo `client/public/icons/malaz.svg` (needs Chrome)     |
| `scripts/preview/`                | Team preview: isolated cluster, least-privilege role, start, stop, status, admin, demo setup, AI service, Cloudflare tunnel |
| `scripts/demo/ai-demo.sh`         | Isolated live-Gemini demonstration stack                                                                                    |
| `tests/lib/throwaway-postgres.sh` | Creates, starts and stops a new PostgreSQL cluster in a temporary directory                                                 |
| `tests/database/run.sh`           | All PostgreSQL and AI-contract suites, plus the backup/restore drill                                                        |
| `tests/browser/`                  | `run.sh` (stack), `provision.mjs` (accounts), `e2e.mjs`, `overlap.mjs`, `responsive.mjs`, `lib.mjs`                         |

## docs/

| Folder             | Contents                                                                        |
| ------------------ | ------------------------------------------------------------------------------- |
| `release/`         | This handover package (start at `README.md`)                                    |
| `api/`             | HTTP contracts, request workflow policy, center status and ownership, admin API |
| `database/`        | Schema design, relationships, business rules, decision records, import strategy |
| `data-dictionary/` | Field-level notes and the data-quality report for the datasets                  |
| `security/`        | Staff authentication model, data retention and deletion procedure               |
| `pwa/`             | Offline architecture                                                            |
| `ai/`              | AI service, integration, contracts (OpenAPI), handoff to the AI team            |
| `operations/`      | Production runbook (detail), maps policy, team preview, demo walkthrough        |

## Conventions

- **JavaScript:**
  - ES modules everywhere; no TypeScript;
  - Prettier formatting, with single quotes in the existing style;
  - ESLint `no-unused-vars` (prefix unused arguments with `_`).
- **Dependencies:** versions are pinned exactly, and the lockfile is
  committed. Install with `npm ci`.
- **API responses:** `{ success: true, data }`, or
  `{ success: false, error: { code, message, requestId, details? } }`.
- **Commits:** Conventional Commits (`feat(scope): …`, `fix(…)`,
  `docs(…)`, `test(…)`, `chore(…)`).
- **Never commit:**
  - `.env` files, `ai/.env`, tokens or `*.local.json` (enforced by
    `npm run check:secrets`);
  - build output (`client/dist*`);
  - `server/src/generated/`.
