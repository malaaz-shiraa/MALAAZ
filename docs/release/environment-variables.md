# Environment variables

The source of truth is the validation code: `server/src/config/env.js`
(API), `ai/assess_core.py` → `Settings.from_env` (AI service), and the
`import.meta.env` reads in `client/src` (web client). The example files are
`server/.env.example`, `ai/.env.example` and `client/.env.example`. **Never
commit real values.** `.env` files are ignored by Git, and
`npm run check:secrets` fails if one is tracked.

How configuration is loaded:

- **API.** `dotenv` reads `.env` from the **working directory** (normally
  `server/`) and never overrides variables already set in the process.
  In production, set real environment variables or secrets and don't
  ship a `.env` file.
- **AI service.** Configuration comes from the process environment
  first. `ai/.env` may provide only `GEMINI_API_KEY`, `GEMINI_MODEL`
  and `GEMINI_CONVERSATION_MODEL`. The service token and
  `GEMINI_ENABLED` are deliberately **never** read from that file.
- **Web client.** `VITE_*` variables are read at **build time** and
  embedded in public JavaScript. They are not secrets.

## API (`server/`)

The API exits at startup if a value is invalid, and names the field, never
the value.

| Variable                                | Required                    | Default                 | Purpose                                                                                                                                                                                 |
| --------------------------------------- | --------------------------- | ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`                          | always                      | —                       | PostgreSQL URL used by the API. In production, use the **least-privilege runtime role** (`server/scripts/sql/runtime-role.sql`), not the table owner.                                   |
| `MALAZ_MIGRATION_DATABASE_URL`          | recommended in production   | `DATABASE_URL`          | Owner role used only by `prisma migrate deploy` (`server/prisma.config.js`).                                                                                                            |
| `NODE_ENV`                              | yes in production           | `development`           | `production` enables `Secure` cookies, HSTS and the required-key checks.                                                                                                                |
| `PORT`                                  | no                          | `3000`                  | Listen port.                                                                                                                                                                            |
| `HOST`                                  | no                          | all interfaces          | Listen address. Use `127.0.0.1` when a proxy on the same host fronts the API.                                                                                                           |
| `TRUST_PROXY`                           | **yes behind a proxy**      | `0`                     | Number of trusted reverse-proxy hops. Rate limits use the client IP: with `0` behind a proxy, every visitor shares one IP and one limit. Set exactly the number of proxies you control. |
| `SHUTDOWN_TIMEOUT_MS`                   | no                          | `10000`                 | Drain time on SIGTERM/SIGINT before a forced exit (code 1). Range 1000–120000.                                                                                                          |
| `MALAZ_IDEMPOTENCY_HMAC_SECRET`         | production                  | —                       | Base64, ≥ 32 random bytes (`openssl rand -base64 32`). Hashes idempotency keys.                                                                                                         |
| `MALAZ_IDEMPOTENCY_HMAC_KEY_VERSION`    | production                  | —                       | Integer 1–32767, stored with each record.                                                                                                                                               |
| `MALAZ_TRACKING_DERIVATION_HMAC_SECRET` | production                  | —                       | Base64, ≥ 32 random bytes. Derives tracking codes and their digests. **Losing it makes existing tracking codes unverifiable.**                                                          |
| `MALAZ_TRACKING_DERIVATION_KEY_VERSION` | production                  | —                       | Integer 1–32767.                                                                                                                                                                        |
| `MALAZ_IMPORT_TRACKING_HMAC_KEY`        | production                  | —                       | ≥ 32 bytes. Digest key for tracking codes of imported requests (also used at lookup).                                                                                                   |
| `MALAZ_TRACKING_CODE_FORMAT`            | no                          | `long`                  | `long` gives `MZ-XXXX-XXXX-XXXX` (~60 bits). `short` gives `MZ-XXXX` (~20 bits) and is **for demonstrations only**. Existing codes of both formats stay valid.                          |
| `MALAZ_FUNDING_SHORTAGE_THRESHOLD`      | no                          | `0.5`                   | A need type is "underfunded" when its earmarked donations are below this share of what was spent on it.                                                                                 |
| `AI_PROVIDER`                           | no                          | `mock`                  | `mock` uses local deterministic rules. `remote` uses the AI service, with local rules as fallback.                                                                                      |
| `AI_REMOTE_BASE_URL`                    | with `AI_PROVIDER=remote`   | —                       | `https://…`; plain `http` is accepted only for loopback. No credentials, query or fragment.                                                                                             |
| `AI_REMOTE_ASSESS_PATH`                 | no                          | `/v1/assess`            | Absolute path; no `..` or `//`.                                                                                                                                                         |
| `AI_REMOTE_HEALTH_PATH`                 | no                          | `/health`               |                                                                                                                                                                                         |
| `AI_REMOTE_API_KEY`                     | with `remote` in production | —                       | Bearer token; must equal the AI service's `MALAZ_AI_SERVICE_TOKEN`. 16–512 printable characters.                                                                                        |
| `AI_REMOTE_TIMEOUT_MS`                  | no                          | `3000`                  | 200–15000. Must exceed the service's `ASSESS_DEADLINE_MS` (+ about 500 ms).                                                                                                             |
| `CONVERSATION_AI_PROVIDER`              | no                          | `mock`                  | Chatbot understanding: `mock` (local) or `remote` (AI service, local fallback).                                                                                                         |
| `CONVERSATION_AI_REMOTE_BASE_URL`       | with `remote`               | —                       | Same rules as `AI_REMOTE_BASE_URL`.                                                                                                                                                     |
| `CONVERSATION_AI_REMOTE_TURN_PATH`      | no                          | `/v1/conversation/turn` |                                                                                                                                                                                         |
| `CONVERSATION_AI_REMOTE_HEALTH_PATH`    | no                          | `/health`               |                                                                                                                                                                                         |
| `CONVERSATION_AI_REMOTE_API_KEY`        | with `remote` in production | —                       | Bearer token (normally the same service token).                                                                                                                                         |
| `CONVERSATION_AI_REMOTE_TIMEOUT_MS`     | no                          | `2500`                  | 200–10000. Must exceed `CONVERSATION_DEADLINE_MS`. The browser waits up to 8 s per turn.                                                                                                |
| `MALAZ_PREVIEW_MODE`                    | no                          | `0`                     | `1` makes the API refuse any database other than an isolated QA database (team preview guard).                                                                                          |
| `MALAZ_PROTECTED_DATABASES`             | no                          | —                       | Extra database names the preview guard refuses (comma separated).                                                                                                                       |

