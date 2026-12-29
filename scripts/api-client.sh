#!/usr/bin/env bash
# Generate the OpenAPI spec and the TypeScript client from it.
#
# Steps:
#   1. Export apps/api/openapi.json via scripts/export_openapi.py (no live DB needed).
#   2. Run @hey-api/openapi-ts to regenerate apps/web/src/lib/api-client/.
#
# Usage: scripts/api-client.sh   (from any working directory)

set -euo pipefail

# Resolve the repo root regardless of cwd.
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"

API_DIR="$REPO_ROOT/apps/api"
WEB_DIR="$REPO_ROOT/apps/web"

# The export imports the app, and with it boto3.
. "$SCRIPT_DIR/aws-local-env.sh"

echo "==> Exporting OpenAPI spec..."
cd "$API_DIR"
uv run python -m scripts.export_openapi

echo "==> Generating TypeScript client..."
cd "$WEB_DIR"
pnpm exec openapi-ts --file openapi-ts.config.ts

echo "==> Done."
