# Initial migration readiness

## Status

**DEVELOPMENT MIGRATION COMPLETE**

The managed initial migration was successfully rehearsed on the dedicated
`malaz_migration_rehearsal` PostgreSQL 16 database on November 26, 2026. The
rehearsal database was empty before deployment. `malaz_dev` was not migrated.
After the rehearsal passed, the same managed migration was explicitly approved,
applied to `malaz_dev`, and verified there. No dataset has been imported.

## Official migration

- Managed path:
  `server/prisma/migrations/20261126170000_initial/migration.sql`
- Prisma migration lock:
  `server/prisma/migrations/migration_lock.toml`
- Provider: `postgresql`
- Review reference retained at:
  `server/prisma/proposed-migrations/0001_initial/migration.sql`

The managed and proposed files have identical executable SQL. The only difference
is the fourth comment: the proposal says it is outside `prisma/migrations`, while
the managed file identifies itself as the official migration pending rehearsal.
Removing comments and blank lines produces byte-identical content.

Both representations contain nine tables, eight enum types, 37 manual `CHECK`
constraints, 12 foreign keys, 18 indexes, the same defaults, and the same
referential actions. Neither contains destructive or data-manipulation SQL.

## Expected CHECK constraint manifest

The explicit, version-controlled manifest is in
`server/scripts/verify-database-constraints.js`.

### `centers` (8)

1. `centers_source_id_nonempty_check`
2. `centers_name_nonempty_check`
3. `centers_latitude_range_check`
4. `centers_longitude_range_check`
5. `centers_governorate_nonempty_check`
6. `centers_city_nonempty_check`
7. `centers_source_nonempty_check`
8. `centers_updated_after_created_check`

### `assistance_requests` (8)

1. `assistance_requests_source_id_nonempty_check`
2. `assistance_requests_tracking_digest_length_check`
3. `assistance_requests_tracking_code_version_check`
4. `assistance_requests_hmac_key_version_check`
5. `assistance_requests_text_nonempty_check`
6. `assistance_requests_people_count_check`
7. `assistance_requests_priority_pair_check`
8. `assistance_requests_updated_after_created_check`

### `staff_users` (4)

1. `staff_users_username_normalized_check`
2. `staff_users_display_name_nonempty_check`
3. `staff_users_password_hash_nonempty_check`
4. `staff_users_updated_after_created_check`

### `request_status_history` (2)

1. `request_status_history_status_changed_check`
2. `request_status_history_terminal_reason_check`

### `center_status_history` (2)

1. `center_status_history_status_changed_check`
2. `center_status_history_unavailable_note_check`

### `request_assignment_history` (2)

1. `request_assignment_history_center_changed_check`
2. `request_assignment_history_reason_nonempty_check`

### `request_priority_overrides` (2)

1. `request_priority_overrides_score_changed_check`
2. `request_priority_overrides_reason_nonempty_check`

### `ai_assessments` (3)

1. `ai_assessments_provider_nonempty_check`
2. `ai_assessments_people_count_check`
3. `ai_assessments_result_shape_check`

### `dataset_import_runs` (6)

1. `dataset_import_runs_dataset_name_nonempty_check`
2. `dataset_import_runs_sha256_check`
3. `dataset_import_runs_record_count_check`
4. `dataset_import_runs_inserted_count_check`
5. `dataset_import_runs_updated_count_check`
6. `dataset_import_runs_completed_after_started_check`

## Constraint verification

Run against the explicitly selected database:

```bash
npm run db:verify-constraints --workspace server
```

The verifier performs only a catalog `SELECT`. It joins `pg_constraint`,
`pg_class`, and `pg_namespace` for the `public` schema. For every manifest entry
it verifies:

- exact constraint name;
- exact target table;
- `contype = 'c'`;
- `convalidated = true`;
- the constraint is not unexpectedly `NO INHERIT`;
- a normalized definition equal to the explicit expected definition;
- exactly one matching definition;
- no differently named duplicate of an expected table/definition pair.

The manifest is not generated from the database. Failures report constraint and
table names without printing connection details.

PostgreSQL 16 has no separate disable/enable flag for ordinary table `CHECK`
constraints: a present constraint is enforced for new rows. The verifier treats
the expected `contype = 'c'`, `convalidated = true`, and absence of `NO INHERIT`
as the required enabled and fully validated state.

