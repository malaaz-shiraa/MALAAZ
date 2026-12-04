# Known limitations and remaining decisions

State on 4 Dec 2026, after the public launch of **v1.2.0** at
https://malaaz.0xcode7.xyz (see
[production-deployment.md](production-deployment.md)).

## Former launch blockers

| #   | Blocker (rc.1)                         | State at v1.2.0                                                                                                                                                                          |
| --- | -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| B1  | No hosting                             | **Resolved.** Native deployment on a VPS behind Cloudflare Full (Strict): TLS, CSP and HSTS headers, encrypted daily backups with off-site pull, systemd supervision.                    |
| B2  | OSM attribution                        | **Resolved.** ODbL credit on the center list and OSM detail pages. Still to record: the OSM extract date in `data/README.md`.                                                            |
| B3  | Published mobile numbers               | **Resolved for the 29 all-mobile records** (hidden, kept). **Open:** 12 OSM records mix a landline and a mobile number and stay public; review each.                                     |
| B4  | Password policy, MFA                   | **Policy resolved** (12+ characters, deny-list, no username). **MFA deferred**: see [security-review.md](security-review.md) §2.2 for why and what it needs.                             |
| B5  | Rate limits per process                | **Accepted.** Production runs one API instance. A shared store or edge limits are needed before running more than one.                                                                   |
| B6  | Pending migrations in old environments | Unchanged for `malaz_dev` and the team preview (`malaz_qa`, stopped): they lack migrations #10–#12. Production has all 12.                                                               |
| B7  | AI quality unvalidated                 | **Mitigated:** production uses the local rules only; Gemini is off and receives no data. A held-out evaluation and data-processing approval are needed before enabling it.               |
| B8  | Production data plan                   | **Resolved.** Production holds the 495 centers only. The 12 synthetic aid centers are flagged as demonstration records and never public; no synthetic requests or donations were loaded. |

## Decisions still open

1. **Real aid centers.** No verified aid center exists yet, so every
   citizen request goes to **pending triage** for the platform
   administrator. Add real centers (**مراكز المساعدة → إضافة مركز**) and
   route the queue.
2. **The 12 mixed landline-and-mobile OSM records** (B3).
3. **MFA for staff** (B4): choose WebAuthn or TOTP and build it as a
   reviewed change.
4. **OS updates and reboot.** A kernel and package updates are pending on
   the shared VPS; the reboot needs a window agreed with the other
   project's owner.
5. **SSH password login** stays enabled on the shared host because other
   administrators use it. Move to keys only once all have keys.
6. **Off-site backups** depend on one machine's user timer. Enable
   lingering there, and add a second off-site copy.
7. **GitHub Release** for `v1.2.0` (the tag is pushed; publishing the
   Release page is a manual step, see the release notes).
8. Earlier open items: public daily donation totals (security-review
   §2.4), a per-account login limit (§2.3), HMAC key rotation (§2.6), the
   OSM tile server for heavy traffic, and the remaining decisions in
   `docs/database/business-rules.md`.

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
- **Pending triage needs a person.** Requests without a center wait for a
  platform administrator; there is no automatic routing.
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
  updating it. Production is a separate host and database.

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
