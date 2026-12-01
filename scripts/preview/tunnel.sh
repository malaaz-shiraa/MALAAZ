#!/usr/bin/env bash
# Exposes the preview web server (127.0.0.1:4173, and nothing else) through
# Cloudflare. Three modes:
#
#   scripts/preview/tunnel.sh --quick
#       Temporary PUBLIC demo on a random https://*.trycloudflare.com URL.
#       No Cloudflare account, no domain, no Cloudflare Access.
#
#   scripts/preview/tunnel.sh --public
#       Named tunnel on the hostname in ~/.config/malaz-preview/hostname,
#       PUBLIC (no Cloudflare Access). Token from store-token.sh, passed to
#       cloudflared with --token-file. The connector starts first; the pushed
#       route must map only to http://127.0.0.1:4173, then the public hostname
#       is verified. Any failure stops the connector.
#
#   scripts/preview/tunnel.sh
#       Named tunnel protected by Cloudflare Access (verified before and after
#       connecting).
#
# Every mode runs the same safety checks first and re-checks the public URL
# afterwards; the tunnel is stopped if anything fails. In every mode staff
# routes still require a staff session (Argon2id, CSRF, roles).
# Stop with: scripts/preview/stop.sh --tunnel
source "$(dirname "${BASH_SOURCE[0]}")/common.sh"

