#!/usr/bin/env bash
# Browser tests in real Chrome against a production build of MALAZ.
#
#   npm run test:browser                       all suites
#   npm run test:browser -- e2e overlap        selected suites (e2e, responsive, overlap)
#   npm run test:browser -- --keep             keep the work directory (logs, screenshots)
#
# Everything runs on loopback in a NEW throwaway PostgreSQL cluster created
# in a temporary directory (initdb), with its own random password and HMAC
# keys. No existing database is read or written: not malaz_dev, the team
# preview (malaz_qa) or the demo. The cluster is stopped and deleted at the
# end. AI providers are forced to MALAZ's local ones: nothing reaches Gemini.
#
# Requirements: PostgreSQL 16 server binaries (initdb, pg_ctl) and psql,
# Google Chrome (or MALAZ_CHROME_PATH), `npm install` done.
# Optional overrides: MALAZ_PG_BIN, MALAZ_CHROME_PATH, MALAZ_BROWSER_WIDTHS,
# MALAZ_BROWSER_PG_PORT (55440), MALAZ_BROWSER_API_PORT (3290),
# MALAZ_BROWSER_WEB_PORT (4290).
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
HERE="$ROOT/tests/browser"
PG_PORT="${MALAZ_BROWSER_PG_PORT:-55440}"
API_PORT="${MALAZ_BROWSER_API_PORT:-3290}"
WEB_PORT="${MALAZ_BROWSER_WEB_PORT:-4290}"
DB_NAME=malaz_browser_test
DB_USER=malaz_browser_owner
KEEP=0
SUITES=()
for arg in "$@"; do
  case "$arg" in
    --keep) KEEP=1 ;;
    e2e | responsive | overlap) SUITES+=("$arg") ;;
    *)
      echo "unknown argument: $arg (suites: e2e responsive overlap; --keep)" >&2
      exit 2
      ;;
  esac
