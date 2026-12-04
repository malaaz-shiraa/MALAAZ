# Architecture

This describes the code as it is on the `feature/citizen-chatbot-floating-widget`
branch (December 2026), verified against the source, not only the older docs.

## Components

| Component        | Code                                                            | Runtime                                      | Role                                                                                                                       |
| ---------------- | --------------------------------------------------------------- | -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Web client (PWA) | `client/`                                                       | Static files built by Vite                   | Citizen portal (Arabic, RTL, no accounts) and the staff dashboard (code-split). Service worker plus IndexedDB for offline. |
| API              | `server/src/`                                                   | Node.js 24, Express 5, one process           | All business rules: requests, tracking, donations, finance, centers, staff auth, RBAC, audit.                              |
| Database         | `server/prisma/`                                                | PostgreSQL 16                                | Single source of truth. 11 migrations, 60 constraints and immutability triggers on history and audit tables.               |
| AI service       | `ai/assess_api.py` (+ `assess_core.py`, `conversation_core.py`) | Python 3.11+ (3.13 tested), FastAPI, uvicorn | Optional. Need classification, priority and chatbot understanding through Gemini. Stores nothing and has no database.      |
| Operator scripts | `server/scripts/`, `scripts/`                                   | Node.js, bash                                | Migrations, imports, backup and restore, staff bootstrap, preview and demo stacks, secret scan, CI.                        |
| Test harnesses   | `tests/`                                                        | bash, Node.js, Playwright core, Chrome       | Throwaway PostgreSQL clusters for the database and browser suites.                                                         |

`ai/main.py` is the AI team's original prototype API with its own JSON
storage. **It is not deployed and nothing calls it**; only `assess_api.py`
runs.

## Service dependency diagram

```mermaid
flowchart LR
  subgraph Browser
    UI[React app + service worker]
    IDB[(IndexedDB: offline queue,<br/>tracking codes)]
  end
  subgraph Origin["One HTTPS origin (reverse proxy or static host)"]
    WEB[Static files<br/>client/dist]
    API[Express API<br/>:3000]
  end
  PG[(PostgreSQL 16<br/>:5432)]
  AI[AI service FastAPI<br/>:8000, loopback/private]
  GEM[(Google Gemini API)]
  OSM[(tile.openstreetmap.org)]
  OPS[Operator scripts<br/>migrate, import, backup]

  UI -- "GET / (HTML, JS, CSS)" --> WEB
  UI -- "/api/v1/* JSON, cookies" --> API
  UI -- "map tiles (Referer = origin)" --> OSM
  UI --- IDB
  API -- "Prisma, pg pool (runtime role)" --> PG
  API -. "optional: Bearer token,<br/>timeout + fallback" .-> AI
  AI -. "only if GEMINI_ENABLED=1" .-> GEM
  OPS -- "owner role" --> PG
```

Plain-text version:

```text
Browser ──HTTPS──▶ [ reverse proxy / static host, ONE origin ]
   │                   ├── /        → client/dist (static)
   │                   └── /api/v1  → Express API :3000 ──▶ PostgreSQL :5432
   │                                     │
   │                                     └─(optional, Bearer)─▶ AI service :8000 ─(optional)─▶ Gemini
   └──HTTPS──▶ tile.openstreetmap.org (map tiles only)
Operator scripts ──(owner role)──▶ PostgreSQL
```

### Who depends on what

| Service    | Needs at startup                                                  | Needs at runtime                           | Fails how                                                                                                                                                                         |
| ---------- | ----------------------------------------------------------------- | ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| API        | Valid environment (`server/src/config/env.js`)                    | PostgreSQL. The AI service is optional.    | Invalid configuration: exits immediately and names the fields, never the values. Database down: `/health/ready` returns 503 and requests return 500. AI down: local rules answer. |
| AI service | `MALAZ_AI_SERVICE_TOKEN`, plus model and key if Gemini is enabled | Gemini (only if enabled)                   | Invalid configuration: refuses to start. Gemini error, timeout or quota: returns an error code, and the API falls back to local rules.                                            |
| Web client | Nothing (static)                                                  | API on the same origin; OSM tiles for maps | Offline: precached guide, numbers and centers; requests are queued on the device.                                                                                                 |
| PostgreSQL | Disk                                                              | —                                          | —                                                                                                                                                                                 |

Nothing else is required: no Redis, no queue, no object storage, no email
or SMS. The only external calls are Gemini (from the AI service, opt-in) and
OpenStreetMap tiles (from browsers).

