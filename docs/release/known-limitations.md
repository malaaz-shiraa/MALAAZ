# Known limitations and outstanding blockers

State on 4 Dec 2026, branch `feature/citizen-chatbot-floating-widget`.
"Blocker" means: it must be resolved before a **public production**
launch. None blocks local use, the team preview or the demonstration.

## Blockers for production

| #   | Blocker                                                                                                                                                                                                                                                                    | Type                           | Resolution                                                                                              |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------ | ------------------------------------------------------------------------------------------------------- |
| B1  | **No hosting has been chosen**, so TLS, the web-origin headers (CSP, HSTS), backups, secrets, log shipping and supervision aren't in place.                                                                                                                                | Hosting decision               | [deployment-guide.md](deployment-guide.md), [production-checklist.md](production-checklist.md) A1 and B |
| B2  | **OpenStreetMap attribution for center data.** ODbL credit is shown only on map tiles, not on the center list or detail pages. The OSM extract date is not recorded.                                                                                                       | Legal + product                | [security-review.md](security-review.md) §3.1                                                           |
| B3  | **Published mobile numbers.** 29 OSM clinic and hospital records carry mobile-like numbers that may be personal.                                                                                                                                                           | Privacy decision               | security-review §3.2                                                                                    |
| B4  | **Staff password policy** is one character minimum; there is no MFA.                                                                                                                                                                                                       | Security approval              | security-review §2.2                                                                                    |
| B5  | **Rate limits are per process** (in memory), so only one API instance is correct. They reset on restart.                                                                                                                                                                   | Hosting decision               | security-review §2.5 (interface defined): shared store or edge limits before scaling out                |
| B6  | **Pending migrations in existing environments.** `malaz_dev` lacks #10 and #11 (donations). The team preview `malaz_qa` lacked them at the last check, and its cluster is now stopped. The preview must not get this branch until they are applied with a verified backup. | Operator action, with approval | [database-operations.md](database-operations.md) §1, §3                                                 |
| B7  | **AI quality is unvalidated.** There is no held-out evaluation; the rc.1 accuracy figures are in-sample for the local rules. Gemini data processing isn't approved.                                                                                                        | AI team + privacy              | [ai-operations.md](ai-operations.md) §6. Launch with local rules until it's done.                       |
| B8  | **Production data plan.** The repository's baseline includes synthetic requests and donations for demonstrations. Production must decide what to load.                                                                                                                     | Product                        | production-checklist A8                                                                                 |

## Functional limitations (by design or accepted)

- **No payment gateway.** `POST /donations` records a pledge or a received
  donation (bank transfer, cash, in kind…). It does not collect money, and
  the donation page says so. Reconciliation with real payments is a manual
  finance process. Do not describe the system as processing payments.
- **No citizen accounts.** Access to a request is by tracking code only.
  A lost code can't be recovered (by design: no personal data).
- **Offline sync needs an open page.** Queued requests are sent when any
  page of the site is open and online. Background Sync isn't relied on.
  Queued items expire after 7 days.
- **Map tiles need the Internet.** Offline, the center list replaces the
  map. The default OpenStreetMap tile server is for light use only (OSMF
  tile policy); heavy production traffic needs a tile provider
  (`VITE_MAP_TILE_*`).
- **Key rotation is not supported** for the tracking, import-tracking and
  idempotency HMAC keys (single version wired). Back the keys up. Adding
  rotation is a reviewed code change.
- **Public daily donation totals** can reveal a single donation's amount on
  a quiet day, never the donor (security-review §2.4).
- **Login lockout behind shared IPs.** Login is limited to 5 attempts per
  15 minutes per IP, with no per-account limit (security-review §2.3).
- **Short tracking codes** (`MZ-XXXX`) are a demo setting only; the
  default is long codes.
- **Anonymous visitors trigger a 401** from `GET /auth/me` (the staff
  session probe). It's harmless but visible in the browser console.
- **One currency (EGP)**, Arabic UI only.

## Engineering limitations

- **Dependency advisories** (`npm audit`: 1 critical, 3 high, 4 moderate)
  are all in tooling or install-time paths: the Prisma CLI's `effect`,
  Windows-only `cross-spawn`, and `glob`/`minimatch` in the PWA build.
  None is in the request path. Fixes await upstream releases
  (security-review §2.7).
- **No automated accessibility (axe) run, load test or external TLS
  test.** The browser suites check focus, Escape, dialogs, RTL, overflow
  and overlap at 8 widths, but not WCAG rules in full.
- **The browser and database suites need local PostgreSQL 16 binaries
  and Chrome.** They create their own throwaway clusters; CI machines
  need these packages installed.
- **`ai/classifier.py` loads all of `ai/.env` when it's imported**
  (`load_dotenv()`). The impact is low; see security-review §2.8.
- **`ai/main.py` and the AI team's prototype files** remain in the
  repository for reference. Only `assess_api.py` is deployed.
- **Live-AI demo:** the cluster's port and listen settings live in
  `~/.local/share/malaz-ai-demo/postgres/postgresql.auto.conf`, outside
  the repository. They were set when the cluster was rebuilt on
  3 Dec 2026.
- **Team preview:** offline on 4 Dec 2026 (no listener, no tunnel
  process). It still serves an older build when started; see B6 before
  updating it.

## Resolved during release preparation (for the record)

- Browser tests depended on a temporary scratch directory and another
  project's Playwright install. They now live in `tests/browser/`, with
  `playwright-core` pinned and a throwaway database.
- PostgreSQL suites needed a hand-made rehearsal database. Now:
  `tests/database/run.sh`.
- No CI entry point existed. Now: `scripts/ci.sh`.
- No `client/.env.example`. Added. `ai/.env.example` now lists the
  variables it deliberately does not read.
- The partner organization getting 404 when reading but 403 when trying
  "reopen" on another organization's request was reported earlier as an
  inconsistency. It is by design: reopen is a platform-admin-only action,
  rejected before any lookup, so it reveals nothing.
