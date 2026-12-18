# Why: bare 'make' runs the green light; consistent with arch.md §2 "绿灯 = make check".
.DEFAULT_GOAL := check

# GNU Make 3.81 compatibility: no .ONESHELL, no $(file ...), no grouped targets.
.NOTPARALLEL:

.PHONY: _toolchain check test typecheck lint build dev migrate api-client api-contract e2e

# ---------------------------------------------------------------------------
# Variables — override via environment; each is exported so recipes and
# scripts/dev.sh see them without re-assignment.
# ---------------------------------------------------------------------------
APP_ENV      ?= local
POSTGRES_PORT ?= 5432
API_PORT     ?= 8000
WEB_PORT     ?= 3000

# DATABASE_URL is derived from POSTGRES_PORT so POSTGRES_PORT=5433 overrides work end-to-end.
DATABASE_URL ?= postgresql+psycopg://curryxu:curryxu@localhost:$(POSTGRES_PORT)/curryxu

export APP_ENV
export POSTGRES_PORT
export API_PORT
export WEB_PORT
export DATABASE_URL
# Why: Next.js telemetry is noisy in CI and local runs; disable it unconditionally.
export NEXT_TELEMETRY_DISABLED = 1
# Why: Colima virtiofs does not support bind-mounting socket files, which Ryuk
# (testcontainers reaper) requires.  Disabling Ryuk is safe: containers are still
# cleaned up at session end by the Docker garbage collector and the host OS.
export TESTCONTAINERS_RYUK_DISABLED = true

# ---------------------------------------------------------------------------
# Toolchain gate: internal, not a user command. A wrong Node/pnpm used to surface
# only deep inside `next build` as an opaque ELIFECYCLE, so every target that runs
# Node or pnpm depends on this and fails first with a clear message. make runs a
# prerequisite once per invocation, so `make check` checks once. `migrate` only
# uses uv and is deliberately not gated.
# ---------------------------------------------------------------------------
_toolchain:
	scripts/check-toolchain.sh

# ---------------------------------------------------------------------------
# Green light: run all checks in order, sequentially (契约一致性检查在前).
# ---------------------------------------------------------------------------
check: _toolchain api-contract lint typecheck test build

# ---------------------------------------------------------------------------
# Targets
# ---------------------------------------------------------------------------
test: _toolchain
	cd apps/api && uv run pytest
	pnpm --dir apps/web exec vitest run

typecheck: _toolchain
	cd apps/api && uv run mypy .
	pnpm --dir apps/web exec tsc --noEmit

lint: _toolchain
	cd apps/api && uv run ruff check .
	cd apps/api && uv run ruff format --check .
	pnpm --dir apps/web exec eslint .
	pnpm --dir apps/web exec prettier --check .

build: _toolchain
	pnpm --dir apps/web build
	docker build -t curryxu-api:local apps/api

dev: _toolchain
	scripts/dev.sh

migrate:
	cd apps/api && uv run alembic upgrade head

api-client: _toolchain
	scripts/api-client.sh

api-contract: _toolchain
	scripts/check-api-contract.sh

# Why: e2e is kept separate from check (D5): it needs a running compose stack
# and is expensive; CI runs it in a dedicated job. E2E_ARGS is passed through
# word-split intentionally so callers can supply paths, --grep, etc.
e2e: _toolchain
	E2E_ARGS="$(E2E_ARGS)" scripts/e2e.sh
