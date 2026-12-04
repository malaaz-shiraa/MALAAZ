#!/usr/bin/env bash
# Platform-neutral CI entry point: any CI system (or a developer) runs
#
#   bash scripts/ci.sh                 install + every gate that needs no services
#   bash scripts/ci.sh --database      also the PostgreSQL suites + backup/restore drill
#   bash scripts/ci.sh --browser       also the real-Chrome suites
#   bash scripts/ci.sh --no-install    reuse node_modules and ai/.venv
#   bash scripts/ci.sh --no-python     skip the Python service tests
#
# Needs no secret: unit tests use placeholder values, the AI service tests use
# a fake Gemini, database and browser suites create their own throwaway
# cluster with random keys. Nothing is deployed, pushed or published.
# Requirements: Node.js 24+ and npm 11+; Python 3.11+ (service tests);
# PostgreSQL 16 server binaries (--database, --browser); Google Chrome (--browser).
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
INSTALL=1
PYTHON=1
DATABASE=0
BROWSER=0
for arg in "$@"; do
  case "$arg" in
    --no-install) INSTALL=0 ;;
    --no-python) PYTHON=0 ;;
    --database) DATABASE=1 ;;
    --browser) BROWSER=1 ;;
    *)
      echo "unknown argument: $arg" >&2
      exit 2
      ;;
  esac
done

step() { printf '\n[ci] ── %s\n' "$*"; }

# Placeholders for code paths that validate configuration at import time.
# They are not credentials and reach no database: unit tests mock Prisma.
export DATABASE_URL="${CI_DATABASE_URL:-postgresql://ci:ci@127.0.0.1:1/malaz_ci?schema=public}"
export NODE_ENV=test AI_PROVIDER=mock CONVERSATION_AI_PROVIDER=mock

if ((INSTALL)); then
  step "install (npm ci, lockfile only)"
  npm ci --no-audit --no-fund
fi
step "generate the Prisma client"
npm run prisma:generate --workspace server
step "Prisma schema validation"
(cd server && ../node_modules/.bin/prisma validate --config prisma.config.js)
step "lint"
npm run lint
step "formatting"
npm run format:check
step "whitespace errors"
git diff --check HEAD
step "secret scan"
npm run check:secrets
step "unit and API tests (client, server)"
npm test
step "script tests"
npm run test:scripts
step "production build"
npm run build

if ((PYTHON)); then
  step "Python AI service tests (fake Gemini, no network calls)"
  if ((INSTALL)) || [[ ! -x ai/.venv/bin/python ]]; then
    python3 -m venv ai/.venv
    ai/.venv/bin/pip install --quiet --only-binary :all: -r ai/requirements-dev.txt
  fi
  (cd ai && .venv/bin/python -m pytest -q tests)
fi
if ((DATABASE)); then
  step "PostgreSQL suites and backup/restore drill (throwaway cluster)"
  bash tests/database/run.sh
fi
if ((BROWSER)); then
  step "browser suites (throwaway cluster, real Chrome)"
  bash tests/browser/run.sh
fi
printf '\n[ci] all requested gates passed\n'
