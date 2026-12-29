#!/usr/bin/env bash
# Why: starts the full local dev stack – postgres and s3 (compose), then api (uvicorn
# hot-reload) and web (next dev) in separate process groups – and cleans them
# up on INT/TERM/EXIT, leaving postgres and s3 running for the next dev session.
#
# bash 3.2 compatible (macOS system bash); no associative arrays, no wait -n,
# no ${var,,}, no mapfile.
set -euo pipefail

# Resolve the repo root regardless of where this script is called from.
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"

# Honour overrides from the environment (Makefile exports these before calling).
: "${APP_ENV:=local}"
: "${POSTGRES_PORT:=5432}"
: "${API_PORT:=8000}"
: "${WEB_PORT:=3000}"
: "${S3_PORT:=9100}"
: "${DATABASE_URL:=postgresql+psycopg://curryxu:curryxu@localhost:${POSTGRES_PORT}/curryxu}"

# next dev forwards /api requests here (next.config.ts).
: "${API_INTERNAL_URL:=http://127.0.0.1:${API_PORT}}"

export APP_ENV POSTGRES_PORT API_PORT WEB_PORT DATABASE_URL API_INTERNAL_URL

# Images go to the local S3 stand-in, never to AWS. The endpoint is not inherited from the shell.
. "$SCRIPT_DIR/aws-local-env.sh"
: "${MEDIA_BUCKET:=curryxu-media-local}"
S3_ENDPOINT_URL="http://127.0.0.1:${S3_PORT}"
export S3_PORT MEDIA_BUCKET S3_ENDPOINT_URL

# ---------------------------------------------------------------------------
# 1. Start postgres and s3 via docker compose (honours $POSTGRES_PORT, $S3_PORT).
# ---------------------------------------------------------------------------
cd "$REPO_ROOT"
docker compose up -d --wait postgres s3

# ---------------------------------------------------------------------------
# 2. Run database migrations.
# ---------------------------------------------------------------------------
make -C "$REPO_ROOT" migrate

# ---------------------------------------------------------------------------
# 3. Start api and web in separate process groups so we can kill the whole
#    tree (uvicorn reloader + worker, next dev + its node children) with a
#    single kill -TERM -<pgid>.  set -m creates a new process group for each
#    '&' background job (bash 3.2 supports set -m in scripts).
# ---------------------------------------------------------------------------
set -m

cd "$REPO_ROOT/apps/api"
uv run uvicorn app.main:create_app --factory --reload \
    --host 127.0.0.1 --port "$API_PORT" &
API_PID=$!

cd "$REPO_ROOT"
pnpm --dir apps/web exec next dev --port "$WEB_PORT" &
WEB_PID=$!

# ---------------------------------------------------------------------------
# 4. Cleanup: kill both process groups, leave postgres and s3 running.
# ---------------------------------------------------------------------------
_cleaned=false

_cleanup() {
    $_cleaned && return
    _cleaned=true
    echo "" >&2
    echo "==> dev.sh: stopping API (pgid ${API_PID}) and web (pgid ${WEB_PID})..." >&2
    kill -TERM -"${API_PID}" 2>/dev/null || true
    kill -TERM -"${WEB_PID}" 2>/dev/null || true
    wait "${API_PID}" 2>/dev/null || true
    wait "${WEB_PID}" 2>/dev/null || true
    echo "==> dev.sh: postgres and s3 are still running (docker compose down to stop it)." >&2
}

# EXIT trap covers all exit paths.  INT/TERM set the exit code and call exit
# so the EXIT trap handles cleanup in one place.
trap '_cleanup' EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

# ---------------------------------------------------------------------------
# 5. Poll until either process exits; exit non-zero if one dies early.
#    bash 3.2: no 'wait -n', so we poll with kill -0.
# ---------------------------------------------------------------------------
_exit=0
while true; do
    if ! kill -0 "$API_PID" 2>/dev/null; then
        # bash 3.2 + set -e: 'wait PID && code=0 || code=$?' is the safe idiom;
        # 'wait PID; code=$?' would cause set -e to exit before code=$? executes.
        wait "$API_PID" 2>/dev/null && _api_code=0 || _api_code=$?
        if kill -0 "$WEB_PID" 2>/dev/null; then
            # Web is still running – this was an unexpected API crash.
            echo "==> dev.sh: API process exited early (code ${_api_code})." >&2
            _exit=1
        fi
        break
    fi
    if ! kill -0 "$WEB_PID" 2>/dev/null; then
        wait "$WEB_PID" 2>/dev/null && _web_code=0 || _web_code=$?
        if kill -0 "$API_PID" 2>/dev/null; then
            # API is still running – this was an unexpected web crash.
            echo "==> dev.sh: web process exited early (code ${_web_code})." >&2
            _exit=1
        fi
        break
    fi
    sleep 1
done
exit "$_exit"
