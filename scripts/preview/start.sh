#!/usr/bin/env bash
# Starts the team preview stack on loopback only:
#   preview database  127.0.0.1:55433  (isolated cluster, database malaz_qa)
#   preview API       127.0.0.1:3001   (NODE_ENV=production, TRUST_PROXY=1)
#   preview web       127.0.0.1:4173   (production build, /api proxied to the API)
# Safe to re-run (also after a reboot): running services are left alone and
# stale PID files are cleaned up. Refuses to start if the database guard
# fails (scripts/preview/check-database.mjs).
#
#   scripts/preview/start.sh [--rebuild]
#
# The public hostname comes from ~/.config/malaz-preview/hostname (one line,
# e.g. malaz-preview.example.org).
source "$(dirname "${BASH_SOURCE[0]}")/common.sh"

rebuild=false
[[ "${1:-}" == "--rebuild" ]] && rebuild=true

# Public hostnames the web server accepts: the named-tunnel hostname, plus
# ".trycloudflare.com" when tunnel.sh --quick (re)starts the web server.
hosts="$(tr -d '[:space:]' <"$HOSTNAME_FILE" 2>/dev/null || true)"
if [[ -n "${MALAZ_PREVIEW_HOSTS_OVERRIDE:-}" && ",$hosts," != *",$MALAZ_PREVIEW_HOSTS_OVERRIDE,"* ]]; then
  hosts="${hosts:+$hosts,}$MALAZ_PREVIEW_HOSTS_OVERRIDE"
fi
[[ -n "$hosts" ]] || log "no public hostname configured; the preview answers on localhost only"

# 1. Isolated database, verified before anything connects to it.
start_postgres
check_database

# 2. Preview API with the preview environment only. The server re-checks the
#    database (MALAZ_PREVIEW_MODE=1) and exits if it is not isolated.
if pid_of api >/dev/null; then
  log "api: already running"
else
  assert_port_free "$API_PORT"
  (
    cd "$ROOT/server"
    with_preview_env launch api env -u MALAZ_MIGRATION_DATABASE_URL NODE_ENV=production MALAZ_PREVIEW_MODE=1 \
      HOST=127.0.0.1 PORT="$API_PORT" TRUST_PROXY=1 node src/server.js
  )
  wait_for "$API_URL/api/v1/health/ready" "preview API"
  log "api: ready on $API_URL"
fi
assert_loopback "$API_PORT"

# 3. Production build of the client with the preview notice and noindex.
if $rebuild || [[ ! -f "$ROOT/client/dist-preview/index.html" ]]; then
  log "web: building preview bundle"
  (cd "$ROOT/client" && npx vite build --config vite.preview.config.js >>"$STATE_DIR/build.log" 2>&1) ||
    fail "preview build failed (see $STATE_DIR/build.log)"
fi

# 4. Static preview server with the same-origin /api proxy.
if pid_of web >/dev/null; then
  log "web: already running (restart with stop.sh to change hostnames)"
else
  assert_port_free "$WEB_PORT"
  (
    cd "$ROOT/client"
    launch web env MALAZ_PREVIEW_HOSTS="$hosts" MALAZ_PREVIEW_API_ORIGIN="$API_URL" \
      npx vite preview --config vite.preview.config.js
  )
  wait_for "$WEB_URL/api/v1/health" "preview web"
  printf '%s' "$hosts" >"$STATE_DIR/web.hosts"
  log "web: ready on $WEB_URL"
fi
assert_loopback "$WEB_PORT"
assert_loopback "$PG_PORT"

log "stack is up (local only). Public access: scripts/preview/tunnel.sh"
