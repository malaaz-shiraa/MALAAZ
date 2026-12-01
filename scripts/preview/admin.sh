#!/usr/bin/env bash
# Creates the preview's first platform administrator in the isolated preview
# database. Interactive: the password is typed at a hidden prompt.
#
#   scripts/preview/admin.sh <username> "<display name>"
source "$(dirname "${BASH_SOURCE[0]}")/common.sh"

[[ $# -eq 2 ]] || fail 'usage: scripts/preview/admin.sh <username> "<display name>"'
start_postgres
check_database
cd "$ROOT/server"
with_preview_env env -u MALAZ_MIGRATION_DATABASE_URL node scripts/bootstrap-platform-admin.js "$1" "$2"
