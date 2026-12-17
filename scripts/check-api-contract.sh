#!/usr/bin/env bash
# Verify that the committed OpenAPI spec and generated client are up to date.
#
# Records content hashes of both artifacts before and after re-generating.
# Any difference means someone changed the backend routes without regenerating —
# fails with a list of changed/added/removed files and exits non-zero.
#
# Does NOT use git diff/status so uncommitted unrelated changes do not trigger
# false alarms.
#
# Usage: scripts/check-api-contract.sh   (from any working directory)

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"

OPENAPI_JSON="$REPO_ROOT/apps/api/openapi.json"
CLIENT_DIR="$REPO_ROOT/apps/web/src/lib/api-client"

# Temp directory is cleaned up on any exit.
TMPDIR_WORK="$(mktemp -d)"
trap 'rm -rf "$TMPDIR_WORK"' EXIT

HASH_BEFORE="$TMPDIR_WORK/before.txt"
HASH_AFTER="$TMPDIR_WORK/after.txt"

# ---------------------------------------------------------------------------
# Hash both artifacts into a file: one line per path, format "<hash>  <path>".
# Files are listed in sorted order so the digest is deterministic.
# ---------------------------------------------------------------------------
hash_artifacts() {
    local out="$1"
    # openapi.json
    if [ -f "$OPENAPI_JSON" ]; then
        shasum -a 256 "$OPENAPI_JSON" >> "$out"
    fi
    # Every file inside the client directory (sorted by path).
    if [ -d "$CLIENT_DIR" ]; then
        # Use find + sort for deterministic order on both macOS and Linux.
        find "$CLIENT_DIR" -type f | sort | while read -r f; do
            shasum -a 256 "$f" >> "$out"
        done
    fi
}

# ---------------------------------------------------------------------------
# Compute paths that differ between before and after.
# ---------------------------------------------------------------------------
diff_artifacts() {
    local before="$1"
    local after="$2"

    # Extract the file paths from each hash file.
    awk '{print $2}' "$before" | sort > "$TMPDIR_WORK/paths_before.txt"
    awk '{print $2}' "$after"  | sort > "$TMPDIR_WORK/paths_after.txt"

    # Files removed (in before but not after).
    comm -23 "$TMPDIR_WORK/paths_before.txt" "$TMPDIR_WORK/paths_after.txt" | while read -r p; do
        echo "  REMOVED: $p"
    done

    # Files added (in after but not before).
    comm -13 "$TMPDIR_WORK/paths_before.txt" "$TMPDIR_WORK/paths_after.txt" | while read -r p; do
        echo "  ADDED:   $p"
    done

    # Files that exist in both but whose hash changed.
    comm -12 "$TMPDIR_WORK/paths_before.txt" "$TMPDIR_WORK/paths_after.txt" | while read -r p; do
        h_before=$(grep -F -- "$p" "$before" | awk '{print $1}')
        h_after=$(grep -F  -- "$p" "$after"  | awk '{print $1}')
        if [ "$h_before" != "$h_after" ]; then
            echo "  CHANGED: $p"
        fi
    done
}

# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------
echo "==> Recording artifact hashes before regeneration..."
hash_artifacts "$HASH_BEFORE"

echo "==> Regenerating client via scripts/api-client.sh..."
"$SCRIPT_DIR/api-client.sh"

echo "==> Recording artifact hashes after regeneration..."
hash_artifacts "$HASH_AFTER"

if diff -q "$HASH_BEFORE" "$HASH_AFTER" > /dev/null 2>&1; then
    echo "==> Contract check PASSED: artifacts are up to date."
    exit 0
fi

echo ""
echo "==> Contract check FAILED: the following artifacts changed after regeneration:"
diff_artifacts "$HASH_BEFORE" "$HASH_AFTER"
echo ""
echo "Run 'scripts/api-client.sh' and commit the updated files."
exit 1
