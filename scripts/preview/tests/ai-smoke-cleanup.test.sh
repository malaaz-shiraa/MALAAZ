#!/usr/bin/env bash
# Regression tests for the smoke-test service cleanup
# (fixes "pidfile: unbound variable", which left a service listening).
# Uses an isolated state directory and a dummy process whose command line
# looks like the smoke service. No network, no Gemini.
#   bash scripts/preview/tests/ai-smoke-cleanup.test.sh
set -uo pipefail
# Job control: background scenarios must receive SIGINT like a terminal
# session would (non-interactive shells ignore SIGINT in async jobs).
set -m
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
WORK="$(mktemp -d)"
export XDG_STATE_HOME="$WORK/state" XDG_CONFIG_HOME="$WORK/config" XDG_DATA_HOME="$WORK/data"
PORT=45678
failures=0
pass() { printf 'ok    %s\n' "$1"; }
bad() { printf 'FAIL  %s\n' "$1"; failures=$((failures + 1)); }
alive() { kill -0 "$1" 2>/dev/null; }
pid_of_dummy() { cat "$XDG_STATE_HOME/malaz-preview/ai-smoke.pid" 2>/dev/null; }

# A subshell that behaves like smoke_test: install cleanup, launch the
# dummy "service", then end in the given way.
# Always run in the background (`scenario X &`): the function body then runs
# in that background subshell itself, which installs the traps.
scenario() {
  local ending="$1"
  exec 2>/dev/null
  # shellcheck disable=SC1091
  source "$ROOT/scripts/preview/common.sh"
  install_smoke_cleanup
  launch_smoke_service "$PORT" python3 -c 'import time; time.sleep(60)' \
    -m uvicorn assess_api:build_app --factory --host 127.0.0.1 --port "$PORT" --log-level warning
  case "$ending" in
  success) exit 0 ;;
  failure) fail "simulated failure" ;;
  unbound) echo "$undefined_variable" ;; # set -u error
  wait)
    sleep 30 &
    SMOKE_CHILD=$!
    wait "$SMOKE_CHILD"
    ;;
  esac
}

check_stopped() {
  local label="$1" pid="$2"
  sleep 0.5
  if [[ -n "$pid" ]] && alive "$pid"; then
    bad "$label: dummy service $pid still running"
    kill -KILL "$pid" 2>/dev/null
  else
    pass "$label: temporary service stopped"
  fi
  [[ -e "$XDG_STATE_HOME/malaz-preview/ai-smoke.pid" ]] && bad "$label: PID file left" || true
}

for ending in success failure unbound; do
  scenario "$ending" &
  runner=$!
  sleep 0.6
  pid="$(pid_of_dummy)"
  wait "$runner"
  check_stopped "$ending" "$pid"
done

for signal in TERM INT; do
  scenario wait &
  runner=$!
  sleep 0.8
  pid="$(pid_of_dummy)"
  started=$SECONDS
  kill -"$signal" "$runner"
  wait "$runner" 2>/dev/null
  if ((SECONDS - started > 5)); then bad "SIG$signal: cleanup waited for the child"; fi
  check_stopped "SIG$signal" "$pid"
done

# Missing and empty PID files: no error under set -u.
(
  # shellcheck disable=SC1091
  source "$ROOT/scripts/preview/common.sh"
  stop_smoke_service
  : >"$SMOKE_PIDFILE"
  : >"$SMOKE_PORTFILE"
  stop_smoke_service
) && pass "missing or empty PID file handled" || bad "missing or empty PID file"

# An unrelated process named in the PID file is never touched.
sleep 60 &
unrelated=$!
(
  # shellcheck disable=SC1091
  source "$ROOT/scripts/preview/common.sh"
  printf '%s' "$unrelated" >"$SMOKE_PIDFILE"
  printf '%s' "$PORT" >"$SMOKE_PORTFILE"
  stop_smoke_service
)
alive "$unrelated" && pass "unrelated process left alone" || bad "unrelated process was killed"
kill "$unrelated" 2>/dev/null

# A service that already exited unexpectedly: cleanup still succeeds.
(
  # shellcheck disable=SC1091
  source "$ROOT/scripts/preview/common.sh"
  install_smoke_cleanup
  launch_smoke_service "$PORT" python3 -c 'pass' -m uvicorn assess_api:build_app --port "$PORT"
  sleep 0.5
  exit 0
) 2>/dev/null && pass "service that exited on its own: clean exit" || bad "exited service broke cleanup"

# A leftover from an interrupted earlier run is stopped by the next run.
(
  # shellcheck disable=SC1091
  source "$ROOT/scripts/preview/common.sh"
  launch_smoke_service "$PORT" python3 -c 'import time; time.sleep(60)' \
    -m uvicorn assess_api:build_app --port "$PORT" --log-level warning
)
sleep 0.4
leftover="$(pid_of_dummy)"
(
  # shellcheck disable=SC1091
  source "$ROOT/scripts/preview/common.sh"
  stop_smoke_service
) >/dev/null
check_stopped "leftover from an earlier run" "$leftover"

rm -rf "$WORK"
if ((failures)); then
  printf '%d failure(s)\n' "$failures"
  exit 1
fi
printf 'all smoke cleanup scenarios passed\n'