done
((${#SUITES[@]})) || SUITES=(e2e overlap responsive)

log() { printf '[browser-tests] %s\n' "$*"; }
fail() {
  printf '[browser-tests] ERROR: %s\n' "$*" >&2
  exit 1
}

# shellcheck source=../lib/throwaway-postgres.sh
. "$ROOT/tests/lib/throwaway-postgres.sh"
[[ -d "$ROOT/node_modules/playwright-core" ]] || fail "run npm install first (playwright-core missing)"
for port in "$API_PORT" "$WEB_PORT"; do
  throwaway_port_in_use "$port" && fail "port $port is already in use; set MALAZ_BROWSER_*_PORT"
done

umask 077
WORK="$(mktemp -d "${TMPDIR:-/tmp}/malaz-browser-tests.XXXXXX")"
API_PID=""
WEB_PID=""

cleanup() {
  local status=$?
  set +e
  # Only processes this script started, identified by their recorded PIDs.
  for pid in "$WEB_PID" "$API_PID"; do
    [[ -n "$pid" ]] && kill "$pid" 2>/dev/null && wait "$pid" 2>/dev/null
  done
  throwaway_pg_stop
  if ((KEEP)); then
    # The cluster and its throwaway credentials go; logs and screenshots stay.
    rm -rf "$WORK/pgdata" "$WORK/pgpass" "$WORK/accounts.tsv"
    log "kept logs and screenshots in $WORK"
  else
    rm -rf "$WORK"
  fi
  exit "$status"
}
trap cleanup EXIT
trap 'exit 130' INT TERM

log "work directory: $WORK"
log "creating a throwaway PostgreSQL cluster on 127.0.0.1:$PG_PORT"
throwaway_pg_start "$WORK" "$PG_PORT" "$DB_USER" || fail "could not start PostgreSQL (see $WORK/postgres.log)"
throwaway_pg_createdb "$DB_NAME"

DATABASE_URL="$(throwaway_pg_url "$DB_NAME")"
# Complete, explicit environment: every value comes from here, never from
# server/.env (server processes run from $WORK, and dotenv never overrides).
export DATABASE_URL MALAZ_MIGRATION_DATABASE_URL="$DATABASE_URL"
export NODE_ENV=production HOST=127.0.0.1 PORT="$API_PORT" TRUST_PROXY=1
export AI_PROVIDER=mock CONVERSATION_AI_PROVIDER=mock MALAZ_TRACKING_CODE_FORMAT=long
export MALAZ_PREVIEW_MODE=0 MALAZ_BROWSER_TEST=1
export MALAZ_IDEMPOTENCY_HMAC_KEY_VERSION=1 MALAZ_TRACKING_DERIVATION_KEY_VERSION=1
MALAZ_IDEMPOTENCY_HMAC_SECRET="$(openssl rand -base64 32)"
MALAZ_TRACKING_DERIVATION_HMAC_SECRET="$(openssl rand -base64 32)"
MALAZ_IMPORT_TRACKING_HMAC_KEY="$(openssl rand -base64 32)"
export MALAZ_IDEMPOTENCY_HMAC_SECRET MALAZ_TRACKING_DERIVATION_HMAC_SECRET MALAZ_IMPORT_TRACKING_HMAC_KEY

log "applying migrations"
(cd "$ROOT/server" && "$ROOT/node_modules/.bin/prisma" migrate deploy --config prisma.config.js >"$WORK/migrate.log" 2>&1) ||
  fail "migrations failed (see $WORK/migrate.log; rerun with --keep)"
log "importing the approved datasets (centers, requests, guide, finance)"
(
  cd "$WORK"
  node "$ROOT/server/scripts/import-datasets.js" apply-initial \
    --confirm-initial-import --tracking-code-version 1 --hmac-key-version 1 >"$WORK/import.log" 2>&1
  node "$ROOT/server/scripts/import-datasets.js" finance --apply --confirm-finance-import >>"$WORK/import.log" 2>&1
) || fail "data import failed (see $WORK/import.log; rerun with --keep)"
(cd "$WORK" && node "$HERE/provision.mjs" "$WORK/accounts.tsv") || fail "provisioning failed"

log "building the client (production build)"
(cd "$ROOT/client" && node "$ROOT/node_modules/vite/bin/vite.js" build --outDir "$WORK/web" --emptyOutDir >"$WORK/build.log" 2>&1) ||
  fail "client build failed (see $WORK/build.log; rerun with --keep)"

start_api() {
  (cd "$WORK" && exec node "$ROOT/server/src/server.js" >>"$WORK/api.log" 2>&1) &
  API_PID=$!
}
stop_api() {
  if [[ -n "$API_PID" ]]; then
    kill "$API_PID" 2>/dev/null || true
    wait "$API_PID" 2>/dev/null || true
  fi
  API_PID=""
}
wait_for() {
  local url=$1
  for _ in $(seq 1 60); do
    curl -fsS -o /dev/null "$url" 2>/dev/null && return 0
    sleep 0.5
  done
  fail "$url did not become ready"
}

start_api
(cd "$ROOT/client" && MALAZ_PREVIEW_API_ORIGIN="http://127.0.0.1:$API_PORT" exec node "$ROOT/node_modules/vite/bin/vite.js" preview \
  --config vite.preview.config.js --outDir "$WORK/web" --host 127.0.0.1 --port "$WEB_PORT" --strictPort >"$WORK/web.log" 2>&1) &
WEB_PID=$!
wait_for "http://127.0.0.1:$API_PORT/api/v1/health/ready"
wait_for "http://127.0.0.1:$WEB_PORT/"
log "stack ready: web http://127.0.0.1:$WEB_PORT → API :$API_PORT → $DB_NAME"

mkdir -p "$WORK/screenshots"
export MALAZ_BROWSER_BASE_URL="http://127.0.0.1:$WEB_PORT"
export MALAZ_BROWSER_ACCOUNTS="$WORK/accounts.tsv"
export MALAZ_BROWSER_SHOTS_DIR="$WORK/screenshots"
MALAZ_BROWSER_PG_CONNINFO="$(throwaway_pg_conninfo "$DB_NAME")"
export MALAZ_BROWSER_PG_CONNINFO

failed=()
for suite in "${SUITES[@]}"; do
  # A fresh API process per suite: the in-memory rate limits (login 5 per
  # 15 minutes) start from zero, as for a real visitor.
  stop_api
  start_api
  wait_for "http://127.0.0.1:$API_PORT/api/v1/health/ready"
  log "suite: $suite"
  node "$HERE/$suite.mjs" || failed+=("$suite")
done

if ((${#failed[@]})); then
  log "FAILED suites: ${failed[*]}"
  exit 1
fi
log "all suites passed: ${SUITES[*]}"