## Custom SQL and Prisma drift

Prisma's datamodel represents the tables, enums, fields, relations, indexes, and
defaults, but it does not declare these 37 checks. Therefore:

- `prisma validate` cannot validate them;
- `prisma generate` cannot recreate them;
- a fresh `migrate diff --from-empty --to-schema` omits them;
- `db push` must not be used as the deployment migration mechanism.

The managed migration SQL is the source of truth for the initial constraints.
Applied migrations are immutable. Every future generated migration must be
reviewed for table rebuilds or constraint removal, and the verifier must run
after every migration rehearsal and deployment. New or changed custom checks
require a new reviewed SQL migration and a corresponding manifest update.

## Disposable PostgreSQL 16 rehearsal

### Rehearsal result

- Positively verified target: `malaz_migration_rehearsal`.
- Database owner and connected role: `malaz_app`.
- Pre-migration public tables/enums/constraints: `0/0/0`.
- `prisma migrate deploy`: passed.
- `prisma migrate status`: schema up to date; one applied migration.
- Application tables: 9, all empty.
- Prisma metadata tables: 1 (`_prisma_migrations`).
- Enum types: 8.
- CHECK constraints: 37/37 present and validated; verifier passed.
- Foreign keys: 12 with the reviewed actions.
- Indexes: 28 total: 18 reviewed unique/query indexes and 10 expected primary-key indexes, including Prisma metadata.
- UUID primary-key defaults: 9/9 use `gen_random_uuid()`.
- Unexpected public sequences, views, materialized views, foreign tables, and routines: none.
- Role flags: login enabled; superuser, `CREATEDB`, `CREATEROLE`, and replication disabled.
- `malaz_dev` was not modified during the rehearsal itself.

The verifier manifest was adjusted only for PostgreSQL's normalized rendering of
coordinate `BETWEEN` checks as equivalent `>=`/`<=` expressions and quoted
negative numeric literals. The migration SQL and constraint semantics did not
change.

### Administrative preparation

An administrator may prepare a disposable database without granting `CREATEDB`
to `malaz_app`:

```sql
CREATE DATABASE malaz_migration_rehearsal OWNER malaz_app;
```

Execute that statement interactively as PostgreSQL administrator. Do not place
an administrator or application password in shell history, scripts,
documentation, or Git. The disposable database must be empty and must not be
`malaz_dev`.

The developer can then select it for one shell without changing `server/.env`:

```bash
cd server
read -rsp "Disposable malaz_app password: " MALAZ_REHEARSAL_PASSWORD
echo
export DATABASE_URL="postgresql://malaz_app:${MALAZ_REHEARSAL_PASSWORD}@127.0.0.1:5432/malaz_migration_rehearsal?schema=public"
unset MALAZ_REHEARSAL_PASSWORD
```

Before deployment, confirm the selected database name without printing the URL:

```bash
psql "$DATABASE_URL" -X -Atqc 'select current_database()'
```

It must return exactly `malaz_migration_rehearsal`. Then rehearse:

```bash
npx prisma migrate deploy
npx prisma migrate status
npm run db:verify-constraints
```

Use read-only catalog queries to verify nine application tables, eight enum
types, 37 validated checks, 12 foreign keys, and 18 indexes. Confirm that the
constraint verifier passes. Finally clear the disposable credential:

```bash
unset DATABASE_URL
```

Dropping the disposable database is a separate administrator action after the
rehearsal evidence has been reviewed; it is not part of this preparation task.

## Required post-migration checks

1. `prisma migrate status` reports the managed migration applied with no drift.
2. Exactly nine MALAZ tables exist in `public` (excluding Prisma's migration
   metadata table).
3. Exactly eight approved enum types exist.
4. All 37 manifest checks exist, have the expected table/definition, and are
   validated.
5. All 12 foreign keys have the reviewed referential actions.
6. All 18 expected unique/query indexes exist.
7. UUID defaults resolve to `gen_random_uuid()` and timestamps use
   `timestamptz(6)`.
8. Prisma Client generation, JavaScript ESM import, and `SELECT 1` still pass.
9. No source dataset is imported during migration rehearsal.
10. Dataset hashes and `plan.pdf` remain unchanged.

The rehearsal passed, and the same managed migration was subsequently applied to
`malaz_dev` under separate explicit approval. Prisma reports the development
schema up to date; all nine application tables remain empty.
