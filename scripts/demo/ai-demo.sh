#!/usr/bin/env bash
# Isolated live-AI demonstration of the MALAZ citizen assistant.
#
#   scripts/demo/ai-demo.sh start [--rebuild]   start everything (Gemini ON)
#   scripts/demo/ai-demo.sh status              health, no model calls
#   scripts/demo/ai-demo.sh logs [n]            sanitized AI service codes
#   scripts/demo/ai-demo.sh stop                stop the demo stack
#
# Runs on loopback only, separate from the team preview (which stays in
# mock mode) and from the development database:
#   web  http://127.0.0.1:4180   API 127.0.0.1:3201   AI service 127.0.0.1:8010
#   database: an ISOLATED one named in ~/.config/malaz-ai-demo/demo.env
# Both providers are remote (Python service, real Gemini via ai/.env) with
# MALAZ's local rules as fallback. New requests get SHORT tracking codes
# (MZ-XXXX, demo only; see docs/api/README.md). Synthetic messages only.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
CONF="${XDG_CONFIG_HOME:-$HOME/.config}/malaz-ai-demo"
STATE="${XDG_STATE_HOME:-$HOME/.local/state}/malaz-ai-demo"
DEMO_ENV="$CONF/demo.env"
TOKEN_FILE="$CONF/ai-service-token"
AI_PYTHON="$ROOT/ai/.venv/bin/python"
AI_PORT=8010
API_PORT=3201
WEB_PORT=4180
WEB_DIR="$ROOT/client/dist-ai-demo"

# Demo deadlines (ms). Each outer limit must exceed its inner deadline, and
# every Python deadline must stay under Google's 10 s server minimum.
CONVERSATION_DEADLINE_MS=5000 # Python, per conversation turn
CONVERSATION_TIMEOUT_MS=6000  # Express → Python (MALAZ adds 250 ms)
ASSESS_DEADLINE_MS=4000       # Python, per assessment
ASSESS_TIMEOUT_MS=5000        # Express → Python (MALAZ adds 250 ms)
BROWSER_TURN_TIMEOUT_MS=22000  # client/src/pages/ConversationPage.jsx
GOOGLE_MIN_DEADLINE_MS=10000

mkdir -p "$STATE" "$CONF"
chmod 700 "$STATE" "$CONF"
log() { printf '[ai-demo] %s\n' "$*"; }
fail() {
  printf '[ai-demo] ERROR: %s\n' "$*" >&2
  exit 1
}

check_budgets() {
  ((CONVERSATION_TIMEOUT_MS >= CONVERSATION_DEADLINE_MS + 500)) || fail "conversation timeout must exceed the Python deadline"
  ((ASSESS_TIMEOUT_MS >= ASSESS_DEADLINE_MS + 500)) || fail "assessment timeout must exceed the Python deadline"
  ((BROWSER_TURN_TIMEOUT_MS > CONVERSATION_TIMEOUT_MS + 250)) || fail "browser timeout must exceed the API conversation timeout"
  ((CONVERSATION_DEADLINE_MS < GOOGLE_MIN_DEADLINE_MS && ASSESS_DEADLINE_MS < GOOGLE_MIN_DEADLINE_MS)) ||
    fail "Python deadlines must stay under Google's 10 s minimum"
  grep -q "TURN_TIMEOUT_MS = $BROWSER_TURN_TIMEOUT_MS;" "$ROOT/client/src/pages/ConversationPage.jsx" ||
    fail "browser turn timeout changed; update BROWSER_TURN_TIMEOUT_MS"
}

with_demo_env() {
  [[ -f "$DEMO_ENV" ]] || fail "missing $DEMO_ENV (isolated database settings)"
  (
    set -a
    # shellcheck disable=SC1090
    . "$DEMO_ENV"
    set +a
    "$@"
  )
}

pg_ctl_bin() { printf '%s/pg_ctl' "$(dirname "$(ls /usr/lib/postgresql/*/bin/pg_ctl | tail -1)")"; }

guard_database() {
  # Never the preview (malaz_qa, port 55433) or a development database.
  with_demo_env bash -c '
    name="${DATABASE_URL##*/}"; name="${name%%\?*}"
    case "$name" in malaz_qa|malaz_dev|malaz|"") exit 1 ;; esac
    [[ "$DATABASE_URL" != *":55433/"* && -n "${DEMO_PGDATA:-}" ]]' ||
    fail "demo.env must point to an isolated database (not preview or dev) and set DEMO_PGDATA"
}

