# Project handover

For the engineer or team taking over MALAZ. Read this first, then
[architecture.md](architecture.md) and
[known-limitations.md](known-limitations.md).

## 1. State of the project

- **Live:** https://malaaz.0xcode7.xyz is public since 4 Dec 2026, running
  **v1.2.0**. How it runs, and the everyday commands:
  [production-deployment.md](production-deployment.md).
- **Branch:** `feature/citizen-chatbot-floating-widget`, pushed to the
  GitHub remote `origin`. It is not merged into `main`, and `main` isn't
  on GitHub.
- **Release:** `v1.2.0`, an annotated tag on the deployed commit, pushed
  to GitHub. Notes: [v1.2.0-notes.md](v1.2.0-notes.md). The GitHub Release
  page itself is a manual step (no GitHub CLI credentials were available).
- **Earlier tags:** `v1.0.0-rc.1`, `v1.1.0-rc.1` and `v1.2.0-rc.1`, all on
  GitHub and unchanged.
- **Features:** complete for the plan (`plan.pdf`) and the
  donations/transparency addendum (`plan-add.pdf`), plus the launch
  safety work in v1.2.0: demonstration centers hidden, unverified mobile
  numbers hidden, pending triage when no verified center exists, center
  management for platform administrators, the password policy, OSM
  attribution and the new logo and app icons.
- **Quality:** every automated gate passes, including the database,
  AI-contract and real-Chrome suites; the public site was checked in real
  Chrome after deployment. See [v1.2.0-notes.md](v1.2.0-notes.md).
- **Open decisions:** [known-limitations.md](known-limitations.md),
  "Decisions still open". The most urgent: add real aid centers, so
  requests stop waiting in triage.

## 2. First day

```bash
npm ci && npm run prisma:generate --workspace server
bash scripts/ci.sh --no-install                 # all gates that need no services (~3 min)
npm run test:database                           # PostgreSQL 16 binaries required (~1 min)
npm run test:browser                            # + Google Chrome (~20 min)
```

Then set up a development database and run the app
([local-development.md](local-development.md)).

## 3. Where things live outside the repository

| What                                    | Where                                                        | Notes                                                                       |
| --------------------------------------- | ------------------------------------------------------------ | --------------------------------------------------------------------------- |
| Development database settings           | `server/.env` (ignored)                                      | `malaz_dev` on the system PostgreSQL (5432)                                 |
| Gemini key and verified models          | `ai/.env` (ignored, mode 600)                                | Never print or commit it                                                    |
| Team preview configuration and secrets  | `~/.config/malaz-preview/`                                   | Includes the Cloudflare tunnel token. The public hostname is in `hostname`. |
| Team preview cluster                    | managed by `scripts/preview/*` (port 55433)                  | Stopped on 4 Dec 2026                                                       |
| Live-AI demo configuration and accounts | `~/.config/malaz-ai-demo/` (`demo.env`, `demo-accounts.tsv`) | Accounts with their passwords; keep private                                 |
| Live-AI demo cluster                    | `~/.local/share/malaz-ai-demo/postgres` (port 55434)         | Port and listen settings in its `postgresql.auto.conf`                      |
| Production access and secrets           | `~/.config/malaaz-production/` on the operator's machine     | Server address, keys, backup identity, secrets backup. Keep private.        |
| Off-site backup copies                  | `~/MalaazOffsiteBackups/` (operator's machine)               | Pulled daily by `~/.local/bin/malaaz-offsite-pull` (user timer)             |

Hand these over through a secure channel, or recreate them. They are not
in Git.

## 4. Environments and their databases

| Environment  | Database        | Migrations                | Data                                                                        | May you modify it?                                 |
| ------------ | --------------- | ------------------------- | --------------------------------------------------------------------------- | -------------------------------------------------- |
| Development  | `malaz_dev`     | 9 of 12 (#10–#12 pending) | Developer data                                                              | Owner's decision; back it up first                 |
| Team preview | `malaz_qa`      | 9 of 12 at the last check | Seed data and demo organization                                             | Only with approval; backup, then migrate           |
| Live-AI demo | `malaz_ai_demo` | 11 of 12                  | Baseline + demo activity (301 donations on 3 Dec, one made through the app) | Preserve; used for presentations                   |
| Tests        | throwaway       | 12                        | Baseline, recreated each run                                                | Created and deleted by the harnesses               |
| Production   | `malaaz` (VPS)  | 12 of 12                  | 495 centers (12 flagged demonstration); real citizen requests from launch   | Only through the release procedure, after a backup |

## 5. Key design decisions (keep them unless you change them deliberately)

1. **Same-origin only.** No CORS. `SameSite=Strict` cookies and a CSRF
   double-submit token for staff.
2. **No citizen accounts or personal fields.** The tracking code is a
   bearer credential; the server stores only its HMAC digest.
3. **The database enforces integrity.** History and audit tables are
   immutable (triggers). The API runs as a least-privilege role that
   can't disable them.
4. **Idempotency everywhere a citizen submits** (requests, donations,
   offline sync), so retries never duplicate.
5. **AI is advisory and optional.** Local rules are always available,
   and remote AI falls back to them on any problem. Provenance is
   stored, and staff decide.
6. **Public statistics are aggregates only.** Donor names are visible to
   platform admins only.
7. **The service worker never caches private data.**
8. **Deployment-agnostic.** No container or provider lock-in;
   configuration is entirely through environment variables.

## 6. Recommended next work, in order

1. **Operate the launch:** add the real aid centers and route the
   pending-triage queue; review the 12 mixed-phone OSM records; change
   any staff password set before v1.2.0.
2. **MFA for platform administrators** (WebAuthn or TOTP) as a reviewed
   change; requirements in security-review §2.2.
3. **Server maintenance window** agreed with the co-hosted project: OS
   updates and the pending reboot; then SSH keys only, once every
   administrator has a key.
4. **Backups:** enable lingering for the off-site pull's user, add a
   second off-site copy, and drill a restore monthly.
5. **Wire `scripts/ci.sh` into a CI service.** Today the gates run on a
   developer machine.
6. **Apply migrations #10–#12** to `malaz_dev` and `malaz_qa`, after a
   backup (B6), before using this branch there.
7. **If more than one API instance is needed:** implement the
   rate-limit store interface (security-review §2.5) or limit at the
   edge.
8. **If Gemini will be used with real citizens:** run the held-out
   evaluation and get the data-processing approval (B7).
9. **Later:**
   - HMAC key rotation (multi-version), which needs review;
   - an automated axe run in the browser suites;
   - weekly aggregation of public daily totals, if decided;
   - a per-account login limit;
   - a dependency refresh once Prisma 7 publishes a fixed `effect`.

## 7. Working rules that kept the project safe

- Never run `prisma migrate reset`, `db push`, `DROP` or `TRUNCATE` on a
  database that holds data. Test on throwaway clusters
  (`tests/lib/throwaway-postgres.sh`).
- **Never use real citizen data in tests or with Gemini.** Use the
  synthetic baseline and synthetic messages.
- **Never print secrets.** Scripts print names only.
  `npm run check:secrets` must pass before every commit.
- **Make focused Conventional Commits,** with the full gate set run
  before each.
- **Kill only processes you started,** identified by their recorded PID
  or listening port. The harnesses do this.

## 8. Documentation map

Start at [README.md](README.md). Deeper references are in `docs/api`,
`docs/database`, `docs/security`, `docs/pwa`, `docs/ai` and
`docs/operations`.
