# MALAZ (ملاذ)

MALAZ connects citizens affected by war or disaster with the organizations
that distribute aid:

1. The citizen sends a request in Arabic, without an account.
2. The AI suggests the need type, the number of people and a priority.
3. The organization reviews and handles the request.
4. The citizen follows it with a tracking code and collects the aid from the
   nearest active center.

An emergency guide works without internet. The original requirements are
in `plan.pdf`.

**Handover and release documentation:** start at `docs/release/README.md`
(architecture, setup, testing, database operations, security review,
deployment, production checklist, rollback, known limitations).

## Technology stack

- **Frontend:** React 19, Vite, JavaScript, React Router, TanStack Query,
  Leaflet, a PWA (service worker and IndexedDB).
- **Backend:** Node.js 24, Express 5, JavaScript ES modules, Zod, Pino.
- **Data:** PostgreSQL 16, Prisma 7.
- **Tests:** Vitest, Testing Library, Supertest, Playwright (real Chrome),
  axe-core.

## Repository structure

```text
client/            React citizen portal + staff dashboard (PWA)
server/            Express API, Prisma schema and migrations, operator scripts
scripts/preview/   Isolated team preview (database, API, web, Cloudflare tunnel)
data/source/       Demo baseline: 495 centers, 200 requests, 300 donations, 31 guide articles
docs/              API, database, security, operations, AI and release documentation
plan.pdf           Original project plan
```

## Local development

Prerequisites:

- Node.js 24+ and npm 11+;
- PostgreSQL 16 with a database (for example `malaz_dev`);
- `server/.env`, created from `server/.env.example`. It needs the
  `DATABASE_URL` and the HMAC keys, and is never committed.

```bash
npm install
npm run db:migrate:deploy --workspace server       # apply migrations (owner role)
npm run data:apply-initial --workspace server -- \
  --confirm-initial-import --tracking-code-version 1 --hmac-key-version 1   # first time only
npm run staff:bootstrap --workspace server -- <username> "<name>"           # first platform admin (hidden prompt)

npm run dev:server        # API on http://localhost:3000
npm run dev:client        # app on http://localhost:5173 (proxies /api to :3000)
```

Health: `curl http://localhost:3000/api/v1/health/ready` should return
`{"success":true,"checks":{"database":"ok"}}`.

Production hardening, the least-privilege database role, migrations, backups
and restore: `docs/operations/production.md`.

## Quality gates

```bash
npm run ci                # install + lint, format, tests, build, Prisma, secrets, Python
npm run test:database     # PostgreSQL suites + backup/restore drill (throwaway cluster)
npm run test:browser      # real-Chrome e2e, overlap and responsive suites (throwaway cluster)
```

Details: `docs/release/testing-guide.md`.

`npm run test:database` creates its own cluster and the
`malaz_migration_rehearsal` database the suites require; it never touches
`malaz_dev`, the preview or the demo.

## Team preview and competition demo

The preview runs a production build on its **own** PostgreSQL cluster and
database (`malaz_qa`). It never touches `malaz_dev`.

```bash
scripts/preview/setup-database.sh               # once: isolated database, least-privilege role, seed data
scripts/preview/start.sh --rebuild              # start (local only, 127.0.0.1)
scripts/preview/admin.sh <username> "<name>"    # platform admin (hidden prompt)
scripts/preview/demo-setup.sh                   # organization "ملاذ" + NGO accounts (hidden prompts)
scripts/preview/tunnel.sh --public              # https://malaz.0xcode7.xyz
scripts/preview/status.sh                       # health, isolation and public checks
scripts/preview/stop.sh --tunnel                # offline again, keep it local
scripts/preview/stop.sh --all                   # stop everything, including the preview database
```

- Details: `docs/operations/team-preview.md`.
- Demo walkthrough: `docs/operations/demo.md`.

## Documentation

| Topic                             | File                                    |
| --------------------------------- | --------------------------------------- |
| API contracts                     | `docs/api/README.md`                    |
| Request workflow and roles        | `docs/api/request-workflow-policy.md`   |
| Center status policy              | `docs/api/center-status-policy.md`      |
| Offline / PWA                     | `docs/pwa/offline-architecture.md`      |
| Staff authentication              | `docs/security/staff-authentication.md` |
| Data retention, deletion, privacy | `docs/security/data-retention.md`       |
| AI integration (for the AI team)  | `docs/ai/integration.md`                |
| Maps and tile policy              | `docs/operations/maps.md`               |
| Production, migrations, backups   | `docs/operations/production.md`         |
| Team preview                      | `docs/operations/team-preview.md`       |
| Competition demo                  | `docs/operations/demo.md`               |
| Handover package (start here)     | `docs/release/README.md`                |
| Release notes (rc.1)              | `docs/release/v1.0.0-rc.1.md`           |

## Privacy at a glance

- **No citizen accounts:** no name, phone number or location is asked for.
- **Location stays on the device:** GPS is used only in the browser to rank
  centers.
- **Tracking codes are bearer credentials:** the server stores only a digest,
  takes codes in a POST body, never in a URL, and keeps them out of the logs.
- **Nothing private is cached:** private responses never enter the service
  worker's cache.
- **History cannot be altered:** history and audit records are immutable in
  the database.