pid_owned() { # pid marker
  local pid="${1:-}" args
  [[ "$pid" =~ ^[0-9]+$ ]] || return 1
  # A PID file can outlive its process (e.g. after a reboot).
  [[ -r "/proc/$pid/cmdline" ]] || return 1
  args="$(tr '\0' ' ' <"/proc/$pid/cmdline")" || return 1
  [[ "$args" == *"$2"* ]]
}
pid_of() { head -c 16 "${STATE:?}/${1:?}.pid" 2>/dev/null || true; }

launch() { # name marker command...
  local name="$1" marker="$2"
  shift 2
  if pid_owned "$(pid_of "$name")" "$marker"; then
    log "$name: already running"
    return 0
  fi
  rm -f -- "${STATE:?}/${name:?}.pid"
  setsid bash -c 'echo $$ >"$0"; exec "$@"' "${STATE:?}/${name:?}.pid" "$@" \
    >>"$STATE/$name.log" 2>&1 </dev/null &
  for _ in $(seq 1 50); do
    [[ -s "$STATE/$name.pid" ]] && return 0
    sleep 0.1
  done
  fail "$name did not start (see $STATE/$name.log)"
}

stop_one() { # name marker
  local name="$1" pid
  pid="$(pid_of "$name")"
  if pid_owned "$pid" "$2"; then
    kill -TERM -- "-$pid" 2>/dev/null || kill -TERM "$pid" 2>/dev/null || true
    for _ in $(seq 1 40); do
      kill -0 "$pid" 2>/dev/null || break
      sleep 0.25
    done
    if kill -0 "$pid" 2>/dev/null; then
      kill -KILL -- "-$pid" 2>/dev/null || true
    fi
    log "$name: stopped"
  else
    log "$name: not running"
  fi
  rm -f -- "${STATE:?}/${name:?}.pid"
}

wait_for() {
  for _ in $(seq 1 80); do
    curl -fsS -o /dev/null "$1" 2>/dev/null && return 0
    sleep 0.5
  done
  fail "$2 did not become ready at $1 (see $STATE/*.log)"
}

assert_free() { [[ -z "$(ss -ltnH "sport = :$1")" ]] || fail "port $1 is in use by another process"; }
assert_loopback() {
  local exposed
  exposed="$(ss -ltnH "sport = :$1" | awk '{print $4}' | grep -vE '^(127\.0\.0\.1|\[::1\]):' || true)"
  [[ -z "$exposed" ]] || fail "port $1 is listening beyond loopback"
}

authed_health() {
  printf 'Authorization: Bearer %s' "$(cat "$TOKEN_FILE")" |
    curl -fsS -m 5 -H @- "http://127.0.0.1:$AI_PORT/health"
}

start() {
  check_budgets
  guard_database
  [[ -x "$AI_PYTHON" ]] || fail "missing ai/.venv (see docs/ai/assessment-service.md)"
  (cd "$ROOT/ai" && "$AI_PYTHON" gemini_setup.py check --require-models >/dev/null) ||
    fail "ai/.env is not ready: run scripts/preview/ai-service.sh verify"
  [[ -s "$TOKEN_FILE" ]] || (umask 077 && "$AI_PYTHON" -c 'import secrets; print(secrets.token_urlsafe(48), end="")' >"$TOKEN_FILE")

  # 1. Isolated database cluster (named in demo.env).
  local pgctl
  pgctl="$(pg_ctl_bin)"
  with_demo_env bash -c '"$0" -D "$DEMO_PGDATA" status >/dev/null 2>&1 ||
    "$0" -D "$DEMO_PGDATA" -l "$1/postgres.log" -w start >/dev/null' "$pgctl" "$STATE"
  log "database: isolated cluster running"

  # 2. Python AI service, Gemini enabled (key and model read from ai/.env).
  pid_owned "$(pid_of ai)" "--port $AI_PORT" || assert_free "$AI_PORT"
  local token
  token="$(cat "$TOKEN_FILE")"
  (cd "$ROOT/ai" && launch ai "--port $AI_PORT" env -i PATH="/usr/bin:/bin" HOME="$HOME" LANG=C.UTF-8 \
    MALAZ_AI_SERVICE_TOKEN="$token" GEMINI_ENABLED=1 \
    ASSESS_DEADLINE_MS="$ASSESS_DEADLINE_MS" CONVERSATION_DEADLINE_MS="$CONVERSATION_DEADLINE_MS" \
    "$AI_PYTHON" -m uvicorn assess_api:build_app --factory --host 127.0.0.1 --port "$AI_PORT" \
    --no-access-log --no-server-header --log-level warning)
  wait_for "http://127.0.0.1:$AI_PORT/health" "AI service"

  # 3. API: both providers remote, local rules as fallback.
  pid_owned "$(pid_of api)" "src/server.js" || assert_free "$API_PORT"
  (cd "$ROOT/server" && with_demo_env launch api "src/server.js" env \
    PORT="$API_PORT" HOST=127.0.0.1 MALAZ_TRACKING_CODE_FORMAT=short \
    AI_PROVIDER=remote AI_REMOTE_BASE_URL="http://127.0.0.1:$AI_PORT" \
    AI_REMOTE_API_KEY="$token" AI_REMOTE_TIMEOUT_MS="$ASSESS_TIMEOUT_MS" \
    CONVERSATION_AI_PROVIDER=remote CONVERSATION_AI_REMOTE_BASE_URL="http://127.0.0.1:$AI_PORT" \
    CONVERSATION_AI_REMOTE_API_KEY="$token" CONVERSATION_AI_REMOTE_TIMEOUT_MS="$CONVERSATION_TIMEOUT_MS" \
    node src/server.js)
  wait_for "http://127.0.0.1:$API_PORT/api/v1/health/ready" "API"

  # 4. Web (production build) with the same-origin /api proxy.
  if [[ "${1:-}" == "--rebuild" || ! -f "$WEB_DIR/index.html" ]]; then
    log "web: building"
    (cd "$ROOT/client" && VITE_TRACKING_CODE_FORMAT=short npx vite build --config vite.preview.config.js --outDir "$WEB_DIR" --emptyOutDir >>"$STATE/build.log" 2>&1) ||
      fail "web build failed (see $STATE/build.log)"
  fi
  pid_owned "$(pid_of web)" "--port $WEB_PORT" || assert_free "$WEB_PORT"
  (cd "$ROOT/client" && launch web "--port $WEB_PORT" env MALAZ_PREVIEW_API_ORIGIN="http://127.0.0.1:$API_PORT" \
    npx vite preview --config vite.preview.config.js --outDir "$WEB_DIR" --port "$WEB_PORT" --strictPort)
  wait_for "http://127.0.0.1:$WEB_PORT/api/v1/health/ready" "web"

  for port in "$AI_PORT" "$API_PORT" "$WEB_PORT"; do assert_loopback "$port"; done
  log "ready: open http://127.0.0.1:$WEB_PORT/ and use the chat button (synthetic messages only)"
  status
}

