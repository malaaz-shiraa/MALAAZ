# Database operations

PostgreSQL 16, managed through Prisma 7 migrations in
`server/prisma/migrations/`. Schema design and business rules are covered
in `docs/database/`; this page holds the operating procedures.

**Rules that apply everywhere**

- Never run `prisma migrate reset`, `prisma db push`, `DROP` or
  `TRUNCATE` against a database that holds real or demo data. The scripts
  in this repository never do.
- Take and verify a backup before every migration.
- Never edit an applied migration. Checksums are checked by Prisma and by
  the restore verifier.

## 1. Migration history

| #   | Migration                                       | Adds                                                                 |
| --- | ----------------------------------------------- | -------------------------------------------------------------------- |
| 1   | `20261126170000_initial`                        | Centers, requests, guide, status history, import runs                |
| 2   | `20261127183000_idempotency_foundation`         | Request idempotency records                                          |
| 3   | `20261128120000_staff_authentication`           | Staff users, organizations, memberships, sessions                    |
| 4   | `20261128190000_administrative_audit`           | Administrative audit log                                             |
| 5   | `20261128200000_immutable_administrative_audit` | Immutability triggers on the audit log                               |
| 6   | `20261128213000_center_ownership_history`       | Center ownership history                                             |
| 7   | `20261129130000_staff_password_reset_audit`     | Password reset audit                                                 |
| 8   | `20261130090000_center_status_audit`            | Center status history                                                |
| 9   | `20261201090000_immutable_request_history`      | Immutability triggers on request histories                           |
| 10  | `20261203100000_donations_and_request_expenses` | `donations`, `assistance_requests.amount_spent`, finance constraints |
| 11  | `20261203120000_donation_idempotency`           | Donation idempotency records                                         |

`server/prisma/proposed-migrations/0001_initial` is a historical draft. It
is **not** applied and Prisma ignores it.

The history is linear and consistent. On 4 Dec 2026 a fresh database took
all 11 migrations (`tests/database/run.sh`), the constraint verifier found
all 60 expected constraints and triggers, and `prisma validate` passed.

### Status of the known environments (checked 4 Dec 2026, read-only)

| Environment       | Database                     | Applied                                                                                          | Pending                                                                               |
| ----------------- | ---------------------------- | ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------- |
| Local development | `malaz_dev` (port 5432)      | 9                                                                                                | **#10 and #11** (donations). Finance features fail there until they are applied.      |
| Team preview      | `malaz_qa` (port 55433)      | 9 at the last check (3 Dec); the cluster was stopped on 4 Dec and was not started for this check | **#10 and #11** must be applied before the current branch is deployed to the preview. |
| Live-AI demo      | `malaz_ai_demo` (port 55434) | 11                                                                                               | none                                                                                  |

These migrations were deliberately **not** applied during the release
preparation. Apply them with the procedure in §3, after a verified backup
and with approval.

## 2. Setting up a new database

1. **Create an owner role and an empty database.** The owner runs
   migrations.
2. **Apply migrations as the owner:**
   ```bash
   DATABASE_URL=postgresql://owner@host/db npm run db:migrate:deploy --workspace server
   ```
3. **Create the least-privilege runtime role.** This is the role the API
   uses, and it can't disable triggers. Run as a superuser, and re-run
   after every migration:
   ```bash
   psql -d <db> -v owner=<owner> -v runtime=<runtime> -f server/scripts/sql/runtime-role.sql
   psql -d <db> -c '\password <runtime>'
   ```
   Set `DATABASE_URL` to the runtime role and `MALAZ_MIGRATION_DATABASE_URL`
   to the owner.
4. **Prove it:**
   ```bash
   psql "$DATABASE_URL" -c 'ALTER TABLE request_status_history DISABLE TRIGGER request_status_history_immutable'
   ```
   This must fail with "must be owner".
5. **Import data** (empty database only):
   - `npm run data:apply-initial --workspace server -- --confirm-initial-import --tracking-code-version 1 --hmac-key-version 1`
   - optionally, the synthetic donations and expenses:
     `npm run data:finance --workspace server -- --apply --confirm-finance-import`.
     Without `--apply` it is a read-only dry run. **Decide whether a
     production database should contain this synthetic finance baseline.**
     It is demo data.
   - Validate the sources without writing:
     `npm run data:validate --workspace server`.
6. **Create the first administrator:**
   ```bash
   npm run staff:bootstrap --workspace server -- <username> "<display name>"
   ```
   This needs an interactive terminal and works only if no platform
   administrator exists yet. Lost password:
   `npm run staff:reset-password --workspace server`.
7. **Check it:**
   - `npm run db:check --workspace server` (connectivity);
   - `npm run db:verify-constraints --workspace server`;
   - `GET /api/v1/health/ready`.

The imported data comes from `data/source/`:

