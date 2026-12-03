#!/usr/bin/env bash
# Internal AI assessment service for the preview (ai/assess_api.py):
# loopback only, bearer token, never exposed through the tunnel.
#
#   scripts/preview/ai-service.sh verify       # config + key + model check
#   scripts/preview/ai-service.sh smoke-test   # bounded synthetic live test
#   scripts/preview/ai-service.sh start [--enable-gemini]
#   scripts/preview/ai-service.sh stop
#   scripts/preview/ai-service.sh status
#   scripts/preview/ai-service.sh use-remote [assessment|conversation|both]
#                                    # preview API → this service (default: both)
#   scripts/preview/ai-service.sh use-mock     # preview API → local rules (both)
#
# Configuration: ai/.env (GEMINI_API_KEY, then GEMINI_MODEL and
# GEMINI_CONVERSATION_MODEL saved by `verify`). The Python service reads it
# itself (ai/local_env.py, never sourced by a shell); values from the real
# environment take precedence. The old ~/.config/malaz-preview/gemini.env
# is no longer read.
# Gemini stays DISABLED unless --enable-gemini is given (and the preview
# API uses the service only after use-remote). While disabled the service
# answers 503 and MALAZ uses its local rules.
# Secrets are read from files and never printed or passed as arguments.
source "$(dirname "${BASH_SOURCE[0]}")/common.sh"

AI_DIR="$ROOT/ai"
AI_PYTHON="$AI_DIR/.venv/bin/python"

require_python() {
  [[ -x "$AI_PYTHON" ]] || fail "missing $AI_PYTHON; create it: python3 -m venv ai/.venv && ai/.venv/bin/pip install --only-binary :all: -r ai/requirements-assess.txt"
}

legacy_notice() {
  if [[ -f "$GEMINI_ENV_FILE" ]]; then
    log "WARN  $GEMINI_ENV_FILE is no longer read; move its values to ai/.env and delete it"
  fi
}

setup_tool() {
  (cd "$AI_DIR" && "$AI_PYTHON" gemini_setup.py "$@")
}

ensure_token() {
  if [[ ! -s "$AI_TOKEN_FILE" ]]; then
    (umask 077 && "$AI_PYTHON" -c 'import secrets; print(secrets.token_urlsafe(48), end="")' >"$AI_TOKEN_FILE")
    log "ai: created a new service token in $AI_TOKEN_FILE (not shown)"
  fi
  [[ "$(stat -c %a "$AI_TOKEN_FILE")" == "600" ]] || fail "$AI_TOKEN_FILE must be mode 600"
}

# curl with the bearer token from the file (the token never appears in argv).
authed_curl() {
  printf 'Authorization: Bearer %s' "$(cat "$AI_TOKEN_FILE")" | curl -fsS -m 5 -H @- "$@"
}

start() {
  local enable_gemini="${1:-}"
  require_python
  if pid_of ai >/dev/null; then
    log "ai: already running"
  else
    ensure_token
    assert_port_free "$AI_PORT"
    local gemini=0
    legacy_notice
    if [[ "$enable_gemini" == "--enable-gemini" ]]; then
      setup_tool check --require-models >/dev/null || fail "ai/.env is not ready: run scripts/preview/ai-service.sh verify"
      gemini=1
      log "ai: Gemini ENABLED (citizen text will be sent to Google)"
    fi
    (
      cd "$AI_DIR"
      # A clean environment: only what the service needs. The key and the
      # models are read by the service itself from ai/.env.
      token="$(cat "$AI_TOKEN_FILE")"
      launch ai env -i PATH="/usr/bin:/bin" HOME="$HOME" LANG=C.UTF-8 \
        MALAZ_AI_SERVICE_TOKEN="$token" GEMINI_ENABLED="$gemini" \
        "$AI_PYTHON" -m uvicorn assess_api:build_app --factory \
        --host 127.0.0.1 --port "$AI_PORT" --no-access-log --no-server-header --log-level warning
    )
    wait_for "$AI_URL/health" "AI assessment service"
    log "ai: ready on $AI_URL (loopback)"
  fi
  assert_loopback "$AI_PORT"
}

