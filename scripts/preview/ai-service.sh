#!/usr/bin/env bash
# Internal AI assessment service for the preview (ai/assess_api.py):
# loopback only, bearer token, never exposed through the tunnel.
#
#   scripts/preview/ai-service.sh start [--enable-gemini]
#   scripts/preview/ai-service.sh stop
#   scripts/preview/ai-service.sh status
#   scripts/preview/ai-service.sh use-remote [assessment|conversation|both]
#                                    # preview API → this service (default: both)
#   scripts/preview/ai-service.sh use-mock     # preview API → local rules (both)
#
# Gemini stays DISABLED unless --enable-gemini is given AND
# ~/.config/malaz-preview/gemini.env (mode 600) sets GEMINI_MODEL and
# GEMINI_API_KEY. Only do that after model confirmation and the data
# processing approval (docs/ai/assessment-service.md). While disabled the
# service answers 503 and MALAZ uses its local rules.
# Secrets are read from files and never printed or passed as arguments.
source "$(dirname "${BASH_SOURCE[0]}")/common.sh"

AI_DIR="$ROOT/ai"
AI_PYTHON="$AI_DIR/.venv/bin/python"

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
  [[ -x "$AI_PYTHON" ]] || fail "missing $AI_PYTHON; create it: python3 -m venv ai/.venv && ai/.venv/bin/pip install --only-binary :all: -r ai/requirements-assess.txt"
  if pid_of ai >/dev/null; then
    log "ai: already running"
  else
    ensure_token
    assert_port_free "$AI_PORT"
    local gemini=(GEMINI_ENABLED=0)
    if [[ "$enable_gemini" == "--enable-gemini" ]]; then
      [[ -f "$GEMINI_ENV_FILE" ]] || fail "missing $GEMINI_ENV_FILE (GEMINI_MODEL, GEMINI_API_KEY)"
      [[ "$(stat -c %a "$GEMINI_ENV_FILE")" == "600" ]] || fail "$GEMINI_ENV_FILE must be mode 600"
      gemini=(GEMINI_ENABLED=1)
      log "ai: Gemini ENABLED (citizen text will be sent to Google)"
    fi
    (
      cd "$AI_DIR"
      # A clean environment: only what the service needs.
      token="$(cat "$AI_TOKEN_FILE")"
      extra=()
      if [[ "${gemini[0]}" == "GEMINI_ENABLED=1" ]]; then
        set -a
        # shellcheck disable=SC1090
        . "$GEMINI_ENV_FILE"
        set +a
        extra=(GEMINI_MODEL="${GEMINI_MODEL:-}" GEMINI_API_KEY="${GEMINI_API_KEY:-}")
        if [[ -n "${GEMINI_CONVERSATION_MODEL:-}" ]]; then
          extra+=(GEMINI_CONVERSATION_MODEL="$GEMINI_CONVERSATION_MODEL")
        fi
      fi
      launch ai env -i PATH="/usr/bin:/bin" HOME="$HOME" LANG=C.UTF-8 \
        MALAZ_AI_SERVICE_TOKEN="$token" "${gemini[@]}" "${extra[@]}" \
        "$AI_PYTHON" -m uvicorn assess_api:build_app --factory \
        --host 127.0.0.1 --port "$AI_PORT" --no-access-log --no-server-header --log-level warning
    )
    wait_for "$AI_URL/health" "AI assessment service"
    log "ai: ready on $AI_URL (loopback)"
  fi
  assert_loopback "$AI_PORT"
}

status() {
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

restart_api() {
  stop_service api
  "$ROOT/scripts/preview/start.sh" >/dev/null
  log "api: restarted"
}

case "${1:-}" in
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
*) fail "usage: ai-service.sh start [--enable-gemini] | stop | status | use-remote [assessment|conversation|both] | use-mock" ;;
esac
