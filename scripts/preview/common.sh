# Shared settings for the team preview scripts. Sourced, not executed.
# Nothing here holds a secret. The preview's own configuration (database URL,
# HMAC keys) lives in ~/.config/malaz-preview/preview.env (mode 600), the
# tunnel token in ~/.config/malaz-preview/tunnel-token (mode 600). The
# developer configuration in server/.env is never used for the preview.

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
STATE_DIR="${XDG_STATE_HOME:-$HOME/.local/state}/malaz-preview"
CONFIG_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/malaz-preview"
DATA_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/malaz-preview"
PREVIEW_ENV="$CONFIG_DIR/preview.env"
TOKEN_FILE="$CONFIG_DIR/tunnel-token"
HOSTNAME_FILE="$CONFIG_DIR/hostname"

# Dedicated PostgreSQL cluster for the preview, loopback only.
PGDATA_DIR="$DATA_DIR/postgres"
PG_PORT=55433
PG_SUPERUSER=malaz_preview
PG_DATABASE=malaz_qa

API_PORT=3001
WEB_PORT=4173
API_URL="http://127.0.0.1:$API_PORT"
WEB_URL="http://127.0.0.1:$WEB_PORT"

# Internal AI assessment service (ai/assess_api.py), loopback only. Its
# bearer token lives in ai-service-token (mode 600). ai-mode.env, when
# present, switches the preview API to it (scripts/preview/ai-service.sh
# use-remote | use-mock); without it the API uses the local mock.
AI_PORT="${MALAZ_AI_PORT:-8000}"
AI_URL="http://127.0.0.1:$AI_PORT"
AI_TOKEN_FILE="$CONFIG_DIR/ai-service-token"
AI_MODE_FILE="$CONFIG_DIR/ai-mode.env"
# Legacy location, no longer read (Gemini settings live in ai/.env).
GEMINI_ENV_FILE="$CONFIG_DIR/gemini.env"

mkdir -p "$STATE_DIR" "$CONFIG_DIR" "$DATA_DIR"
chmod 700 "$STATE_DIR" "$CONFIG_DIR" "$DATA_DIR"

log() { printf '[malaz-preview] %s\n' "$*"; }
fail() {
  printf '[malaz-preview] ERROR: %s\n' "$*" >&2
  exit 1
}

