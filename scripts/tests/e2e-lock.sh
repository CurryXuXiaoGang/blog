#!/usr/bin/env bash
# Why: proves that scripts/e2e.sh queues runs and leaves other workspaces'
# containers alone, with the real lock but fake docker and pnpm, so it is safe to
# run while other stacks are up.
# Usage: scripts/tests/e2e-lock.sh [path to e2e.sh]
set -uo pipefail
# Why: without job control a non-interactive shell starts background jobs with
# SIGINT ignored, and the script under test would never receive it.
set -m

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
TARGET="${1:-${HERE}/../e2e.sh}"
REAL_LOCK="/tmp/curryxu-e2e.lock"

T="$(mktemp -d "${TMPDIR:-/tmp}/e2e-lock.XXXXXX")" || exit 1
T="$(cd "${T}" && pwd)"
PIDS=""

cleanup() {
  for p in ${PIDS}; do
    kill -TERM "${p}" 2>/dev/null
  done
  wait 2>/dev/null
  rm -rf "${T}"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

# Why: the scripts under test get a PATH made only of these directories, so the
# real docker and pnpm cannot be reached in any case.
mkdir "${T}/fake" "${T}/sys" "${T}/lock-bin" "${T}/fast"
for c in bash cat dirname sleep; do
  ln -s "$(command -v "${c}")" "${T}/sys/${c}"
done
for c in lockf flock; do
  real="$(command -v "${c}")" && ln -s "${real}" "${T}/lock-bin/${c}"
done

# The state file holds the workspace that owns the project's containers.
cat >"${T}/fake/docker" <<FAKE
#!/bin/bash
T="${T}"
FAKE
cat >>"${T}/fake/docker" <<'FAKE'
if [ "$1" = ps ]; then
  if [ -f "$T/ps-fail" ]; then
    echo "fake docker: cannot connect to the daemon" >&2
    exit 1
  fi
  [ -f "$T/state" ] && echo "$(<"$T/state")"
  exit 0
fi
dir=""; action=""; prev=""
for a in "$@"; do
  [ "$prev" = -f ] && dir="${a%/*}"
  case "$a" in up | down) action="$a" ;; esac
  prev="$a"
done
owner=none
[ -f "$T/state" ] && owner="$(<"$T/state")"
echo "$action ${dir##*/} found=${owner##*/}" >>"$T/log"
if [ "$action" = up ]; then
  echo "$dir" >"$T/state"
  exit "${FAKE_UP_RC:-0}"
fi
[ "${FAKE_DOWN_RC:-0}" -ne 0 ] && exit "$FAKE_DOWN_RC"
# Why: a real down takes a while; a lock released too early must have time to show.
/bin/sleep 0.5
/bin/rm -f "$T/state"
FAKE
cat >"${T}/fake/pnpm" <<FAKE
#!/bin/bash
T="${T}"
FAKE
cat >>"${T}/fake/pnpm" <<'FAKE'
case " $* " in *" playwright test "*) ;; *) exit 0 ;; esac
root="${2%/apps/web}"
check() {
  [ -f "$T/state" ] && [ "$(<"$T/state")" = "$root" ] || echo "lost ${root##*/}" >>"$T/log"
}
echo "test-start ${root##*/}" >>"$T/log"
check
/bin/sleep "${FAKE_TEST_SECS:-0}"
check
echo "test-end ${root##*/}" >>"$T/log"
exit "${FAKE_TEST_RC:-0}"
FAKE

# Why: these shorten each one-minute round; the lock itself stays the real one.
cat >"${T}/fast/sleep" <<'FAKE'
#!/bin/bash
[ "$1" = 60 ] && exec /bin/sleep "${SLEEP_STEP:-0.05}"
exec /bin/sleep "$@"
FAKE
for c in lockf flock; do
  [ -e "${T}/lock-bin/${c}" ] || continue
  cat >"${T}/fast/${c}" <<FAKE
