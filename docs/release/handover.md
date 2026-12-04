# Project handover

For the engineer or team taking over MALAZ. Read this first, then
[architecture.md](architecture.md) and
[known-limitations.md](known-limitations.md).

## 1. State of the project

- **Branch:** `feature/citizen-chatbot-floating-widget`.
  - It has been pushed to the GitHub remote `origin`.
  - It is not merged into `main`, and `main` isn't on GitHub.
- **Current release candidate:** `v1.2.0-rc.1`.
  - It's an annotated tag on commit `7dc9819`, and it exists on GitHub.
  - Its notes are in [v1.2.0-rc.1-notes.md](v1.2.0-rc.1-notes.md).
  - The GitHub Release for it has **not** been published yet.
  - It's a release candidate, not a production release.
- **Earlier candidates:** `v1.0.0-rc.1` and `v1.1.0-rc.1`. Both tags are
  also on GitHub.
- **Features:** complete for the plan (`plan.pdf`) and the
  donations/transparency addendum (`plan-add.pdf`). These cover citizen
  requests through the form and the chatbot, tracking, centers and
  maps, the emergency guide, offline queueing, the staff workflow with
  RBAC and organization isolation, donations, finance dashboards and
  public transparency.
- **Quality:** every automated gate passes, including database,
  AI-contract and real-Chrome suites run from the repository. See
  [README.md](README.md) for the numbers.
- **Production:** **not ready.** It's blocked by decisions and hosting,
  not by known defects. See the blockers B1–B8 in known-limitations.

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

Hand these over through a secure channel, or recreate them. They are not
in Git.

## 4. Environments and their databases

| Environment  | Database        | Migrations                 | Data                                                                        | May you modify it?                       |
| ------------ | --------------- | -------------------------- | --------------------------------------------------------------------------- | ---------------------------------------- |
| Development  | `malaz_dev`     | 9 of 11 (#10, #11 pending) | Developer data                                                              | Owner's decision; back it up first       |
| Team preview | `malaz_qa`      | 9 of 11 at the last check  | Seed data and demo organization                                             | Only with approval; backup, then migrate |
| Live-AI demo | `malaz_ai_demo` | 11 of 11                   | Baseline + demo activity (301 donations on 3 Dec, one made through the app) | Preserve; used for presentations         |
| Tests        | throwaway       | 11                         | Baseline, recreated each run                                                | Created and deleted by the harnesses     |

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

1. **Close the decision blockers** B2, B3, B4 and B8 with product, legal
   and security (each is small to implement afterwards):
   - ODbL attribution line on the center pages;
   - phone policy for clinic records;
   - password minimum of 12 characters plus a common-password check;
   - the production data plan.
2. **Choose hosting** (B1). Then implement the deployment from
   [deployment-guide.md](deployment-guide.md): proxy headers including
   CSP (run the browser suites with it), backups, secrets, supervision,
   logging. Wire `scripts/ci.sh` into the chosen CI service.
3. **Apply migrations #10 and #11** to `malaz_dev` and `malaz_qa`, after
   a backup (B6), before deploying this branch to the preview.
4. **If more than one API instance is needed:** implement the
   rate-limit store interface (security-review §2.5) or limit at the
   edge.
5. **If Gemini will be used with real citizens:** run the held-out
   evaluation and get the data-processing approval (B7).
6. **Later:**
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