status() {
  check_budgets
  log "  ok    deadlines (ms): conversation $CONVERSATION_DEADLINE_MS < API $CONVERSATION_TIMEOUT_MS < browser $BROWSER_TURN_TIMEOUT_MS; assessment $ASSESS_DEADLINE_MS < API $ASSESS_TIMEOUT_MS; Google $GOOGLE_MIN_DEADLINE_MS, no retries"
  local detail model
  detail="$(authed_health 2>/dev/null || true)"
  model="$(cd "$ROOT/ai" && "$AI_PYTHON" -c 'import local_env; print(local_env.read().get("GEMINI_MODEL", ""))' 2>/dev/null || true)"
  case "$detail" in
  *'"gemini":"ready"'*) log "  ok    AI service 127.0.0.1:$AI_PORT: Gemini ENABLED ($model)" ;;
  *'"gemini":"disabled"'*) log "  WARN  AI service running but Gemini disabled" ;;
  *) log "  FAIL  AI service not answering" ;;
  esac
  local pid modes
  pid="$(pid_of api)"
  if pid_owned "$pid" "src/server.js" && curl -fsS -o /dev/null "http://127.0.0.1:$API_PORT/api/v1/health/ready"; then
    modes="$(tr '\0' '\n' <"/proc/$pid/environ" | grep -E '^(AI_PROVIDER|CONVERSATION_AI_PROVIDER)=' | sort | tr '\n' ' ')"
    log "  ok    API 127.0.0.1:$API_PORT, database ready · $modes"
  else
    log "  FAIL  API not ready"
  fi
  if curl -fsS -o /dev/null "http://127.0.0.1:$WEB_PORT/"; then
    log "  ok    web http://127.0.0.1:$WEB_PORT/"
  else
    log "  FAIL  web not answering"
  fi
}

logs() {
  log "AI service log (codes and sanitized upstream facts only):"
  tail -n "${1:-20}" "$STATE/ai.log" 2>/dev/null | cut -c1-400 || true
}

stop() {
  stop_one web "--port $WEB_PORT"
  stop_one api "src/server.js"
  stop_one ai "--port $AI_PORT"
  if [[ -f "$DEMO_ENV" ]] && with_demo_env bash -c '"$0" -D "$DEMO_PGDATA" -m fast -w stop >/dev/null 2>&1' "$(pg_ctl_bin)"; then
    log "database: stopped"
  else
    log "database: not running"
  fi
}

case "${1:-}" in
start) start "${2:-}" ;;
status) status ;;
logs) logs "${2:-20}" ;;
stop) stop ;;
*) fail "usage: ai-demo.sh start [--rebuild] | status | logs [n] | stop" ;;
esac
