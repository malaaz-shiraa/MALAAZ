#!/usr/bin/env bash
# PostgreSQL integration suites and the backup/restore drill, on a NEW
# throwaway cluster (never malaz_dev, the preview or the demo).
#
#   npm run test:database                  database suites + backup/restore drill
#   npm run test:database -- --no-drill    database suites only
#   npm run test:database -- --keep        keep logs in the work directory
#
# 1. Creates malaz_migration_rehearsal (the only database name the suites
#    accept), applies every migration, imports the approved datasets and
#    runs all opt-in database suites.
#    The AI service suites also run when ai/.venv exists (fake Gemini only).
# 2. Drill: creates malaz_backup_source, migrates it, imports the approved
#    datasets, backs it up with `db:backup`, restores it into an empty
#    malaz_restore_check with `db:verify-restore` (row counts, migration
#    checksums and immutability triggers must match).
# The cluster is stopped and deleted at the end.
# Optional: MALAZ_PG_BIN, MALAZ_DATABASE_TEST_PG_PORT (55441).
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
# shellcheck source=../lib/throwaway-postgres.sh
. "$ROOT/tests/lib/throwaway-postgres.sh"
PG_PORT="${MALAZ_DATABASE_TEST_PG_PORT:-55441}"
KEEP=0
DRILL=1
for arg in "$@"; do
  case "$arg" in
    --keep) KEEP=1 ;;
    --no-drill) DRILL=0 ;;
    *)
      echo "unknown argument: $arg (--keep, --no-drill)" >&2
      exit 2
      ;;
  esac
done

log() { printf '[database-tests] %s\n' "$*"; }
fail() {
  printf '[database-tests] ERROR: %s\n' "$*" >&2
  exit 1
}

umask 077
WORK="$(mktemp -d "${TMPDIR:-/tmp}/malaz-database-tests.XXXXXX")"
cleanup() {
  local status=$?
  set +e
  throwaway_pg_stop
  if ((KEEP)); then
    rm -rf "$WORK/pgdata" "$WORK"/*.dump
    log "kept logs in $WORK"
  else
    rm -rf "$WORK"
  fi
  exit "$status"
}
trap cleanup EXIT
trap 'exit 130' INT TERM

log "creating a throwaway PostgreSQL cluster on 127.0.0.1:$PG_PORT"
throwaway_pg_start "$WORK" "$PG_PORT" malaz_test_owner || fail "could not start PostgreSQL (see $WORK/postgres.log)"

# Explicit environment; server/.env is never read (dotenv does not override,
# and server scripts run from $WORK).
export NODE_ENV=test AI_PROVIDER=mock CONVERSATION_AI_PROVIDER=mock MALAZ_PREVIEW_MODE=0
export MALAZ_IDEMPOTENCY_HMAC_KEY_VERSION=1 MALAZ_TRACKING_DERIVATION_KEY_VERSION=1
MALAZ_IDEMPOTENCY_HMAC_SECRET="$(openssl rand -base64 32)"
MALAZ_TRACKING_DERIVATION_HMAC_SECRET="$(openssl rand -base64 32)"
MALAZ_IMPORT_TRACKING_HMAC_KEY="$(openssl rand -base64 32)"
export MALAZ_IDEMPOTENCY_HMAC_SECRET MALAZ_TRACKING_DERIVATION_HMAC_SECRET MALAZ_IMPORT_TRACKING_HMAC_KEY

migrate() {
  DATABASE_URL="$1" MALAZ_MIGRATION_DATABASE_URL="$1" \
    bash -c 'cd "$0/server" && "$0/node_modules/.bin/prisma" migrate deploy --config prisma.config.js' "$ROOT" \
    >>"$WORK/migrate.log" 2>&1 || fail "migrations failed (see $WORK/migrate.log; rerun with --keep)"
}

import_datasets() {
  (
    cd "$WORK"
    export DATABASE_URL="$1"
    node "$ROOT/server/scripts/import-datasets.js" apply-initial \
      --confirm-initial-import --tracking-code-version 1 --hmac-key-version 1 >>"$WORK/import.log" 2>&1
    node "$ROOT/server/scripts/import-datasets.js" finance --apply --confirm-finance-import >>"$WORK/import.log" 2>&1
  ) || fail "data import failed (see $WORK/import.log; rerun with --keep)"
}

# ── 1. Database suites ────────────────────────────────────────────────────
throwaway_pg_createdb malaz_migration_rehearsal
REHEARSAL_URL="$(throwaway_pg_url malaz_migration_rehearsal)"
migrate "$REHEARSAL_URL"
# The suites work on top of the approved baseline (for example a real
# imported aid center that holds requests), as on the rehearsal database.
import_datasets "$REHEARSAL_URL"
log "migrations applied: $(psql "$(throwaway_pg_conninfo malaz_migration_rehearsal)" -At -c \
  'select count(*) from _prisma_migrations where finished_at is not null and rolled_back_at is null')"

flags=(
  MALAZ_RUN_IDEMPOTENCY_DATABASE_TESTS=1 MALAZ_RUN_OWNERSHIP_DATABASE_TESTS=1
  MALAZ_RUN_CENTER_STATUS_DATABASE_TESTS=1 MALAZ_RUN_REQUEST_HISTORY_DATABASE_TESTS=1
  MALAZ_RUN_AI_REMOTE_DATABASE_TESTS=1 MALAZ_RUN_TRACKING_SHORT_DATABASE_TESTS=1
  MALAZ_RUN_FINANCE_DATABASE_TESTS=1 MALAZ_RUN_PUBLIC_LAUNCH_DATABASE_TESTS=1
)
if [[ -x "$ROOT/ai/.venv/bin/python" ]]; then
  flags+=(MALAZ_RUN_AI_SERVICE_TESTS=1 MALAZ_RUN_AI_SERVICE_DATABASE_TESTS=1)
else
  log "ai/.venv not found: the AI service suites are skipped (see docs/release/testing-guide.md)"
fi
log "running the database suites"
(cd "$ROOT/server" && env "${flags[@]}" DATABASE_URL="$REHEARSAL_URL" \
  "$ROOT/node_modules/.bin/vitest" run --no-file-parallelism \
  test/idempotency.database.test.js test/center-ownership.database.test.js \
  test/center-status.database.test.js test/request-history.database.test.js \
  test/ai-remote.database.test.js test/ai-service.database.test.js \
  test/tracking-short.database.test.js test/finance.database.test.js \
  test/public-launch.database.test.js test/ai-service.contract.test.js) || fail "database suites failed"

# ── 2. Backup and restore drill ───────────────────────────────────────────
if ((DRILL)); then
  log "backup/restore drill"
  throwaway_pg_createdb malaz_backup_source
  SOURCE_URL="$(throwaway_pg_url malaz_backup_source)"
  migrate "$SOURCE_URL"
  import_datasets "$SOURCE_URL"
  (cd "$WORK" && DATABASE_URL="$SOURCE_URL" node "$ROOT/server/scripts/backup-database.js" "$WORK/source.dump") ||
    fail "backup failed"
  throwaway_pg_createdb malaz_restore_check
  (cd "$WORK" && DATABASE_URL="$SOURCE_URL" RESTORE_DATABASE_URL="$(throwaway_pg_url malaz_restore_check)" \
    node "$ROOT/server/scripts/verify-restore.js" "$WORK/source.dump") || fail "restore verification failed"
fi
log "done"
