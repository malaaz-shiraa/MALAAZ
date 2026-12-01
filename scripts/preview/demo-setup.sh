#!/usr/bin/env bash
# Provisions the competition demo on the isolated preview database (malaz_qa):
# the organization "ملاذ" owning the 12 aid centers, and ngo_admin,
# ngo_operator and ngo_viewer accounts. Interactive; passwords are typed at
# hidden prompts. Run scripts/preview/admin.sh first (platform administrator).
#
#   scripts/preview/demo-setup.sh
#
# Refuses to run against anything but the preview malaz_qa, so demo
# ownership and accounts can never reach malaz_dev.
source "$(dirname "${BASH_SOURCE[0]}")/common.sh"

[[ -t 0 ]] || fail "run this in an interactive terminal"
start_postgres
check_database
cd "$ROOT/server"
with_preview_env env -u MALAZ_MIGRATION_DATABASE_URL node scripts/provision-demo.js
