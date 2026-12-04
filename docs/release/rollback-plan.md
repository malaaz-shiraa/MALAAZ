# Rollback plan

MALAZ has three independently deployable parts: static web files, the
API, and the database schema. The AI service is optional and stateless.
Roll back in the reverse order of deployment, and never roll back the
database by hand-editing migrations.

## 1. Before every release, record

- the previous release commit or tag and its build artifact
  (`client/dist`, API bundle or `node_modules` snapshot);
- the backup file name taken just before migrating, and that its
  `db:verify-restore` drill passed;
- the migrations the release applies
  (`npm run db:migrate:status --workspace server` before deploying);
- the environment variables that changed.

## 2. Application rollback

### 2.1 Decide first: can the previous API run on the current schema?

**A code-only rollback is safe only if the release being rolled back
applied no migrations.** In that case both API versions expect the same
schema.

**If the release applied migrations, don't assume the previous API works
with the newer schema.** The migrations so far drop and rename nothing,
but an older API can still break a new constraint.

**Known case: rolling back to `v1.1.0-rc.1` or earlier, across migration
`20261203100000_donations_and_request_expenses`.**

- That migration adds `assistance_requests.amount_spent`, with a check
  constraint that allows a value only while the request is `delivered`.
- The current API clears the value when a delivered request is reopened.
- The older API doesn't know the column, so it doesn't clear it. Reopening
  a delivered request that has a recorded expense is then rejected by the
  database.

No older API version has been tested against a newer schema. So, when the
release applied migrations, choose one:

- **Restore the pre-migration backup** together with the previous API
  ([§4](#4-database-rollback)). This is the default.
- **Keep the schema and roll back only the code,** but only after testing
  the previous API against a copy of the current schema in a throwaway
  database (`tests/lib/throwaway-postgres.sh`), including the workflow
  actions that touch the new columns.

### 2.2 Code rollback steps

1. Redeploy the previous API build with the previous environment.
   Graceful SIGTERM drains the new instances. If §2.1 requires the
   pre-migration backup, do [§4](#4-database-rollback) first and start
   the previous API against the restored database.
2. Restore the previous `client/dist`, replacing `index.html` and
   `service-worker.js` **last**. Browsers pick up the old version at the
   next update prompt. The service worker never caches API data, so no
   stale private data remains.
3. Check `/api/v1/health/ready` and repeat the smoke test from the
   [production checklist](production-checklist.md) (C7).

## 3. AI rollback

Set `AI_PROVIDER=mock` and `CONVERSATION_AI_PROVIDER=mock`, then restart
the API. The local rules take over immediately, with no data impact. Stop
the AI service afterwards if needed. See [ai-operations.md](ai-operations.md) §2.

## 4. Database rollback

Use this when data is damaged, or when a migration must be undone. That
includes rolling the API back to a version that hasn't been shown to work
with the newer schema (§2.1):

1. Stop writes: stop the API or put the proxy into maintenance.
2. Keep the current database as it is, for investigation. **Restore into
   a new database** from the pre-release backup
   ([database-operations.md](database-operations.md) §5, "Real recovery").
3. Re-run `runtime-role.sql`, point `DATABASE_URL` and
   `MALAZ_MIGRATION_DATABASE_URL` at the restored database, and start
   the **previous** API version.
4. **Data written between the backup and the rollback is lost** from the
   restored copy: requests, status changes, donations. Export it from
   the kept database with SQL and re-enter it deliberately. The tables
   to check are:
   - `assistance_requests`;
   - `request_status_history`;
   - `donations`;
   - the idempotency tables.

   Citizens who received tracking codes in that window must still be
   able to track them, so re-insert those requests rather than ask
   them to resubmit.

5. With point-in-time recovery from the hosting provider, restore to
   just before the faulty migration instead. That loses far less.

A failed migration (Prisma marks it failed): see
[database-operations.md](database-operations.md) §3. Fix it forward, or
restore and use `prisma migrate resolve --rolled-back`.

## 5. Secrets

- **Rolling back code never requires a new HMAC secret.** Never rotate
  them as part of a rollback: tracking codes depend on them.
- **If a secret leaked:** revoke the Gemini key at Google. Rotate
  `MALAZ_AI_SERVICE_TOKEN`, and the matching `*_REMOTE_API_KEY` values,
  together on both services. Revoke staff sessions
  (`POST /api/v1/admin/staff/:id/revoke-sessions`, or
  `UPDATE staff_sessions SET revoked_at = now()` as the owner). Rotating
  the tracking key needs code changes first
  ([known-limitations.md](known-limitations.md)).

## 6. Local stacks

- **Team preview:** `scripts/preview/stop.sh`, then
  `git checkout <previous>`, then `scripts/preview/start.sh --rebuild`.
  Its database only moves forward, so restore it from its own backup if
  ever needed.
- **Demo:** the same pattern, with `scripts/demo/ai-demo.sh stop` and
  `start --rebuild`.
