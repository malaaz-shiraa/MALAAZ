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

## 2. Application rollback (no schema change involved)

1. Redeploy the previous API build with the previous environment.
   Graceful SIGTERM drains the new instances.
2. Restore the previous `client/dist`, replacing `index.html` and
   `service-worker.js` **last**. Browsers pick up the old version at the
   next update prompt. The service worker never caches API data, so no
   stale private data remains.
3. Check `/api/v1/health/ready` and repeat the smoke test from the
   [production checklist](production-checklist.md) (C7).

Every migration so far is **additive** (new tables, columns,
constraints and triggers), so the previous API version runs against a
newer schema. Prefer this path: roll back the code and leave the schema.

## 3. AI rollback

Set `AI_PROVIDER=mock` and `CONVERSATION_AI_PROVIDER=mock`, then restart
the API. The local rules take over immediately, with no data impact. Stop
the AI service afterwards if needed. See [ai-operations.md](ai-operations.md) §2.

## 4. Database rollback

Only when data is damaged, or a migration must be undone and the code
rollback above isn't enough:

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