#!/bin/bash
args=(); prev=""
for a in "\$@"; do
  case "\$prev" in -t | -w) a=0 ;; esac
  args+=("\$a"); prev="\$a"
done
exec "${T}/lock-bin/${c}" "\${args[@]}"
FAKE
done
chmod +x "${T}"/fake/* "${T}"/fast/*

for w in a b; do
  mkdir -p "${T}/${w}/scripts"
  sed "s|${REAL_LOCK}|${T}/lock|g" "${TARGET}" >"${T}/${w}/scripts/e2e.sh" || exit 1
  cp "${HERE}/../aws-local-env.sh" "${T}/${w}/scripts/"
  # Why: a lock path spelled differently escapes the sed and would be the real one.
  if grep 'LOCK_FILE=' "${T}/${w}/scripts/e2e.sh" |
    grep -qvF -e "LOCK_FILE=\"${T}/" -e "LOCK_FILE=${T}/"; then
    echo "refusing to run: LOCK_FILE in ${TARGET} is not under the temporary directory" >&2
    exit 1
  fi
done

PATH_LOCK="${T}/fake:${T}/lock-bin:${T}/sys"
PATH_FAST="${T}/fake:${T}/fast:${T}/lock-bin:${T}/sys"
PATH_NOLOCK="${T}/fake:${T}/sys"
for p in "${PATH_LOCK}" "${PATH_FAST}" "${PATH_NOLOCK}"; do
  for c in docker pnpm; do
    found="$(env -i PATH="${p}" "${BASH}" -c "command -v ${c}")"
    if [ "${found}" != "${T}/fake/${c}" ]; then
      echo "refusing to run: ${c} resolves to '${found}', not the fake" >&2
      exit 1
    fi
  done
done

# start <workspace> <PATH> [VAR=value...]; sets PID, output goes to $T/<n>.out.
N=0
start() {
  local w="$1" p="$2"
  shift 2
  N=$((N + 1))
  OUT="${T}/${N}.out"
  env -i PATH="${p}" TMPDIR="${T}" "$@" bash "${T}/${w}/scripts/e2e.sh" >"${OUT}" 2>&1 &
  PID=$!
  PIDS="${PIDS} ${PID}"
}
# finish <pid> <seconds>; sets RC, 999 if it had to be killed.
finish() {
  local n=0
  while kill -0 "$1" 2>/dev/null; do
    if [ "${n}" -ge $(($2 * 10)) ]; then
      kill -KILL "$1" 2>/dev/null
      wait "$1" 2>/dev/null
      RC=999
      return
    fi
    sleep 0.1
    n=$((n + 1))
  done
  wait "$1" 2>/dev/null
  RC=$?
}
# await <pattern> <file>: up to 5 seconds.
await() {
  local n=0
  until grep -q -- "$1" "$2" 2>/dev/null; do
    [ "${n}" -ge 50 ] && return 1
    sleep 0.1
    n=$((n + 1))
  done
}
line() { grep -n -m1 -- "^$1" "${T}/log" | cut -d: -f1; }
count() { grep -c -- "$1" "$2" 2>/dev/null; }
before() {
  local x y
  x="$(line "$1")"
  y="$(line "$2")"
  [ -n "${x}" ] && [ -n "${y}" ] && [ "${x}" -lt "${y}" ]
}
check() {
  local what="$1"
  shift
  "$@" || {
    echo "    failed: ${what}"
    OK=false
  }
}
none() { ! grep -q -- "$1" "$2" 2>/dev/null; }
reset() {
  rm -f "${T}/log" "${T}/state" "${T}/lock" "${T}/ps-fail"
  : >"${T}/log"
  OK=true
}
FAILED=0
result() {
  if ${OK}; then
    echo "PASS $1"
  else
    echo "FAIL $1"
    FAILED=$((FAILED + 1))
  fi
}

reset
start a "${PATH_LOCK}" FAKE_TEST_SECS=2
A=${PID}
await "^test-start a" "${T}/log"
start b "${PATH_LOCK}"
B=${PID}
finish "${A}" 20
check "first run exits 0 (got ${RC})" [ "${RC}" -eq 0 ]
finish "${B}" 20
check "second run exits 0 (got ${RC})" [ "${RC}" -eq 0 ]
check "second up comes after first down" before "down a" "up b"
check "first down is over before the second up" grep -q "^up b found=none" "${T}/log"
check "nothing left for the second run to remove" none "^down b found=a" "${T}/log"
check "containers stay while a run uses them" none "^lost" "${T}/log"
check "the record is cleared after down" [ ! -s "${T}/lock" ]
result "1 two runs queue"

reset
start a "${PATH_LOCK}" FAKE_TEST_SECS=3
A=${PID}
await "^test-start a" "${T}/log"
kill -KILL "${A}"
finish "${A}" 5
start b "${PATH_LOCK}"
finish "${PID}" 20
check "next run exits 0 (got ${RC})" [ "${RC}" -eq 0 ]
check "it waits for the orphaned step" before "test-end a" "down b"
check "it removes the leftover before up" before "down b found=a" "up b"
result "2 after kill -9"

reset
echo "${T}/foreign" >"${T}/state"
start a "${PATH_FAST}" SLEEP_STEP=0.2
sleep 1
check "no compose call while foreign containers exist" none "^[ud]" "${T}/log"
echo "foreign-gone" >>"${T}/log"
rm -f "${T}/state"
finish "${PID}" 20
check "runs once they are gone (got ${RC})" [ "${RC}" -eq 0 ]
check "up only after they are gone" before "foreign-gone" "up a"
: >"${T}/log"
echo "${T}/foreign" >"${T}/state"
start a "${PATH_FAST}"
finish "${PID}" 150
check "gives up with 1 (got ${RC})" [ "${RC}" -eq 1 ]
check "no compose call" none "^[ud]" "${T}/log"
check "one line per round" [ "$(count 'minute [0-9]*/60' "${OUT}")" -eq 60 ]
check "foreign containers untouched" grep -q "/foreign$" "${T}/state"
start a "${PATH_FAST}" SLEEP_STEP=30
await "minute 1/60" "${OUT}"
kill -TERM "${PID}"
finish "${PID}" 5
check "TERM while waiting exits 143 (got ${RC})" [ "${RC}" -eq 143 ]
check "no compose call after TERM" none "^[ud]" "${T}/log"
# A docker ps that fails says nothing about whose containers are there.
start a "${PATH_FAST}" SLEEP_STEP=0.2
await "minute 1/60" "${OUT}"
: >"${T}/ps-fail"
finish "${PID}" 20
check "ps failing while waiting exits 1 (got ${RC})" [ "${RC}" -eq 1 ]
check "shows docker's error" grep -q "^fake docker: cannot connect" "${OUT}"
check "says it cannot tell" grep -q "cannot tell whose containers" "${OUT}"
check "no compose call after ps failed while waiting" none "^[ud]" "${T}/log"
check "foreign containers still there" grep -q "/foreign$" "${T}/state"
start a "${PATH_FAST}"
finish "${PID}" 20
check "ps failing at the start exits 1 (got ${RC})" [ "${RC}" -eq 1 ]
check "shows docker's error at the start" grep -q "^fake docker: cannot connect" "${OUT}"
check "says docker is not available at the start" grep -q "docker is not available" "${OUT}"
check "no compose call after ps failed at the start" none "^[ud]" "${T}/log"
check "foreign containers still there at the start" grep -q "/foreign$" "${T}/state"
result "3 foreign containers"

