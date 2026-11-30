#!/usr/bin/env bash
# Connects the named Cloudflare Tunnel in front of the preview web server.
# Fails closed: the tunnel is only started when the public hostname is
# already protected by Cloudflare Access, and is shut down again if any
# public path answers without an Access challenge.
#
#   scripts/preview/tunnel.sh
#
# Needs (see docs/operations/team-preview.md):
#   ~/.config/malaz-preview/tunnel-token  mode 600, from the Zero Trust dashboard
#   ~/.config/malaz-preview/hostname      the public hostname
# The token is handed to cloudflared through the environment, so it never
# appears on a command line, in the process list or in shell history.
# Unauthenticated "quick" tunnels are intentionally not supported: they
# cannot be protected by Cloudflare Access.
source "$(dirname "${BASH_SOURCE[0]}")/common.sh"

cloudflared="$(find_cloudflared)" || fail "cloudflared is not installed (see docs/operations/team-preview.md)"
pid_of tunnel >/dev/null && {
  log "tunnel: already running"
  exit 0
}
[[ -f "$TOKEN_FILE" ]] || fail "missing $TOKEN_FILE"
[[ "$(stat -c %a "$TOKEN_FILE")" == "600" ]] || fail "$TOKEN_FILE must be mode 600"
[[ -f "$HOSTNAME_FILE" ]] || fail "missing $HOSTNAME_FILE (the public hostname)"
host="$(tr -d '[:space:]' <"$HOSTNAME_FILE")"
[[ "$host" =~ ^[a-z0-9.-]+$ ]] || fail "invalid hostname in $HOSTNAME_FILE"
curl -fsS -o /dev/null "$WEB_URL/api/v1/health" || fail "preview stack is not running; run start.sh first"
curl -fsS -o /dev/null -H "Host: $host" "$WEB_URL/" ||
  fail "the web server does not accept $host; restart it (stop.sh --web && start.sh)"
check_database

# An anonymous request must be redirected to the Cloudflare Access login.
# Access answers at the edge even before the tunnel is connected.
access_protected() {
  local path="$1" status location
  read -r status location < <(curl -s -o /dev/null --max-time 15 \
    -w '%{http_code} %{redirect_url}\n' "https://$host$path" || echo "000 -")
  [[ "$status" =~ ^(302|303)$ && "$location" == *".cloudflareaccess.com/"* ]] && return 0
  [[ "$status" =~ ^(401|403)$ ]] && curl -sI --max-time 15 "https://$host$path" | grep -qi '^cf-access-' && return 0
  log "  https://$host$path answered $status ${location:-}"
  return 1
}
access_protected / ||
  fail "https://$host is not protected by Cloudflare Access; create the Access application first (docs/operations/team-preview.md)"

TUNNEL_TOKEN="$(cat "$TOKEN_FILE")" launch tunnel "$cloudflared" tunnel --no-autoupdate run
for _ in $(seq 1 60); do
  grep -q 'Registered tunnel connection' "$STATE_DIR/tunnel.log" && break
  pid_of tunnel >/dev/null || break
  sleep 0.5
done
pid_of tunnel >/dev/null || fail "cloudflared exited (see $STATE_DIR/tunnel.log)"

# Re-check with the tunnel live, including the API and a deep link.
for path in / /api/v1/health /staff/login /robots.txt; do
  if ! access_protected "$path"; then
    stop_service tunnel
    fail "public path $path is reachable without Cloudflare Access; tunnel stopped"
  fi
done
log "tunnel: connected; https://$host requires Cloudflare Access"