### Ports

| Stack                              | Web              | API           | AI            | PostgreSQL    | Database                                                                              |
| ---------------------------------- | ---------------- | ------------- | ------------- | ------------- | ------------------------------------------------------------------------------------- |
| Local development                  | 5173             | 3000          | 8000          | 5432          | `malaz_dev`                                                                           |
| Team preview (`scripts/preview/`)  | 4173             | 3001          | 8000          | 55433         | `malaz_qa`                                                                            |
| Live-AI demo (`scripts/demo/`)     | 4180             | 3201          | 8010          | 55434         | `malaz_ai_demo`                                                                       |
| Browser tests (`tests/browser/`)   | 4290             | 3290          | —             | 55440         | `malaz_browser_test` (throwaway)                                                      |
| Database tests (`tests/database/`) | —                | —             | —             | 55441         | `malaz_migration_rehearsal`, `malaz_backup_source`, `malaz_restore_check` (throwaway) |
| Production (recommended)           | 443 on the proxy | 3000, private | 8000, private | 5432, private | your choice                                                                           |

Every local stack binds to `127.0.0.1` only.

## Request lifecycle

1. **Submission.** A citizen submits text and a center, through the form
   (`POST /api/v1/requests`) or the chatbot (`POST /api/v1/conversation/turn`
   turns, then the same `POST /requests`). An `Idempotency-Key` header
   makes retries safe: the HMAC of the key is stored and a replay returns
   the first response.
2. **Assessment.** The API assesses the text: need type, people count,
   priority and reason. It uses the remote AI service when
   `AI_PROVIDER=remote`, within a time limit, falling back to local rules.
   The provenance (provider, version, mock or production) is stored.
3. **Tracking code.** The API derives a tracking code with HMAC and stores
   only its digest. The citizen sees the code once (`MZ-XXXX-XXXX-XXXX`, or
   `MZ-XXXX` in demo mode) and looks it up with
   `POST /tracking/lookup`, with the code in the body, never in a URL.
   Lookups are limited per IP (10 per minute). Short codes also have a
   global budget for failed guesses (`server/src/security/tracking-lookup-guard.js`).
4. **Staff work.** Staff work on the request: accept, reassign, reject,
   cancel, reopen, deliver with the amount spent, or override the
   priority. Every change writes an immutable history row; database
   triggers reject UPDATE, DELETE and TRUNCATE on history.
5. **Finance and transparency.** Delivery records the expense.
   Donations (`POST /donations`, idempotent) are records of pledged or
   received money; there is **no payment gateway**. Public statistics
   (`/stats/public`, `/stats/shortages`) return aggregates only.

## Authentication and authorization

- **Citizens** have no accounts.
- **Staff** log in with username and password (Argon2id). They get an
  HttpOnly `SameSite=Strict` session cookie (8 hours; `Secure` in
  production) and a CSRF double-submit token required on every staff
  mutation. Sessions are stored server-side as a digest and are revocable.
- **Roles.** `platform_admin` (global) and per-organization memberships:
  `ngo_admin`, `ngo_operator` and `ngo_viewer`. Checks happen on the
  server (`server/src/middleware/authorization.js` and services).
  Organization scope always comes from the session, never from the
  client. `test/rbac-matrix.api.test.js` covers the role × resource
  matrix.
- **Donor names** (`GET /donations`) are visible to platform
  administrators only.
- **The AI service** requires a Bearer token, compared in constant time.
  It is never exposed to browsers.

## Offline and PWA

- The service worker (`client/src/service-worker.js`, injectManifest)
  precaches the app shell, guide and numbers. It keeps a network-first
  copy of public centers and guide responses only. Staff, tracking,
  donation and statistics responses are **never** cached (verified by
  the browser e2e suite).
- Offline requests wait in IndexedDB and are sent once, with their
  original idempotency key, when the connection returns while any page
  of the site is open.
- Updates prompt the user (`registerType: 'prompt'`).

Details: `docs/pwa/offline-architecture.md`.

## Configuration boundaries

- **API:** every variable is validated at startup by
  `server/src/config/env.js` (zod). Production requires all HMAC keys.
- **AI service:** `Settings.from_env` in `ai/assess_core.py`. `ai/.env`
  supplies only `GEMINI_API_KEY`, `GEMINI_MODEL` and
  `GEMINI_CONVERSATION_MODEL`.
- **Client:** `VITE_*` values are compiled into public JavaScript.
  Never put a secret there.

Full reference: [environment-variables.md](environment-variables.md).
