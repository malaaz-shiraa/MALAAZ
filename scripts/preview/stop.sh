#!/usr/bin/env bash
# Stops the team preview. The tunnel goes first so no visitor reaches a
# half-stopped stack; the API is stopped gracefully (in-flight requests and
# transactions finish). The developer servers on :3000 and :5173 and the
# developer database are not touched.
#
#   scripts/preview/stop.sh            tunnel, web and API
#   scripts/preview/stop.sh --all      also the preview database cluster
#   scripts/preview/stop.sh --tunnel   only the tunnel (preview stays local)
#   scripts/preview/stop.sh --web      only the web server
source "$(dirname "${BASH_SOURCE[0]}")/common.sh"

case "${1:-}" in
--tunnel) stop_service tunnel && rm -f "$STATE_DIR/quick-url" "$STATE_DIR/tunnel.mode" "$STATE_DIR/https-status" ;;
--web) stop_service web ;;
"" | --all)
  stop_service tunnel
  rm -f "$STATE_DIR/quick-url" "$STATE_DIR/tunnel.mode" "$STATE_DIR/https-status"
  stop_service web
  stop_service api
  if [[ "${1:-}" == "--all" ]]; then stop_postgres; fi
  ;;
*) fail "unknown option: $1" ;;
esac