reset
start a "${PATH_LOCK}" FAKE_UP_RC=7
finish "${PID}" 10
check "exit code is up's (got ${RC})" [ "${RC}" -eq 7 ]
check "removes what it started" grep -q "^down a found=a" "${T}/log"
start b "${PATH_LOCK}"
finish "${PID}" 10
check "lock is free afterwards (got ${RC})" [ "${RC}" -eq 0 ]
check "no queueing" none "waiting" "${OUT}"
result "4 up fails"

reset
start a "${PATH_LOCK}" FAKE_TEST_SECS=6
A=${PID}
await "^test-start a" "${T}/log"
for pair in INT:130 TERM:143; do
  start b "${PATH_LOCK}"
  check "queues before ${pair%:*}" await "waiting" "${OUT}"
  kill "-${pair%:*}" "${PID}" 2>/dev/null
  finish "${PID}" 5
  check "${pair%:*} exits ${pair#*:} (got ${RC})" [ "${RC}" -eq "${pair#*:}" ]
done
check "no compose call from the waiting run" none "^[a-z]* b " "${T}/log"
finish "${A}" 20
check "first run unaffected (got ${RC})" [ "${RC}" -eq 0 ]
check "its containers stayed" none "^lost a" "${T}/log"
result "5 signals while queued"

