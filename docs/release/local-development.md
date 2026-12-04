# Local development

These commands were checked on Ubuntu 24.04 with Node.js 24.13, npm 11.17,
PostgreSQL 16.15, Python 3.13 and Google Chrome 157.

## 1. Prerequisites

| Tool                    | Version   | Needed for                               |
| ----------------------- | --------- | ---------------------------------------- |
| Node.js and npm         | 24+ / 11+ | everything (`engines` in `package.json`) |
| PostgreSQL              | 16        | API, database tests, browser tests       |
| Python                  | 3.11+     | AI service and its tests (optional)      |
| Google Chrome           | current   | browser tests (optional)                 |
| `openssl`, `curl`, `ss` | any       | helper scripts                           |

Nothing else is required: no Docker, Redis or cloud account.

## 2. Install

```bash
git clone <repository> malaz && cd malaz
npm ci                                   # exact versions from package-lock.json
npm run prisma:generate --workspace server
```

The optional AI service:

```bash
cd ai
python3 -m venv .venv
.venv/bin/pip install --only-binary :all: -r requirements-dev.txt   # service + test tools
cd ..
```

`ai/requirments.txt` (sic) belongs to the AI team's prototype (`ai/main.py`,
not deployed). `ai/requirements-eval.txt` is only for offline evaluation.

## 3. Database

You need a PostgreSQL role and an empty database, for example:

```bash
sudo -u postgres createuser --pwprompt malaz_app
sudo -u postgres createdb --owner malaz_app malaz_dev
```

Create `server/.env` from the example and fill in `DATABASE_URL` and the
keys:

```bash
cp server/.env.example server/.env && chmod 600 server/.env
for k in MALAZ_IDEMPOTENCY_HMAC_SECRET MALAZ_TRACKING_DERIVATION_HMAC_SECRET MALAZ_IMPORT_TRACKING_HMAC_KEY; do
  printf '%s=%s\n' "$k" "$(openssl rand -base64 32)"
done   # paste these into server/.env, and set both *_KEY_VERSION=1
```

Then migrate, import the approved datasets and create the first platform
administrator:

```bash
npm run db:migrate:deploy --workspace server
npm run data:apply-initial --workspace server -- \
  --confirm-initial-import --tracking-code-version 1 --hmac-key-version 1   # once, on an empty database
npm run data:finance --workspace server -- --apply --confirm-finance-import # synthetic donations and expenses (optional)
npm run staff:bootstrap --workspace server -- admin "مدير المنصة"            # hidden password prompt
npm run db:check --workspace server                                         # read-only health check
```

`data:apply-initial` refuses to run twice. To start over, create a new
database; there is no reset command, by design.

## 4. Start

Use two terminals, plus a third for the optional AI service:

```bash
npm run dev:server       # API   http://localhost:3000   (node --watch)
npm run dev:client       # app   http://localhost:5173   (Vite; proxies /api → :3000)
```

```bash
# Optional AI service on 127.0.0.1:8000 (Gemini stays OFF unless GEMINI_ENABLED=1)
cd ai && MALAZ_AI_SERVICE_TOKEN="$(openssl rand -base64 48)" \
  .venv/bin/python -m uvicorn assess_api:build_app --factory --host 127.0.0.1 --port 8000
```

To route the API through it, set these in `server/.env`:
`AI_PROVIDER=remote`, `AI_REMOTE_BASE_URL=http://127.0.0.1:8000` and
`AI_REMOTE_API_KEY=<the same token>`. Use the same pattern for
`CONVERSATION_AI_*`. While Gemini is off, the service answers
`GEMINI_DISABLED` and the API uses its local rules, so this only tests the
wiring.

Check that it works:

```bash
curl -s http://localhost:3000/api/v1/health          # liveness
curl -s http://localhost:3000/api/v1/health/ready    # {"success":true,"checks":{"database":"ok"}}
curl -s http://127.0.0.1:8000/health                 # {"status":"ok"} (AI service)
```

## 5. Stop

Press `Ctrl+C` in each terminal. The API drains in-flight requests, closes
the database pool and exits with 0 (or 1 after `SHUTDOWN_TIMEOUT_MS`).
uvicorn shuts down gracefully on SIGINT or SIGTERM.

## 6. Production-like run on one machine

```bash
npm run build                                    # client/dist
NODE_ENV=production npm start --workspace server # requires all HMAC keys
```

Serve `client/dist` and proxy `/api` to the API from one origin (see
[deployment-guide.md](deployment-guide.md)). `vite preview` with
`client/vite.preview.config.js` does exactly this for the team preview.

## 7. Ready-made local stacks

| Stack        | Start                                       | Status                           | Stop                              | Notes                                                                                                                                                                     |
| ------------ | ------------------------------------------- | -------------------------------- | --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Team preview | `scripts/preview/start.sh [--rebuild]`      | `scripts/preview/status.sh`      | `scripts/preview/stop.sh [--all]` | Own cluster (port 55433, `malaz_qa`), mock AI. Setup: `docs/operations/team-preview.md`.                                                                                  |
| Live-AI demo | `scripts/demo/ai-demo.sh start [--rebuild]` | `scripts/demo/ai-demo.sh status` | `scripts/demo/ai-demo.sh stop`    | Own cluster (port 55434, `malaz_ai_demo`). **Gemini on**: synthetic messages only. Web at http://127.0.0.1:4180, accounts in `~/.config/malaz-ai-demo/demo-accounts.tsv`. |

Neither stack touches `malaz_dev`. The preview tunnel
(`scripts/preview/tunnel.sh --public`) publishes the preview on the
Internet. Use it only with approval.

## 8. Everyday checks

```bash
npm run lint && npm run format:check && npm test && npm run build
```

Everything else is in [testing-guide.md](testing-guide.md).