status() {
  require_python
  log "  config ai/.env:"
  setup_tool check 2>&1 | sed 's/^/[malaz-preview]          /' || true
  legacy_notice
  if pid="$(pid_of ai)"; then
    log "  ok    ai service (pid $pid) on $AI_URL"
    assert_loopback "$AI_PORT" && log "  ok    bound to loopback only"
    local detail
    detail="$(authed_curl "$AI_URL/health" 2>/dev/null || true)"
    case "$detail" in
    *'"gemini":"ready"'*) log "  ok    health: Gemini ENABLED" ;;
    *'"gemini":"disabled"'*) log "  ok    health: Gemini disabled (MALAZ falls back to local rules)" ;;
    *) log "  FAIL  health check" ;;
    esac
  else
    log "  --    ai service not running"
  fi
  local assessment=local conversation=local
  if [[ -f "$AI_MODE_FILE" ]]; then
    grep -q '^AI_PROVIDER=remote' "$AI_MODE_FILE" && assessment="AI service"
    grep -q '^CONVERSATION_AI_PROVIDER=remote' "$AI_MODE_FILE" && conversation="AI service"
  fi
  log "  mode  assessment: $assessment · conversation: $conversation (local rules are always the fallback)"
}

verify() {
  require_python
  legacy_notice
  ensure_token
  log "  ok    internal service token present (mode 600, not shown)"
  if pid_of ai >/dev/null; then
    authed_curl "$AI_URL/health" >/dev/null 2>&1 &&
      log "  ok    running service accepts the internal token" ||
      fail "running service rejected the internal token"
  fi
  setup_tool verify "$@"
}

# Bounded live test with synthetic text against a TEMPORARY service
# instance (its own port and throwaway token). The preview's service and
# its provider mode are not touched.
smoke_test() {
  require_python
  setup_tool check --require-models >/dev/null || fail "ai/.env is not ready: run scripts/preview/ai-service.sh verify"
  # A temporary service left by an interrupted earlier run is stopped first.
  stop_smoke_service
  install_smoke_cleanup
  local port token
  port="$("$AI_PYTHON" -c 'import socket; s=socket.socket(); s.bind(("127.0.0.1",0)); print(s.getsockname()[1]); s.close()')"
  token="$("$AI_PYTHON" -c 'import secrets; print(secrets.token_urlsafe(48), end="")')"
  (
    cd "$AI_DIR"
    launch_smoke_service "$port" env -i PATH="/usr/bin:/bin" HOME="$HOME" LANG=C.UTF-8 \
      MALAZ_AI_SERVICE_TOKEN="$token" GEMINI_ENABLED=1 \
      "$AI_PYTHON" -m uvicorn assess_api:build_app --factory \
      --host 127.0.0.1 --port "$port" --no-access-log --no-server-header --log-level warning
  )
  wait_for "http://127.0.0.1:$port/health" "temporary AI service"
  log "smoke test: temporary service on 127.0.0.1:$port (Gemini enabled, synthetic text only)"
  # In the background + wait: a signal interrupts `wait` at once, so the
  # EXIT trap cleans up immediately instead of after the client finishes.
  SMOKE_BASE_URL="http://127.0.0.1:$port" SMOKE_TOKEN="$token" \
    node "$ROOT/scripts/preview/ai-smoke.mjs" &
  SMOKE_CHILD=$!
  wait "$SMOKE_CHILD"
}

restart_api() {
  stop_service api
  "$ROOT/scripts/preview/start.sh" >/dev/null
  log "api: restarted"
}

case "${1:-}" in
verify)
  shift
  verify "$@"
  ;;
smoke-test) smoke_test ;;
start) start "${2:-}" ;;
stop) stop_service ai ;;
status) status ;;
use-remote)
  target="${2:-both}"
  [[ "$target" =~ ^(assessment|conversation|both)$ ]] || fail "use-remote [assessment|conversation|both]"
  pid_of ai >/dev/null || fail "start the AI service first"
  ensure_token
  {
    if [[ "$target" != conversation ]]; then
      printf 'AI_PROVIDER=remote\nAI_REMOTE_BASE_URL=%s\nAI_REMOTE_TIMEOUT_MS=3000\n' "$AI_URL"
    fi
    if [[ "$target" != assessment ]]; then
      printf 'CONVERSATION_AI_PROVIDER=remote\nCONVERSATION_AI_REMOTE_BASE_URL=%s\nCONVERSATION_AI_REMOTE_TIMEOUT_MS=2500\n' "$AI_URL"
    fi
  } | (umask 077 && cat >"$AI_MODE_FILE")
  log "preview API → AI service ($AI_URL) for: $target; any failure falls back to local rules"
  restart_api
  ;;
use-mock)
  rm -f "$AI_MODE_FILE"
  log "preview API → local mock"
  restart_api
  ;;
*) fail "usage: ai-service.sh verify [--reselect] | smoke-test | start [--enable-gemini] | stop | status | use-remote [assessment|conversation|both] | use-mock" ;;
esac
