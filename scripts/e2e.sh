#!/usr/bin/env bash
# Why: single entry-point for the full e2e suite so make e2e is deterministic
# and the compose stack is always cleaned up regardless of how the script exits.
set -euo pipefail
# Why: job control creates a new process group for each background job, so the
# INT/TERM traps fire immediately when 'wait' is interrupted (bash defers traps
# only while running foreground commands, not while blocked in wait(1)).
set -m

# Resolve repo root from the script's own location; works in bash 3.2.
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"

COMPOSE_FILE="${REPO_ROOT}/docker-compose.yml"
COMPOSE_PROJECT="curryxu-e2e"

export POSTGRES_PORT=5532
export API_PORT=8100
export WEB_PORT=3100
export S3_PORT=9200
. "${SCRIPT_DIR}/aws-local-env.sh"
# Why: the suite never calls the real login service. Playwright starts a stand-in on this port
# (apps/web/e2e/fake-auth/server.mjs), which the api container reaches on the host.
export AUTH_SERVICE_URL=http://host.docker.internal:5175
export AUTHOR_ACCOUNT_ID=e2e-author
export AUTHOR_PROFILES_ENABLED=true
# The api accepts writes only with this Origin.
export PUBLIC_SITE_URL="http://localhost:${WEB_PORT}"
# Off by default; the suite reads and counts views.
export VIEW_COUNT_ENABLED=true
# Off by default too; the suite likes posts and keeps favorites.
export REACTIONS_ENABLED=true
# Off by default too; the suite follows authors.
export AUTHOR_FOLLOWS_ENABLED=true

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

# _kill_step: send SIGINT to the current step's process group, wait up to 30 s,
# then SIGKILL if still alive.
# Why SIGINT (not SIGTERM): FixedNodeSIGINTHandler (runner/index.js) is
# Playwright's only graceful web-server teardown path; launchProcess (coreBundle.js)
# spawns the server detached and registers no SIGTERM handler — Playwright 1.66.0.
# SIGTERM kills Playwright without calling teardown, leaving the server alive.
_kill_step() {
  [ "${_step_pid}" -eq 0 ] && return
  local pid="${_step_pid}"
  _step_pid=0
  kill -INT "-${pid}" 2>/dev/null || true
  local n=0
  while [ "${n}" -lt 30 ] && kill -0 "-${pid}" 2>/dev/null; do
    sleep 1
    n=$((n + 1))
  done
  kill -KILL "-${pid}" 2>/dev/null || true
}

# _step_pid tracks the PID of the currently running background job so the
# INT/TERM handler can find and kill its process group.
_step_pid=0

# EXIT trap covers all exit paths. INT/TERM set a specific exit code and call
# exit so the EXIT handler always runs teardown in exactly one place.
trap '_teardown' EXIT
trap '_kill_step; exit 130' INT
trap '_kill_step; exit 143' TERM

# _run: run a command as a background job in its own process group (set -m),
# redirecting stdin from /dev/null so background jobs cannot be stopped by
# SIGTTIN. Wait for the job; bash runs trap handlers as soon as wait(1) is
# interrupted by INT/TERM.
# bash 3.2 + set -e: 'wait ... && rc=0 || rc=$?' is the safe idiom (bare
# 'wait; rc=$?' would cause set -e to exit on the wait before rc=$? executes).
_run() {
  _step_pid=0
  "$@" </dev/null &
  _step_pid=$!
  local rc=0
  wait "${_step_pid}" && rc=0 || rc=$?
  _step_pid=0
  return "${rc}"
}

echo "==> e2e.sh: starting compose stack (project=${COMPOSE_PROJECT}, postgres=${POSTGRES_PORT}, api=${API_PORT})..."
_run docker compose -p "${COMPOSE_PROJECT}" --profile full -f "${COMPOSE_FILE}" \
  up -d --build --wait

echo "==> e2e.sh: building web app..."
# next build reads this for the /api rewrites (next.config.ts).
export API_INTERNAL_URL="http://127.0.0.1:${API_PORT}"
_run pnpm --dir "${REPO_ROOT}/apps/web" build

echo "==> e2e.sh: installing Chromium..."
_run pnpm --dir "${REPO_ROOT}/apps/web" exec playwright install chromium

echo "==> e2e.sh: running Playwright (E2E_ARGS=${E2E_ARGS:-})..."
# Word-split E2E_ARGS intentionally: callers pass space-separated test-file
# paths or --grep filters (e.g. make e2e E2E_ARGS="e2e/smoke.spec.ts --grep foo").
# Quoting would treat the whole string as a single argument.
# shellcheck disable=SC2086
_run pnpm --dir "${REPO_ROOT}/apps/web" exec playwright test ${E2E_ARGS:-}