reset
start a "${PATH_LOCK}" FAKE_TEST_SECS=180
A=${PID}
await "^test-start a" "${T}/log"
start b "${PATH_FAST}"
finish "${PID}" 150
check "gives up with 1 (got ${RC})" [ "${RC}" -eq 1 ]
check "no compose call" none "^[a-z]* b " "${T}/log"
check "one line per round" [ "$(count 'minute [0-9]*/60' "${OUT}")" -eq 60 ]
kill -TERM "${A}" 2>/dev/null
finish "${A}" 10
result "6 queue timeout"

reset
for pair in INT:130 TERM:143; do
  : >"${T}/log"
  start a "${PATH_LOCK}" FAKE_TEST_SECS=10
  await "^test-start a" "${T}/log"
  kill "-${pair%:*}" "${PID}"
  finish "${PID}" 8
  check "${pair%:*} exits ${pair#*:} (got ${RC})" [ "${RC}" -eq "${pair#*:}" ]
  check "one down after ${pair%:*}" [ "$(count '^down' "${T}/log")" -eq 1 ]
done
for spec in 5:0:5 0:3:0 5:3:5; do
  IFS=: read -r test_rc down_rc want <<<"${spec}"
  rm -f "${T}/state" "${T}/lock"
  : >"${T}/log"
  start a "${PATH_LOCK}" FAKE_TEST_RC="${test_rc}" FAKE_DOWN_RC="${down_rc}"
  finish "${PID}" 10
  check "test=${test_rc} down=${down_rc} exits ${want} (got ${RC})" [ "${RC}" -eq "${want}" ]
  check "one down" [ "$(count '^down' "${T}/log")" -eq 1 ]
  [ "${down_rc}" -ne 0 ] && check "warns" grep -q "WARNING: compose down failed" "${OUT}"
done
result "7 signals and exit codes"

reset
start a "${PATH_NOLOCK}"
finish "${PID}" 10
check "runs without a lock tool (got ${RC})" [ "${RC}" -eq 0 ]
check "up and down" before "up a" "down a"
result "8 no lockf or flock"

reset
start a "${PATH_LOCK}" FAKE_TEST_SECS=6
A=${PID}
await "^test-start a" "${T}/log"
: >"${T}/ps-fail"
start b "${PATH_LOCK}"
finish "${PID}" 3
check "exits 1 at once (got ${RC})" [ "${RC}" -eq 1 ]
check "says docker is not available" grep -q "docker is not available" "${OUT}"
check "does not queue" none "waiting" "${OUT}"
check "no compose call" none "^[a-z]* b " "${T}/log"
finish "${A}" 20
check "first run unaffected (got ${RC})" [ "${RC}" -eq 0 ]
check "its containers stayed" none "^lost a" "${T}/log"
result "9 lock held and docker not available"

echo "${FAILED} case(s) failed"
[ "${FAILED}" -eq 0 ]
