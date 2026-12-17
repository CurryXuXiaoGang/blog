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

# Guard prevents double teardown: INT/TERM handlers call 'exit' with the
# canonical signal exit code, which triggers the EXIT handler; without the
# guard _teardown would run once from INT/TERM and again from EXIT.
_teardown_done=false

_teardown() {
  $_teardown_done && return
  _teardown_done=true
  echo "==> e2e.sh: tearing down compose stack..."
  # Run compose down without suppressing stderr so failures are visible.
  _down_rc=0
  docker compose -p "${COMPOSE_PROJECT}" --profile full -f "${COMPOSE_FILE}" \
    down -v --remove-orphans || _down_rc=$?
  if [ "${_down_rc}" -ne 0 ]; then
    echo "==> e2e.sh: WARNING: compose down failed (exit ${_down_rc}); stack may need manual cleanup." >&2
  fi
}

# EXIT trap covers all exit paths. INT/TERM set a specific exit code and call
# exit so the EXIT handler always runs teardown in exactly one place
# (same pattern as scripts/dev.sh).
trap '_teardown' EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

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