- 495 centers (483 from OpenStreetMap, 12 manual);
- 200 synthetic requests;
- 31 guide articles;
- 300 synthetic donations (`donations.json`).

Requests, donations and aid-center details are synthetic; hospitals,
clinics and water points are real OpenStreetMap places. Hashes and counts
are pinned in `server/src/modules/imports/imports.schemas.js`. See
`data/README.md`.

The format is defined in `data/schemas/malaz-data-schema.md`; the field
notes are in `docs/data-dictionary/`.

## 3. Applying migrations to an existing database

```bash
# 0. Maintenance window recommended: the donation migrations add columns and constraints.
npm run db:backup --workspace server -- /secure/malaz-$(date +%Y%m%d-%H%M).dump        # 1. backup
RESTORE_DATABASE_URL=postgresql://…/malaz_restore_check \
  npm run db:verify-restore --workspace server -- /secure/malaz-….dump                # 2. prove the backup
npm run db:migrate:status --workspace server                                         # 3. see what is pending (read-only)
npm run db:migrate:deploy --workspace server                                         # 4. apply (owner role)
psql -d <db> -v owner=<owner> -v runtime=<runtime> -f server/scripts/sql/runtime-role.sql   # 5. re-grant
npm run db:verify-constraints --workspace server                                     # 6. verify
curl -fsS https://<host>/api/v1/health/ready                                          # 7. ready
```

`migrate deploy` only applies committed migrations, in order. It never
generates or resets anything.

**If a migration fails part-way**, Prisma marks it failed and refuses
further deploys. Do not edit the migration:

1. Inspect the error.
2. Restore the backup into a new database, or fix the data.
3. Mark the migration with
   `prisma migrate resolve --rolled-back <name>` (or `--applied` if
   you finished it by hand and verified it).
4. Deploy again.

## 4. Backups

```bash
npm run db:backup --workspace server -- /secure/path/malaz-YYYYMMDD.dump
```

- Uses `pg_dump --format=custom --no-owner --no-privileges` and writes
  mode 600. It refuses to overwrite a file.
- Uses `DATABASE_URL`. The runtime role can read every table; the owner
  works too.
- **The dump contains request text (possibly sensitive) and staff
  password hashes.** Encrypt it and keep it off-site with restricted
  access.
- Use a `pg_dump` with the same or a newer major version than the server.
- Scheduling, retention, encryption and point-in-time recovery (WAL
  archiving) depend on the hosting choice. See
  [deployment-guide.md](deployment-guide.md). Minimum: a daily logical
  backup, retained for 30 days, plus one before every migration.

## 5. Restore

**Verification drill.** Run it routinely; it never touches the source
database.

```bash
createdb malaz_restore_check                       # must be EMPTY and its name must contain "restore"
RESTORE_DATABASE_URL=postgresql://…/malaz_restore_check \
  npm run db:verify-restore --workspace server -- /secure/path/malaz-YYYYMMDD.dump
```

The verifier refuses a target that is the source or not empty. After
restoring, it compares:

- the row count of every table;
- the applied migrations and their checksums;
- the immutability triggers.

Do this against a quiet source.

**Automated drill.** `npm run test:database` performs the full cycle in a
throwaway cluster:

1. migrate;
2. import;
3. `db:backup`;
4. `db:verify-restore`.

It passed on 4 Dec 2026 (see the handover report).

**Real recovery** (the production database is lost or corrupted):

1. Stop the API, or take it out of the load balancer.
2. Create a **new** database. Never restore over the damaged one; keep it
   for investigation.
3. Restore into it:
   ```bash
   pg_restore --no-owner --no-privileges -d <new db> <dump>
   ```
4. Run `runtime-role.sql` for the new database and set the runtime
   password.
5. Point `DATABASE_URL` and `MALAZ_MIGRATION_DATABASE_URL` at it.
6. Run `npm run db:migrate:status --workspace server`. Expect no pending
   migrations, unless the backup predates a migration; then deploy.
7. Start the API and check `/health/ready`. Check a known tracking code,
   which needs the **same HMAC keys** as before.

## 6. Routine maintenance

| Task                              | Command                                                                              | When                                                                                 |
| --------------------------------- | ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------ |
| Purge expired idempotency records | `npm run db:cleanup-idempotency --workspace server -- --confirm-idempotency-cleanup` | Weekly. Deletes request and donation idempotency records older than 90 days.         |
| Health                            | `GET /api/v1/health/ready`                                                           | Continuously, from the load balancer.                                                |
| Expired staff sessions            | Rejected automatically; rows remain (small)                                          | Optional periodic `DELETE` of rows with `expires_at < now() - 30 days` by the owner. |
| VACUUM and ANALYZE                | PostgreSQL autovacuum                                                                | Default settings are enough at the current scale.                                    |

## 7. Deleting personal data

History tables are immutable, so the API offers no deletion. A data-subject
deletion is an owner-level operator procedure:
`docs/security/data-retention.md`.
