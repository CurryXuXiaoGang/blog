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
# Why: fixed, with no override, so that every workspace on the machine meets on
# the same lock: they all share the project name above and the ports below.
LOCK_FILE="/tmp/curryxu-e2e.lock"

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
# Why: a run that never got as far as the stack must not remove it, because the
# containers then belong to someone else.
_stack_started=false

_teardown() {
  $_teardown_done && return
  _teardown_done=true
  $_stack_started || return 0
  echo "==> e2e.sh: tearing down compose stack..."
  # Run compose down without suppressing stderr so failures are visible.
  _down_rc=0
  docker compose -p "${COMPOSE_PROJECT}" --profile full -f "${COMPOSE_FILE}" \
    down -v --remove-orphans || _down_rc=$?
  if [ "${_down_rc}" -ne 0 ]; then
    echo "==> e2e.sh: WARNING: compose down failed (exit ${_down_rc}); stack may need manual cleanup." >&2
  else
    # Why: emptied only on success, so the next run can still claim what is left.
    : >"${LOCK_FILE}" || true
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

# _next_round <reason>: announce one more minute of waiting, or give up. Both
# kinds of waiting draw on the same hour.
_round=0
_next_round() {
  _round=$((_round + 1))
  if [ "${_round}" -gt 60 ]; then
    echo "==> e2e.sh: ERROR: gave up after waiting 60 minutes." >&2
    exit 1
  fi
  echo "==> e2e.sh: waiting (minute ${_round}/60): $1"
}

# Why before the lock: without docker the run cannot start, so it must not queue
# for an hour first. The backend tests run this script with a docker that fails.
docker ps >/dev/null || { echo "==> e2e.sh: ERROR: docker is not available." >&2; exit 1; }

# Why: the lock is on a descriptor of this script, not a wrapper process, so
# signals and exit codes stay as they are. Steps inherit it, so after a kill -9
# it is held until the orphaned step ends and stops using the containers.
exec 9>>"${LOCK_FILE}"
_lock_tool=""
if command -v lockf >/dev/null 2>&1; then
  _lock_tool="lockf -s -t"
  _busy_rc=75
elif command -v flock >/dev/null 2>&1; then
  _lock_tool="flock -w"
  _busy_rc=1
fi

# _previous: the workspace whose leftover containers this run may remove.
_previous=""
if [ -n "${_lock_tool}" ]; then
  _lock_wait=0
  while true; do
    _lock_rc=0
    # Why _run: a foreground wait would delay Ctrl-C until the round is over.
    # shellcheck disable=SC2086
    _run ${_lock_tool} "${_lock_wait}" 9 || _lock_rc=$?
    [ "${_lock_rc}" -eq 0 ] && break
    if [ "${_lock_rc}" -ne "${_busy_rc}" ]; then
      echo "==> e2e.sh: ERROR: cannot lock ${LOCK_FILE} (exit ${_lock_rc})." >&2
      exit 1
    fi
    _lock_wait=60
    _holder="$(cat "${LOCK_FILE}" 2>/dev/null)" || _holder=""
    _next_round "another run holds the lock${_holder:+ (containers of ${_holder})}."
  done
  IFS= read -r _previous <"${LOCK_FILE}" || true
else
  echo "==> e2e.sh: neither lockf nor flock found; running without a lock."
  # Why: without the lock the record may name a run that is still going.
  _previous="${REPO_ROOT}"
fi

# Why: a branch with the older script takes no lock, and 'up' would recreate and
# then remove its containers.
while true; do
  _owners="$(docker ps -a --filter "label=com.docker.compose.project=${COMPOSE_PROJECT}" \
    --format '{{.Label "com.docker.compose.project.working_dir"}}')" || {
    # Why stop: read as "no containers", a failed query would let up and down
    # remove someone else's.
    echo "==> e2e.sh: ERROR: docker ps failed, so cannot tell whose containers these are." >&2
    exit 1
  }
  _foreign=""
  while IFS= read -r _owner; do
    if [ -n "${_owner}" ] && [ "${_owner}" != "${_previous}" ]; then
      _foreign="${_owner}"
    fi
  done <<EOF
${_owners}
EOF
  [ -z "${_foreign}" ] && break
  _next_round "containers of ${_foreign} exist; if nobody is using them: docker compose -p ${COMPOSE_PROJECT} --profile full down -v --remove-orphans"
  _run sleep 60
done

_stack_started=true
# Why: left by a run that was killed; its data must not leak into this one.
if [ -n "${_owners}" ]; then
  echo "==> e2e.sh: removing the stack left by an interrupted run..."
  _run docker compose -p "${COMPOSE_PROJECT}" --profile full -f "${COMPOSE_FILE}" \
    down -v --remove-orphans || echo "==> e2e.sh: WARNING: compose down failed; continuing." >&2
fi
printf '%s\n' "${REPO_ROOT}" >"${LOCK_FILE}"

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
