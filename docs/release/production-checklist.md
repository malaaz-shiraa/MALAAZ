# Production checklist

Work through it in order. An unchecked item in sections A–C blocks the
launch. "Owner" is the role that has to act or approve.

## A. Decisions (before any infrastructure work)

| #   | Item                                                                                                                                                                                           | Owner             | Reference                                           |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------- | --------------------------------------------------- |
| A1  | Choose the hosting model: PaaS, VMs or containers, managed PostgreSQL or not, region.                                                                                                          | Engineering lead  | [deployment-guide.md](deployment-guide.md)          |
| A2  | OSM data: approve the ODbL attribution wording and placement; decide on the 29 mobile-like clinic and hospital phone numbers.                                                                  | Product + legal   | [security-review.md](security-review.md) §3         |
| A3  | Staff password policy (minimum length, MFA for platform admins).                                                                                                                               | Security          | security-review §2.2                                |
| A4  | Public daily donation totals: keep, merge low-volume days, or switch to weekly.                                                                                                                | Product + privacy | security-review §2.4                                |
| A5  | AI mode at launch: local rules only (recommended until A6 and A7) or Gemini.                                                                                                                   | Product           | [ai-operations.md](ai-operations.md)                |
| A6  | If Gemini: approve data processing (paid tier, region, retention, no training) and the quota plan.                                                                                             | Privacy + finance | ai-operations §5–6                                  |
| A7  | If Gemini: run the held-out evaluation and accept its results.                                                                                                                                 | AI team + product | `docs/ai/assessment-service.md` §8                  |
| A8  | Production data: start from an empty database with the OSM centers and the guide only, or also load the synthetic demo requests and donations. The synthetic data should not go to production. | Product           | [database-operations.md](database-operations.md) §2 |
| A9  | Donations are recorded, not collected. Confirm the manual payment process and the wording shown to donors. No payment gateway exists.                                                          | Product + finance | [known-limitations.md](known-limitations.md)        |
| A10 | Personal-data retention periods for requests, logs and backups.                                                                                                                                | Privacy           | `docs/security/data-retention.md`                   |

## B. Infrastructure (after A1)

| #   | Item                                                                                                                                                      | Check                                                             |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| B1  | PostgreSQL 16 provisioned, private network only, owner and runtime roles created.                                                                         | `ALTER TABLE … DISABLE TRIGGER …` fails as the runtime role.      |
| B2  | Automated encrypted backups, at least daily, kept 30 days, off-site; PITR if available.                                                                   | A restore drill passes (`db:verify-restore`).                     |
| B3  | Secret store holds the database URLs, the 3 HMAC secrets plus versions, the AI token and the Gemini key (if used). HMAC secrets are backed up separately. | No `.env` file on servers.                                        |
| B4  | One HTTPS origin: TLS, HTTP→HTTPS redirect, HSTS, the CSP and headers from security-review §4, `/api` proxied, `TRUST_PROXY` = hop count.                 | `curl -I` shows the headers; client IPs appear correctly in logs. |
| B5  | API: one instance (or a shared rate-limit store or edge limits first), supervised, SIGTERM on stop, readiness on `/api/v1/health/ready`.                  | Kill test: the process restarts and readiness gates traffic.      |
| B6  | AI service (if used): private network only, token set, `GEMINI_ENABLED` as decided in A5.                                                                 | `/health` with the token reports the expected Gemini state.       |
| B7  | Log collection and retention; alerts on 5xx rate, readiness failures and the AI fallback rate.                                                            | A test alert fires.                                               |
| B8  | Scheduled jobs: backup (daily), `db:cleanup-idempotency -- --confirm-idempotency-cleanup` (weekly).                                                       | First runs succeed.                                               |

## C. Release

| #   | Item                                                                                                                                                                            | Check                                         |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| C1  | Release commit tagged. `bash scripts/ci.sh --database --browser` passes on a clean checkout.                                                                                    | CI log                                        |
| C2  | Database created and migrated (all 11), runtime role granted, constraints verified (`db:verify-constraints`).                                                                   | Command output                                |
| C3  | Data imported as decided in A8 (`data:apply-initial`; `data:finance` only if approved).                                                                                         | Counts as expected                            |
| C4  | First platform administrator created (`staff:bootstrap`). Organizations, accounts and center ownership set up through the admin UI.                                             | Admin login works                             |
| C5  | `NODE_ENV=production`, `MALAZ_TRACKING_CODE_FORMAT=long`, `MALAZ_PREVIEW_MODE=0`.                                                                                               | The startup log shows no configuration error. |
| C6  | API and static files deployed; `index.html` and `service-worker.js` served `no-cache`.                                                                                          | Hard reload shows the new version.            |
| C7  | Smoke test: readiness; citizen request → tracking code → lookup; staff login → accept → deliver with an expense; donation; `/transparency`. Then cancel or label the test data. | All succeed                                   |
| C8  | ODbL attribution visible on the center pages (per A2).                                                                                                                          | Visual check                                  |
| C9  | A rollback point recorded: previous build, last backup name, migration list.                                                                                                    | [rollback-plan.md](rollback-plan.md)          |

## D. After launch (first week)

- Check the logs daily: 5xx, 429s (rate limits too tight or `TRUST_PROXY` wrong), and AI fallbacks.
- Verify that the first scheduled backup restores (drill).
- Review staff accounts and memberships, and revoke the bootstrap credentials if they were shared.
- Confirm the public statistics contain only aggregates, using the key scan in `tests/browser/e2e.mjs` as a model.