case "${1:-}" in
--quick) mode=quick ;;
--public) mode=public ;;
"") mode=access ;;
*) fail "usage: tunnel.sh [--quick | --public]" ;;
esac
[[ $# -le 1 ]] || fail "usage: tunnel.sh [--quick | --public]"

cloudflared="$(find_cloudflared)" || fail "cloudflared is not installed (see docs/operations/team-preview.md)"

check() {
  local label="$1"
  shift
  if ("$@") >/dev/null 2>&1; then log "  ok    $label"; else fail "safety check failed: $label"; fi
}
http_is() { [[ "$(curl -s -o /dev/null -w '%{http_code}' "${@:2}")" == "$1" ]]; }
dataset_code_resolves() {
  # Proves the preview's import HMAC key matches the seeded data without
  # printing the code or the response.
  local code
  code="$(node -e 'process.stdout.write(require(process.argv[1])[0].tracking_code)' "$ROOT/data/source/requests.json")"
  http_is 200 -X POST -H 'content-type: application/json' \
    --data "{\"trackingCode\":\"$code\"}" "$API_URL/api/v1/tracking/lookup"
}
no_other_tunnel() {
  ! pid_of tunnel >/dev/null && [[ -z "$(pgrep -x cloudflared || true)" ]]
}
build_has_service_worker() {
  [[ -f "$ROOT/client/dist-preview/index.html" && -f "$ROOT/client/dist-preview/service-worker.js" ]] &&
    grep -q 'name="robots" content="noindex' "$ROOT/client/dist-preview/index.html" &&
    http_is 200 "$WEB_URL/service-worker.js"
}
web_accepts() {
  local wanted="$1"
  if ! tr ',' '\n' <"$STATE_DIR/web.hosts" 2>/dev/null | grep -qxF "$wanted"; then
    log "restarting the web server to accept $wanted"
    stop_service web >/dev/null
    MALAZ_PREVIEW_HOSTS_OVERRIDE="$wanted" "$ROOT/scripts/preview/start.sh" >/dev/null
  fi
}
# The public URL must be served by THIS preview build: noindex header and
# robots meta (only the preview build has them), the preview API's health
# answer, and staff/admin APIs closed without a session. This catches a
# dashboard route that points at any other port (e.g. the dev servers).
public_is_preview() {
  local url="$1"
  curl -sI --max-time 15 "$url/" | grep -qi '^x-robots-tag: noindex' &&
    curl -s --max-time 15 "$url/" | grep -q 'name="robots" content="noindex' &&
    curl -s --max-time 15 "$url/api/v1/health" | grep -q '"MALAZ API is running"' &&
    http_is 401 --max-time 15 "$url/api/v1/dashboard/centers" &&
    http_is 401 --max-time 15 "$url/api/v1/admin/staff"
}

log "safety checks:"
check "no other cloudflared / tunnel process running" no_other_tunnel
check "database isolated (malaz_qa, own server, own HMAC keys)" check_database
check "preview API healthy" http_is 200 "$API_URL/api/v1/health"
check "preview API ready (database reachable)" http_is 200 "$API_URL/api/v1/health/ready"
check "HMAC configuration works (dataset tracking code resolves)" dataset_code_resolves
check "staff routes require a session" http_is 401 "$WEB_URL/api/v1/dashboard/centers"
check "admin routes require a session" http_is 401 "$WEB_URL/api/v1/admin/staff"
check "preview database bound to 127.0.0.1 only" assert_loopback "$PG_PORT"
check "preview API bound to 127.0.0.1 only" assert_loopback "$API_PORT"
check "preview web bound to 127.0.0.1 only" assert_loopback "$WEB_PORT"
check "production build with service worker and noindex" build_has_service_worker
check "unknown Host header rejected" http_is 403 -H 'Host: unknown.invalid' "$WEB_URL/"

# ---------------------------------------------------------------- quick
if [[ "$mode" == quick ]]; then
  web_accepts .trycloudflare.com
  check "web accepts *.trycloudflare.com" http_is 200 -H 'Host: demo.trycloudflare.com' -H 'X-Forwarded-Proto: https' "$WEB_URL/"
  : >"$STATE_DIR/tunnel.log"
  launch tunnel "$cloudflared" tunnel --no-autoupdate --url "$WEB_URL"
  url=""
  for _ in $(seq 1 90); do
    url="$(grep -oE 'https://[a-z0-9-]+\.trycloudflare\.com' "$STATE_DIR/tunnel.log" | head -1 || true)"
    [[ -n "$url" ]] && break
    pid_of tunnel >/dev/null || break
    sleep 0.5
  done
  [[ -n "$url" ]] || {
    stop_service tunnel >/dev/null
    fail "quick tunnel did not report a URL (see $STATE_DIR/tunnel.log)"
  }
  for _ in $(seq 1 60); do
    http_is 200 --max-time 10 "$url/api/v1/health" && break
    sleep 1
  done
  if ! public_is_preview "$url"; then
    stop_service tunnel >/dev/null
    fail "public URL did not pass the post-start checks; tunnel stopped"
  fi
  printf '%s' "$url" >"$STATE_DIR/quick-url"
  printf 'quick' >"$STATE_DIR/tunnel.mode"
  log ""
  log "PUBLIC preview (no Cloudflare Access, anyone with the URL): $url"
  log "Stop it with: scripts/preview/stop.sh --tunnel"
  exit 0
fi

# ---------------------------------------------------------------- named
[[ -f "$TOKEN_FILE" ]] || fail "missing $TOKEN_FILE; run scripts/preview/store-token.sh"
[[ "$(stat -c %a "$TOKEN_FILE")" == "600" ]] || fail "$TOKEN_FILE must be mode 600"
[[ -f "$HOSTNAME_FILE" ]] || fail "missing $HOSTNAME_FILE (the public hostname)"
host="$(tr -d '[:space:]' <"$HOSTNAME_FILE")"
[[ "$host" =~ ^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$ ]] ||
  fail "invalid hostname in $HOSTNAME_FILE"
token_ok() {
  node -e '
    const t = require("fs").readFileSync(process.argv[1], "utf8").trim();
    const p = JSON.parse(Buffer.from(t, "base64").toString("utf8"));
    if (!p.a || !/^[0-9a-f-]{36}$/i.test(p.t) || !p.s) process.exit(1);
  ' "$TOKEN_FILE"
}
# The tunnel ID inside the token is not secret; the account tag and secret
# are never read out.
token_tunnel_id() {
  node -e 'process.stdout.write(JSON.parse(Buffer.from(require("fs").readFileSync(process.argv[1], "utf8").trim(), "base64").toString("utf8")).t)' "$TOKEN_FILE"
}
check "tunnel token well-formed (mode 600)" token_ok
tunnel_id="$(token_tunnel_id)"
web_accepts "$host"
check "web accepts $host (over HTTPS)" http_is 200 -H "Host: $host" -H 'X-Forwarded-Proto: https' "$WEB_URL/"
check "web redirects plain HTTP for $host" http_is 308 -H "Host: $host" "$WEB_URL/"

# Access mode only: Access answers at the edge without a connector, so the
# hostname must already redirect to the Access login before connecting.
if [[ "$mode" == access ]]; then
  read -r pre_status pre_location < <(curl -s -o /dev/null --max-time 20 \
    -w '%{http_code} %{redirect_url}\n' "https://$host/" || echo "000 -")
  [[ "$pre_status" =~ ^30[23]$ && "$pre_location" == *".cloudflareaccess.com/"* ]] ||
    fail "https://$host is not protected by Cloudflare Access (answered $pre_status); create the Access application first"
fi

# Connector first. --token-file keeps the token out of argv, the
# environment, the process list and shell history.
: >"$STATE_DIR/tunnel.log"
launch tunnel "$cloudflared" tunnel --no-autoupdate run --token-file "$TOKEN_FILE"
stop_and_fail() {
  stop_service tunnel >/dev/null
  rm -f "$STATE_DIR/tunnel.mode"
  fail "$1; connector stopped"
}
for _ in $(seq 1 90); do
  grep -q 'Registered tunnel connection' "$STATE_DIR/tunnel.log" && break
  pid_of tunnel >/dev/null || break
  sleep 0.5
done
pid_of tunnel >/dev/null || fail "cloudflared exited (see $STATE_DIR/tunnel.log)"
grep -q 'Registered tunnel connection' "$STATE_DIR/tunnel.log" ||
  stop_and_fail "the connector did not register with Cloudflare"
log "  ok    connector registered with Cloudflare"
grep -qi "tunnelID=$tunnel_id" "$STATE_DIR/tunnel.log" ||
  stop_and_fail "the connector is not running tunnel $tunnel_id"
log "  ok    connector runs tunnel $tunnel_id"

# Never let a secret reach the log: the token or any part of its secret.
token_in_log() {
  node -e '
    const fs = require("fs");
    const t = fs.readFileSync(process.argv[1], "utf8").trim();
    const p = JSON.parse(Buffer.from(t, "base64").toString("utf8"));
    const log = fs.readFileSync(process.argv[2], "utf8");
    process.exit([t, p.s].some((v) => v && log.includes(v)) ? 0 : 1);
  ' "$TOKEN_FILE" "$STATE_DIR/tunnel.log"
}
if token_in_log; then
  : >"$STATE_DIR/tunnel.log"
  stop_and_fail "the tunnel log contained token material (log wiped)"
fi

# The dashboard-managed ingress is pushed to the connector. Every rule must
# map to the preview web server or to a fixed HTTP status, so no other local
# port (3000, 5173, 3001, 55433, ...) can ever be reached through the tunnel.
ingress_only_preview() {
  node -e '
    const lines = require("fs").readFileSync(process.argv[1], "utf8").split("\n");
    const line = lines.reverse().find((l) => l.includes("Updated to new configuration"));
    if (!line) process.exit(2);
    const raw = line.match(/config="(.*)" version=/);
    if (!raw) process.exit(2);
    const config = JSON.parse(JSON.parse(`"${raw[1]}"`));
    const allowed = /^(https?:\/\/(127\.0\.0\.1|localhost):4173\/?|http_status:\d{3})$/;
    const rules = config.ingress ?? [];
    const bad = rules.filter((rule) => !allowed.test(rule.service ?? ""));
    const routesHost = rules.some((rule) => rule.hostname === process.argv[2]);
    process.exit(rules.length && !bad.length && routesHost ? 0 : 1);
  ' "$STATE_DIR/tunnel.log" "$host"
}
for _ in $(seq 1 20); do
  grep -q 'Updated to new configuration' "$STATE_DIR/tunnel.log" && break
  sleep 0.5
done
ingress_only_preview ||
  stop_and_fail "the tunnel route is not limited to $host -> http://127.0.0.1:4173"
log "  ok    tunnel route: $host -> http://127.0.0.1:4173 only"

if [[ "$mode" == access ]]; then
  for path in / /api/v1/health /staff/login /robots.txt; do
    read -r status location < <(curl -s -o /dev/null --max-time 15 -w '%{http_code} %{redirect_url}\n' "https://$host$path" || echo "000 -")
    if ! [[ "$status" =~ ^30[23]$ && "$location" == *".cloudflareaccess.com/"* ]]; then
      stop_service tunnel
      fail "public path $path is reachable without Cloudflare Access; tunnel stopped"
    fi
  done
  printf 'access' >"$STATE_DIR/tunnel.mode"
  log "tunnel: connected; https://$host requires Cloudflare Access"
  exit 0
fi

# Verify through the public edge. HTTPS first; if this machine cannot
# complete a TLS handshake with the hostname at all (some networks filter
# TLS by server name), the same checks run over plain HTTP through the same
# Cloudflare edge and tunnel, and that is reported.
# Plain HTTP must only ever redirect page loads to HTTPS (308, set by the
# preview server itself, recognisable by its noindex header) and refuse
# everything else, so no password or tracking code travels unencrypted.
http_refused() {
  local url="http://$host" status location
  read -r status location < <(curl -s -o /dev/null -D "$STATE_DIR/http-headers" --max-time 10 \
    -w '%{http_code} %{redirect_url}\n' "$url/" || echo "000 -")
  local own=false
  grep -qi '^x-robots-tag: noindex' "$STATE_DIR/http-headers" 2>/dev/null && own=true
  rm -f "$STATE_DIR/http-headers"
  [[ "$status" == 308 && "$location" == "https://$host/" ]] && $own &&
    [[ "$(curl -s --max-time 10 -X POST -H 'content-type: application/json' --data '{}' "$url/api/v1/requests")" == *HTTPS_REQUIRED* ]]
}

# Verify through the public edge. HTTPS first. If this machine cannot
# complete a TLS handshake with the hostname at all (some networks filter
# TLS by server name), HTTPS is reported as pending an external check;
# HTTP is used only to prove the route reaches this preview and is refused.
scheme=""
for _ in $(seq 1 30); do
  if http_is 200 --max-time 10 "https://$host/api/v1/health"; then
    scheme=https
    break
  fi
  if [[ "$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 "https://$host/" || true)" == 000 ]] &&
    http_refused; then
    scheme=pending
    break
  fi
  sleep 1
done
[[ -n "$scheme" ]] || stop_and_fail "https://$host did not answer through the tunnel"
if [[ "$scheme" == https ]]; then
  public_is_preview "https://$host" ||
    stop_and_fail "https://$host is not serving this preview with its protections"
  http_refused || stop_and_fail "plain HTTP is not redirected/refused on $host"
  log "  ok    https://$host serves this preview; staff and admin APIs require a session"
  log "  ok    plain HTTP is redirected to HTTPS and never carries credentials"
  printf 'verified' >"$STATE_DIR/https-status"
else
  log "  ok    the route reaches this preview; plain HTTP is redirected (308) and POST is refused"
  log "  PENDING  HTTPS could not be tested from this machine (TLS to $host times out on"
  log "           this network). Open https://$host from another network or mobile data."
  printf 'pending-external-check' >"$STATE_DIR/https-status"
fi
printf 'public' >"$STATE_DIR/tunnel.mode"
log ""
log "PUBLIC preview (no Cloudflare Access): https://$host"
log "Stop it with: scripts/preview/stop.sh --tunnel"
