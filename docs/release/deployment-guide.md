# Deployment guide (hosting-independent)

No hosting provider, server or container platform has been chosen yet.
Nothing in the repository depends on one. This guide states what any
target must provide, what is already ready, and what has to be decided.
**Nothing has been deployed.**

## 1. What runs

| Unit           | Command                                                                                                                                  | Stateless | Scale                                               | Health                                                                 |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | --------- | --------------------------------------------------- | ---------------------------------------------------------------------- |
| Web (static)   | `npm run build` → serve `client/dist/`                                                                                                   | yes       | any (CDN-friendly)                                  | `GET /` returns 200                                                    |
| API            | `NODE_ENV=production node server/src/server.js` (or `npm start --workspace server`)                                                      | yes       | **1 instance** until rate limits use a shared store | `GET /api/v1/health` (liveness), `GET /api/v1/health/ready` (database) |
| AI service     | `cd ai && .venv/bin/python -m uvicorn assess_api:build_app --factory --host <private-ip> --port 8000 --no-access-log --no-server-header` | yes       | 1+ (size to the Gemini quota)                       | `GET /health`                                                          |
| Migrations     | `npm run db:migrate:deploy --workspace server` (owner role), as a **one-off job** before the new API starts                              | —         | exactly one at a time                               | exit code                                                              |
| PostgreSQL 16  | managed service or own server                                                                                                            | no        | one primary                                         | `pg_isready`                                                           |
| Scheduled jobs | daily `db:backup`; weekly `db:cleanup-idempotency -- --confirm-idempotency-cleanup`                                                      | —         | —                                                   | exit code                                                              |

Process behaviour, which every target relies on:

- **Configuration** is validated at startup; invalid configuration means
  exit code 1, naming the fields but not the values.
- **SIGTERM or SIGINT** drains in-flight requests, closes the database
  pool and exits with 0. After `SHUTDOWN_TIMEOUT_MS` (10 s) it exits
  with 1.
- **An unhandled rejection or exception** is logged, then shuts the
  process down gracefully with exit code 1. Run it under a supervisor
  that restarts it.
- **Logs** are JSON lines on stdout. No log files and no local state.
  The API writes nothing to disk; the only persistent state is
  PostgreSQL.
- **The AI service** has no state and no disk use.

## 2. Requirements of any hosting target

1. **Node.js 24** for the API and the build, and **Python 3.11+** for
   the optional AI service.
2. **PostgreSQL 16**, with two roles: an owner for migrations and a
   least-privilege runtime role for the API
   ([database-operations.md](database-operations.md) §2). Also needed:
   automated backups (daily at minimum, 30-day retention, encrypted,
   off-site) and, ideally, point-in-time recovery.
3. **One public HTTPS origin.** It serves `client/dist` at `/` and
   proxies `/api/` to the API. The API has no CORS and its staff cookies
   are `SameSite=Strict`, so splitting the origins breaks staff login.
   The proxy must:
   - terminate TLS, redirect HTTP to HTTPS and send HSTS;
   - forward `X-Forwarded-For`, and set `TRUST_PROXY` to the exact
     number of proxy hops (1 for a single proxy);
   - allow request bodies up to 100 KB, with a timeout of at least 15 s
     for `/api/` (chat turns can take about 6–8 s with remote AI);
   - add the web security headers in
     [security-review.md](security-review.md) §4;
   - not cache `/api/` responses (the API sends `no-store` or
     `no-cache`), `index.html` or `service-worker.js`.
4. **A private network** between the proxy and the API, the API and
   PostgreSQL, and the API and the AI service. Only the proxy is public.
5. **A secret store** for `DATABASE_URL`, `MALAZ_MIGRATION_DATABASE_URL`,
   the three HMAC secrets, `MALAZ_AI_SERVICE_TOKEN` and the related
   `*_REMOTE_API_KEY` values, and `GEMINI_API_KEY`. Back up the HMAC
   secrets separately
   ([environment-variables.md](environment-variables.md)).
6. **A process supervisor** that restarts on failure, sends SIGTERM on
   stop and routes traffic only after `/health/ready` returns 200: for
   example systemd, a PaaS or an orchestrator.
7. **Log collection** from stdout, with retention matched to the privacy
   policy. Logs carry request IDs, never request text.
8. **Outbound access:** the AI service to
   `generativelanguage.googleapis.com` (only if Gemini is enabled).
   Browsers reach `tile.openstreetmap.org` directly; that is the
   browser's connection, not the server's.

## 3. Release procedure (any target)

1. **Build** from a clean checkout of the release commit:
   - `npm ci`;
   - `npm run prisma:generate --workspace server`;
   - `npm run build`.

   The build machine needs dev dependencies (Prisma CLI, Vite). The API
   runtime needs `node_modules` with the generated client in
   `server/src/generated/prisma`.

2. **Gate** with `bash scripts/ci.sh --database --browser`, or at least
   the default gates ([testing-guide.md](testing-guide.md)).
3. **Back up** and verify the backup
   ([database-operations.md](database-operations.md) §3).
4. **Migrate** with the one-off job, as the owner. Then re-run
   `runtime-role.sql`.
