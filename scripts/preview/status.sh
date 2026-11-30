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

if [[ -f "$HOSTNAME_FILE" ]]; then
  host="$(tr -d '[:space:]' <"$HOSTNAME_FILE")"
  echo "public (https://$host)"
  read -r status location < <(curl -s -o /dev/null --max-time 15 -w '%{http_code} %{redirect_url}\n' "https://$host/" || echo "000 -")
  if [[ "$status" =~ ^30[23]$ && "$location" == *".cloudflareaccess.com/"* ]]; then
    printf '  ok    anonymous visitors are sent to Cloudflare Access\n'
  elif [[ "$status" == 200 ]]; then
    printf '  FAIL  reachable WITHOUT Cloudflare Access; run scripts/preview/stop.sh --tunnel now\n'
    problems=$((problems + 1))
  else
    printf '  --    public hostname answered %s (tunnel down or Access not configured)\n' "$status"
  fi
fi

((problems == 0)) && echo "all checks passed" || echo "$problems problem(s); logs in $STATE_DIR"
exit $((problems > 0))