In development the HMAC keys are optional: without them, citizen submissions
return 503. In production the process refuses to start without them.

### Secrets to back up

Losing any of these makes existing data unusable, so back them up
separately from database backups:

- `MALAZ_TRACKING_DERIVATION_HMAC_SECRET` and `MALAZ_IMPORT_TRACKING_HMAC_KEY`:
  without them, citizens' tracking codes can no longer be verified;
- `MALAZ_IDEMPOTENCY_HMAC_SECRET`: losing it only affects in-flight
  retries (within the retention window).

Key rotation needs code work first (see
[known-limitations.md](known-limitations.md)).

### Variables used only by operator scripts

| Variable               | Script                                         | Purpose                                                 |
| ---------------------- | ---------------------------------------------- | ------------------------------------------------------- |
| `RESTORE_DATABASE_URL` | `npm run db:verify-restore --workspace server` | Empty target database whose name contains `restore`.    |
| `MALAZ_RUN_*_TESTS`    | server database suites                         | Opt-in flags; see [testing-guide.md](testing-guide.md). |

## AI service (`ai/`)

| Variable                    | Where set                | Default          | Purpose                                                                                                                   |
| --------------------------- | ------------------------ | ---------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `MALAZ_AI_SERVICE_TOKEN`    | process environment only | — (**required**) | Bearer token the API must send. 32–512 printable characters. Generate it with `openssl rand -base64 48`.                  |
| `GEMINI_ENABLED`            | process environment only | `0`              | `1` enables Gemini. Anything else keeps it off, and every call returns `GEMINI_DISABLED` so the API uses its local rules. |
| `GEMINI_API_KEY`            | environment or `ai/.env` | —                | Google AI Studio key. Required when enabled.                                                                              |
| `GEMINI_MODEL`              | environment or `ai/.env` | —                | Model ID for assessment. Required when enabled. `scripts/preview/ai-service.sh verify` writes the verified model.         |
| `GEMINI_CONVERSATION_MODEL` | environment or `ai/.env` | `GEMINI_MODEL`   | Model ID for chatbot turns.                                                                                               |
| `ASSESS_DEADLINE_MS`        | process environment only | `2500`           | 200–9000. Per assessment.                                                                                                 |
| `ASSESS_MAX_CONCURRENCY`    | process environment only | `4`              | 1–32 simultaneous Gemini calls. Callers beyond that wait within their deadline.                                           |
| `CONVERSATION_DEADLINE_MS`  | process environment only | `2000`           | 200–9000. Per chatbot turn.                                                                                               |

## Web client (`client/`, build time)

| Variable                    | Default                | Purpose                                                                                    |
| --------------------------- | ---------------------- | ------------------------------------------------------------------------------------------ |
| `VITE_API_BASE_URL`         | `/api/v1`              | Keep it same-origin: staff cookies are `SameSite=Strict` and the API has no CORS.          |
| `VITE_TRACKING_CODE_FORMAT` | `long`                 | Format hint for the tracking input; match the API's `MALAZ_TRACKING_CODE_FORMAT`.          |
| `VITE_MAP_TILE_URL`         | OpenStreetMap standard | Another tile provider: https with `{z}`, `{x}` and `{y}`. Invalid values fall back to OSM. |
| `VITE_MAP_TILE_ATTRIBUTION` | OSM attribution        | The provider's required attribution HTML.                                                  |
| `VITE_MAP_TILE_MAX_ZOOM`    | `19`                   | 1–22.                                                                                      |
| `VITE_PREVIEW_NOTICE`       | unset                  | Set by `client/vite.preview.config.js` only; shows the "team preview" banner.              |

## Local stacks (outside the repository)

| Stack        | Configuration                                                                          |
| ------------ | -------------------------------------------------------------------------------------- |
| Team preview | `~/.config/malaz-preview/` (`preview.env`, passwords, tunnel token), mode 600.         |
| Live-AI demo | `~/.config/malaz-ai-demo/` (`demo.env`, service token, `demo-accounts.tsv`), mode 600. |
| Tests        | Generated per run in a temporary directory with random values, then deleted.           |
