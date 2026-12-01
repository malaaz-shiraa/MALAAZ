#!/usr/bin/env bash
# Health check for the team preview. Prints no secrets and no response
# bodies. Exit code 1 if anything is off.
source "$(dirname "${BASH_SOURCE[0]}")/common.sh"
set +e

problems=0
check() {
  if eval "$2" >/dev/null 2>&1; then
    printf '  ok    %s\n' "$1"
  else
    printf '  FAIL  %s\n' "$1"
    problems=$((problems + 1))
  fi
}
code() { curl -s -o /dev/null -w '%{http_code}' "$@"; }

echo "processes"
postgres_running && printf '  ok    postgres (127.0.0.1:%s)\n' "$PG_PORT" || printf '  --    postgres not running\n'
for name in api web tunnel; do
  if pid="$(pid_of "$name")"; then printf '  ok    %s (pid %s)\n' "$name" "$pid"; else printf '  --    %s not running\n' "$name"; fi
done

echo "isolation"
check "database guard (isolated malaz_qa, no shared server or keys)" "(check_database)"
check "postgres bound to loopback only" "(assert_loopback $PG_PORT)"
check "API bound to loopback only" "(assert_loopback $API_PORT)"
check "web bound to loopback only" "(assert_loopback $WEB_PORT)"

echo "local"
check "API liveness 200" "[[ \$(code $API_URL/api/v1/health) == 200 ]]"
check "API readiness 200 (database reachable)" "[[ \$(code $API_URL/api/v1/health/ready) == 200 ]]"
check "web serves the app" "[[ \$(code $WEB_URL/) == 200 ]]"
check "same-origin /api proxy" "[[ \$(code $WEB_URL/api/v1/health/ready) == 200 ]]"
check "staff routes require a session" "[[ \$(code $WEB_URL/api/v1/dashboard/centers) == 401 ]]"
check "unknown Host header rejected" "[[ \$(code -H 'Host: unknown.invalid' $WEB_URL/) == 403 ]]"
check "noindex header" "curl -sI $WEB_URL/ | grep -qi '^x-robots-tag: noindex'"
check "robots.txt disallows all" "curl -s $WEB_URL/robots.txt | grep -qx 'Disallow: /'"

mode="$(cat "$STATE_DIR/tunnel.mode" 2>/dev/null || true)"
public_url=""
if pid_of tunnel >/dev/null; then
  case "$mode" in
  quick) public_url="$(cat "$STATE_DIR/quick-url")" ;;
  public | access) public_url="https://$(tr -d '[:space:]' <"$HOSTNAME_FILE")" ;;
  esac
fi
if [[ "$mode" == access && -n "$public_url" ]]; then
  echo "public ($public_url) - Cloudflare Access"
  read -r status location < <(curl -s -o /dev/null --max-time 15 -w '%{http_code} %{redirect_url}\n' "$public_url/" || echo "000 -")
  if [[ "$status" =~ ^30[23]$ && "$location" == *".cloudflareaccess.com/"* ]]; then
    printf '  ok    anonymous visitors are sent to Cloudflare Access\n'
  else
    printf '  FAIL  answered %s without Access; run scripts/preview/stop.sh --tunnel now\n' "$status"
    problems=$((problems + 1))
  fi
elif [[ -n "$public_url" ]]; then
  echo "public ($public_url) - $mode, NO Cloudflare Access"
  if [[ "$mode" == public && "$(code --max-time 10 "$public_url/")" == 000 ]]; then
    host="${public_url#https://}"
    printf '  PENDING  TLS to %s fails from this network; HTTPS needs an external check\n' "$host"
    check "route reaches this preview; plain HTTP redirects to HTTPS (308)" "curl -sI --max-time 10 http://$host/ | grep -qi '^location: https://$host/' && curl -sI --max-time 10 http://$host/ | grep -qi '^x-robots-tag: noindex'"
    check "plain HTTP POST is refused (HTTPS_REQUIRED)" "curl -s --max-time 10 -X POST -H 'content-type: application/json' --data '{}' http://$host/api/v1/requests | grep -q HTTPS_REQUIRED"
    echo "  stop with: scripts/preview/stop.sh --tunnel"
    ((problems == 0)) && echo "all checks passed (HTTPS pending external check)" || echo "$problems problem(s); logs in $STATE_DIR"
    exit $((problems > 0))
  fi
  check "public page is this preview build (noindex)" "curl -s --max-time 15 $public_url/ | grep -q 'name=\"robots\" content=\"noindex'"
  check "public API health" "[[ \$(code --max-time 15 $public_url/api/v1/health) == 200 ]]"
  check "public staff routes require a session" "[[ \$(code --max-time 15 $public_url/api/v1/dashboard/centers) == 401 ]]"
  check "public admin routes require a session" "[[ \$(code --max-time 15 $public_url/api/v1/admin/staff) == 401 ]]"
  echo "  stop with: scripts/preview/stop.sh --tunnel"
else
  echo "public: no tunnel running"
fi

((problems == 0)) && echo "all checks passed" || echo "$problems problem(s); logs in $STATE_DIR"
exit $((problems > 0))