5. **Start** the new API. Wait for `/health/ready`, then switch traffic
   and stop the old instance with SIGTERM.
6. **Publish** `client/dist`. Hashed assets can be uploaded before
   `index.html`; replace `index.html` and `service-worker.js` last.
   Clients then see the in-app update prompt.
7. **Smoke-test:**
   - `/api/v1/health/ready`;
   - a tracking lookup of a known test code;
   - staff login;
   - `/stats/public`;
   - one test request, then cancel it.

   Follow [production-checklist.md](production-checklist.md).

Rollback: [rollback-plan.md](rollback-plan.md).

## 4. Examples (illustrations, not decisions)

**Reverse proxy (nginx-style), single host:**

```nginx
server {
  listen 443 ssl http2;
  server_name malaz.example.org;
  # ssl_certificate …; ssl_certificate_key …;
  root /srv/malaz/client/dist;
  add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;
  add_header X-Content-Type-Options nosniff always;
  add_header X-Frame-Options DENY always;
  add_header Referrer-Policy strict-origin-when-cross-origin always;
  # add_header Content-Security-Policy "…see security-review.md §4…" always;
  client_max_body_size 100k;
  location /api/ {
    proxy_pass http://127.0.0.1:3000;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $remote_addr;   # one hop → TRUST_PROXY=1
    proxy_set_header X-Forwarded-Proto https;
    proxy_read_timeout 20s;
  }
  location = /index.html         { add_header Cache-Control "no-cache" always; }
  location = /service-worker.js  { add_header Cache-Control "no-cache" always; }
  location /assets/              { add_header Cache-Control "public, max-age=31536000, immutable" always; }
  location / { try_files $uri /index.html; }      # client-side routes
}
server { listen 80; server_name malaz.example.org; return 308 https://$host$request_uri; }
```

**systemd unit for the API** (secrets in a root-only `EnvironmentFile`):

```ini
[Service]
User=malaz
WorkingDirectory=/srv/malaz/server
EnvironmentFile=/etc/malaz/api.env
ExecStart=/usr/bin/node src/server.js
Restart=on-failure
KillSignal=SIGTERM
TimeoutStopSec=15
NoNewPrivileges=true
ProtectSystem=strict
PrivateTmp=true
```

`WorkingDirectory` is `server/` but no `.env` is shipped there.
Configuration comes only from `EnvironmentFile`.

## 5. Ready now vs. after the hosting decision

| Ready now (in the repository)                                                                          | Depends on the hosting choice                                                                        |
| ------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------- |
| Configuration validation, production key checks, liveness and readiness, graceful shutdown, exit codes | Process supervisor or orchestrator, instance count                                                   |
| JSON logs with redaction and request IDs                                                               | Log shipping, retention, alerting                                                                    |
| `TRUST_PROXY`, `Secure` cookies and HSTS in production, API security headers                           | TLS certificates, domain, DNS, proxy or CDN configuration, web-origin headers (CSP)                  |
| Migrations, runtime-role SQL, backup and restore-verify scripts, a tested restore drill                | Managed vs. own PostgreSQL, backup schedule, encryption, PITR, off-site storage                      |
| Secret handling (no secrets in the repository, examples only, secret scan)                             | Secret manager                                                                                       |
| AI fallback, timeouts, concurrency, provenance                                                         | Gemini plan and quota, AI service placement (same host or separate)                                  |
| CI script (`scripts/ci.sh`) that needs no secrets                                                      | The CI service that runs it                                                                          |
| In-process rate limits (one instance)                                                                  | A shared store (Redis or PostgreSQL) or edge rate limiting before running more than one API instance |

## 6. Optional Docker path (not implemented on purpose)

No Dockerfiles were added. Containers are not the chosen method, and an
unused image definition would go stale. If containers are chosen later:

- **API image:**
  - `node:24-slim` (Debian, because the `argon2` prebuilt binaries need
    glibc);
  - `npm ci`, then `npm run prisma:generate --workspace server`, then
    prune dev dependencies;
  - run as a non-root user with `CMD ["node", "server/src/server.js"]`;
  - `HEALTHCHECK` on `/api/v1/health`, with the orchestrator's readiness
    probe on `/api/v1/health/ready`;
  - no `.env` in the image; add `.env*`, `ai/.venv`, `node_modules` and
    `client/dist` to `.dockerignore`.
- **Migration job:** the same build stage with dev dependencies (Prisma
  CLI), command `npm run db:migrate:deploy --workspace server`, run once
  per release before the API rolls out.
- **Web image** (or a bucket/CDN): copy `client/dist` into any static
  server configured as in §4.
- **AI image:**
  - `python:3.13-slim`;
  - `pip install --only-binary :all: -r requirements-assess.txt`, the
    runtime set (`requirements-dev.lock.txt` pins the full resolved set);
  - copy only `assess_api.py`, `assess_core.py`, `conversation_core.py`,
    `local_env.py` and `schemas.py`, plus their imports (check with a
    test run);
  - no `ai/.env` in the image: set the key and token from secrets.
- **PostgreSQL** stays a managed service or its own volume-backed
  container. Never run migrations from the API container at startup.
- Compose or Kubernetes files belong to the hosting decision.