pg_bin() {
  local dir
  for dir in "$(pg_config --bindir 2>/dev/null || true)" /usr/lib/postgresql/*/bin; do
    [[ -x "$dir/initdb" && -x "$dir/pg_ctl" ]] && {
      printf '%s' "$dir"
      return 0
    }
  done
  return 1
}

# Runs a command with the preview environment loaded. The values are
# exported to that command only, never printed or passed as arguments.
with_preview_env() {
  [[ -f "$PREVIEW_ENV" ]] || fail "missing $PREVIEW_ENV; run scripts/preview/setup-database.sh"
  [[ "$(stat -c %a "$PREVIEW_ENV")" == "600" ]] || fail "$PREVIEW_ENV must be mode 600"
  (
    set -a
    # shellcheck disable=SC1090
    . "$PREVIEW_ENV"
    if [[ -f "$AI_MODE_FILE" ]]; then
      # shellcheck disable=SC1090
      . "$AI_MODE_FILE"
      if [[ "${AI_PROVIDER:-mock}" == "remote" ]]; then
        AI_REMOTE_API_KEY="$(cat "$AI_TOKEN_FILE")"
      fi
      if [[ "${CONVERSATION_AI_PROVIDER:-mock}" == "remote" ]]; then
        CONVERSATION_AI_REMOTE_API_KEY="$(cat "$AI_TOKEN_FILE")"
      fi
    fi
    set +a
    "$@"
  )
}

# Fail-closed database guard; the preview never starts if it fails.
check_database() {
  with_preview_env node "$ROOT/scripts/preview/check-database.mjs"
}

postgres_running() {
  local bin
  bin="$(pg_bin)" || return 1
  [[ -f "$PGDATA_DIR/PG_VERSION" ]] && "$bin/pg_ctl" -D "$PGDATA_DIR" status >/dev/null 2>&1
}

start_postgres() {
  postgres_running && return 0
  [[ -f "$PGDATA_DIR/PG_VERSION" ]] || fail "preview database cluster missing; run scripts/preview/setup-database.sh"
  "$(pg_bin)/pg_ctl" -D "$PGDATA_DIR" -l "$STATE_DIR/postgres.log" -w start >/dev/null
  log "postgres: running on 127.0.0.1:$PG_PORT"
}

stop_postgres() {
  if postgres_running; then
    "$(pg_bin)/pg_ctl" -D "$PGDATA_DIR" -m fast -w stop >/dev/null
    log "postgres: stopped"
  else
    log "postgres: not running"
  fi
}

pid_of() {
  local file="$STATE_DIR/$1.pid"
  [[ -f "$file" ]] || return 1
  local pid
  pid="$(cat "$file")"
  if kill -0 "$pid" 2>/dev/null; then
    printf '%s' "$pid"
  else
    rm -f "$file" # stale after a crash or reboot
    return 1
  fi
}

# Graceful stop: SIGTERM, wait up to 15 s, then SIGKILL as a last resort.
stop_service() {
  local name="$1" pid
  pid="$(pid_of "$name")" || {
    log "$name: not running"
    return 0
  }
  kill -TERM "-$pid" 2>/dev/null || kill -TERM "$pid" 2>/dev/null || true
  for _ in $(seq 1 30); do
    kill -0 "$pid" 2>/dev/null || break
    sleep 0.5
  done
  if kill -0 "$pid" 2>/dev/null; then
    log "$name: did not stop in time, killing"
    kill -KILL "-$pid" 2>/dev/null || kill -KILL "$pid" 2>/dev/null || true
  fi
  rm -f "$STATE_DIR/$name.pid"
  log "$name: stopped"
}

# Starts a detached service in its own session. The service writes its own
# PID (bash execs into the command, so the PID is the real process), which
# lets stop.sh signal the whole process group reliably.
launch() {
  local name="$1"
  shift
  local pidfile="$STATE_DIR/$name.pid"
  rm -f "$pidfile"
  setsid bash -c 'echo $$ >"$0"; exec "$@"' "$pidfile" "$@" \
    >>"$STATE_DIR/$name.log" 2>&1 </dev/null &
  for _ in $(seq 1 50); do
    [[ -s "$pidfile" ]] && return 0
    sleep 0.1
  done
  fail "$name did not start (see $STATE_DIR/$name.log)"
}

# ---- Temporary smoke-test service (scripts/preview/ai-service.sh smoke-test)
# Its PID and port are kept in files (not shell locals), so cleanup works
# from an EXIT trap after any exit path. Only a process positively
# identified as this repository's uvicorn on the recorded port is stopped.
SMOKE_PIDFILE="$STATE_DIR/ai-smoke.pid"
SMOKE_PORTFILE="$STATE_DIR/ai-smoke.port"

smoke_service_owned() {
  local pid="${1:-}" port="${2:-}" args
  [[ "$pid" =~ ^[0-9]+$ && "$port" =~ ^[0-9]+$ ]] || return 1
  args="$(tr '\0' ' ' <"/proc/$pid/cmdline" 2>/dev/null)" || return 1
  [[ "$args" == *"uvicorn assess_api:build_app"* && "$args" == *"--port $port "* ]]
}

SMOKE_CHILD=""

stop_smoke_service() {
  local pid="" port=""
  # The foreground test client (started by smoke_test), if still running.
  if [[ -n "${SMOKE_CHILD:-}" ]] && kill -0 "$SMOKE_CHILD" 2>/dev/null; then
    kill -TERM "$SMOKE_CHILD" 2>/dev/null || true
  fi
  [[ -s "$SMOKE_PIDFILE" ]] && pid="$(head -c 16 "$SMOKE_PIDFILE" 2>/dev/null || true)"
  [[ -s "$SMOKE_PORTFILE" ]] && port="$(head -c 8 "$SMOKE_PORTFILE" 2>/dev/null || true)"
  if smoke_service_owned "$pid" "$port"; then
    kill -TERM -- "-$pid" 2>/dev/null || kill -TERM "$pid" 2>/dev/null || true
    for _ in $(seq 1 40); do
      kill -0 "$pid" 2>/dev/null || break
      sleep 0.25
    done
    if kill -0 "$pid" 2>/dev/null; then
      kill -KILL -- "-$pid" 2>/dev/null || kill -KILL "$pid" 2>/dev/null || true
    fi
    log "smoke test: temporary service on port $port stopped"
  fi
  rm -f "$SMOKE_PIDFILE" "$SMOKE_PORTFILE"
}

# Cleanup for every exit path: success, failure (fail → exit), failed
# startup, unexpected service exit, SIGINT and SIGTERM.
install_smoke_cleanup() {
  trap stop_smoke_service EXIT
  trap 'exit 130' INT
  trap 'exit 143' TERM
}

# launch_smoke_service PORT COMMAND... : records port and PID first.
launch_smoke_service() {
  local port="$1"
  shift
  printf '%s' "$port" >"$SMOKE_PORTFILE"
  rm -f "$SMOKE_PIDFILE"
  setsid bash -c 'echo $$ >"$0"; exec "$@"' "$SMOKE_PIDFILE" "$@" \
    >>"$STATE_DIR/ai-smoke.log" 2>&1 </dev/null &
  for _ in $(seq 1 50); do
    [[ -s "$SMOKE_PIDFILE" ]] && return 0
    sleep 0.1
  done
  fail "temporary AI service did not start (see $STATE_DIR/ai-smoke.log)"
}

# Refuse to start a service on a port something else already holds;
# otherwise a health check could pass against the wrong process.
assert_port_free() {
  [[ -z "$(ss -ltnH "sport = :$1")" ]] || fail "port $1 is already in use by another process"
}

wait_for() {
  local url="$1" label="$2"
  for _ in $(seq 1 60); do
    curl -fsS -o /dev/null "$url" 2>/dev/null && return 0
    sleep 0.5
  done
  fail "$label did not become ready at $url (see $STATE_DIR/*.log)"
}

find_cloudflared() {
  command -v cloudflared 2>/dev/null ||
    { [[ -x "$HOME/.local/bin/cloudflared" ]] && printf '%s' "$HOME/.local/bin/cloudflared"; } ||
    return 1
}

# Refuse to run if a preview port is bound to anything but loopback.
assert_loopback() {
  local port="$1" exposed
  exposed="$(ss -ltnH "sport = :$port" | awk '{print $4}' | grep -vE '^(127\.0\.0\.1|\[::1\]):' || true)"
  [[ -z "$exposed" ]] || fail "port $port is listening on a non-loopback address: $exposed"
}
