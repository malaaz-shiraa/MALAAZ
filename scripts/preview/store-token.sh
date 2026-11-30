#!/usr/bin/env bash
# Stores the Cloudflare named-tunnel token for the team preview.
#
#   scripts/preview/store-token.sh
#
# - The token is read at a hidden prompt: it is not echoed, not passed as a
#   command-line argument (so not in `ps` or shell history) and not logged.
# - It is checked to be a well-formed tunnel token, then written atomically
#   to ~/.config/malaz-preview/tunnel-token with mode 600.
# - Only the tunnel ID (not secret) is printed, so it can be compared with
#   the Zero Trust dashboard.
source "$(dirname "${BASH_SOURCE[0]}")/common.sh"
set +x # never trace this script

[[ -t 0 ]] || fail "run this in an interactive terminal (the token is read at a hidden prompt)"

IFS= read -rsp 'Cloudflare tunnel token (input hidden): ' token
echo
[[ -n "$token" ]] || fail "empty token"

# printf is a shell builtin: the token reaches Node through a pipe, never
# through argv or the environment.
printf '%s' "$token" | TOKEN_FILE="$TOKEN_FILE" node -e '
  const fs = require("fs");
  const path = require("path");
  let raw = "";
  process.stdin.on("data", (chunk) => (raw += chunk)).on("end", () => {
    const token = raw.trim();
    let parsed;
    try {
      parsed = JSON.parse(Buffer.from(token, "base64").toString("utf8"));
    } catch {
      parsed = null;
    }
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (!parsed || typeof parsed.a !== "string" || !uuid.test(parsed.t ?? "") || typeof parsed.s !== "string") {
      console.error("[malaz-preview] ERROR: this is not a Cloudflare tunnel token (nothing was saved)");
      process.exit(1);
    }
    const target = process.env.TOKEN_FILE;
    const temp = path.join(path.dirname(target), `.tunnel-token.${process.pid}`);
    fs.writeFileSync(temp, token, { mode: 0o600 });
    fs.renameSync(temp, target);
    console.log(`[malaz-preview] token saved (mode 600). Tunnel ID: ${parsed.t}`);
  });
'
unset token
chmod 600 "$TOKEN_FILE"
