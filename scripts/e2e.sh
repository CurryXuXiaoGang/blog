#!/usr/bin/env bash
# Why: single entry-point for the full e2e suite so make e2e is deterministic
# and the compose stack is always cleaned up regardless of how the script exits.
set -euo pipefail

# Resolve repo root from the script's own location; works in bash 3.2.
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"

COMPOSE_FILE="${REPO_ROOT}/docker-compose.yml"
COMPOSE_PROJECT="curryxu-e2e"

export POSTGRES_PORT=5532
export API_PORT=8100
export WEB_PORT=3100

# Exported for Playwright so test files can read them.
export API_BASE_URL="http://localhost:${API_PORT}/api/v1"
export E2E_COMPOSE_PROJECT="${COMPOSE_PROJECT}"
export E2E_COMPOSE_FILE="${COMPOSE_FILE}"
export E2E_API_SERVICE="api"

# The trap runs on every exit path: normal exit, error (set -e), INT, and TERM.
# This guarantees the compose stack is torn down even if web build or browser
# install fails.
_teardown() {
  echo "==> e2e.sh: tearing down compose stack..."
  docker compose -p "${COMPOSE_PROJECT}" --profile full -f "${COMPOSE_FILE}" \
    down -v --remove-orphans 2>/dev/null || true
}
trap _teardown EXIT INT TERM

echo "==> e2e.sh: starting compose stack (project=${COMPOSE_PROJECT}, postgres=${POSTGRES_PORT}, api=${API_PORT})..."
docker compose -p "${COMPOSE_PROJECT}" --profile full -f "${COMPOSE_FILE}" \
  up -d --build --wait

echo "==> e2e.sh: building web app..."
pnpm --dir "${REPO_ROOT}/apps/web" build

echo "==> e2e.sh: installing Chromium..."
pnpm --dir "${REPO_ROOT}/apps/web" exec playwright install chromium

echo "==> e2e.sh: running Playwright (E2E_ARGS=${E2E_ARGS:-})..."
# Word-split E2E_ARGS intentionally: callers pass space-separated test-file
# paths or --grep filters (e.g. make e2e E2E_ARGS="e2e/smoke.spec.ts --grep foo").
# Quoting would treat the whole string as a single argument.
# shellcheck disable=SC2086
pnpm --dir "${REPO_ROOT}/apps/web" exec playwright test ${E2E_ARGS:-}
