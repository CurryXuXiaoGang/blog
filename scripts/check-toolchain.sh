#!/usr/bin/env bash
# Fail fast when the Node / pnpm on PATH do not match what the repo pins.
#
# Why: with a wrong toolchain the first visible failure used to be deep inside
# `next build` (an opaque ELIFECYCLE), which hides the real cause. The requirements
# are read from the files that already pin them, so there is no second copy to keep in sync:
#   Node  .node-version          required major; a newer major is fine (engines is ">=")
#   pnpm  apps/web/package.json  "packageManager": "pnpm@<major>.x.y"; the major must match
# They are parsed with sed/tr rather than node, because node may be what is missing or too old.
#
# Silent on success. On a mismatch it prints every problem to stderr and exits 1.
#
# Usage: scripts/check-toolchain.sh   (from any working directory; the Makefile runs it first)

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
NODE_VERSION_FILE=".node-version"
PACKAGE_JSON="apps/web/package.json"

is_number() {
  case "$1" in
    '' | *[!0-9]*) return 1 ;;
    *) return 0 ;;
  esac
}

die_config() {
  printf '错误：无法从 %s 读出要求的 %s 主版本，没法检查工具链。\n' "$1" "$2" >&2
  exit 1
}

required_node_major="$(tr -d '[:space:]v' <"$REPO_ROOT/$NODE_VERSION_FILE" 2>/dev/null | cut -d. -f1 || true)"
required_pnpm_major="$(sed -n 's/.*"packageManager"[[:space:]]*:[[:space:]]*"pnpm@\([0-9][0-9]*\)\..*/\1/p' \
  "$REPO_ROOT/$PACKAGE_JSON" 2>/dev/null | head -1 || true)"

is_number "$required_node_major" || die_config "$NODE_VERSION_FILE" Node
is_number "$required_pnpm_major" || die_config "$PACKAGE_JSON 的 packageManager 字段" pnpm

problems=""
add_problem() {
  problems="${problems}  - $1"$'\n'
}

if ! command -v node >/dev/null 2>&1; then
  add_problem "未找到 node 命令。需要 Node >= ${required_node_major}（见 ${NODE_VERSION_FILE}）；可用 \`nvm use ${required_node_major}\` 切换（fnm、volta 同理）。"
else
  node_version="$(node -v 2>/dev/null || true)"
  node_major="${node_version#v}"
  node_major="${node_major%%.*}"
  if ! is_number "$node_major"; then
    add_problem "无法识别 \`node -v\` 的输出（${node_version:-空}）；需要 Node >= ${required_node_major}（见 ${NODE_VERSION_FILE}）。"
  elif [ "$node_major" -lt "$required_node_major" ]; then
    add_problem "Node 版本过低：当前 ${node_version}，需要 >= ${required_node_major}（见 ${NODE_VERSION_FILE}）；可用 \`nvm use ${required_node_major}\` 切换（fnm、volta 同理）。"
  fi
fi

if ! command -v pnpm >/dev/null 2>&1; then
  add_problem "未找到 pnpm 命令。需要 pnpm ${required_pnpm_major}.x（见 ${PACKAGE_JSON} 的 packageManager）；可用 \`npm install -g pnpm@${required_pnpm_major}\` 安装。"
else
  # Run from the repo root: there is no package.json there, so pnpm reports its own version.
  pnpm_version="$(cd "$REPO_ROOT" && pnpm --version 2>/dev/null || true)"
  pnpm_major="${pnpm_version%%.*}"
  if ! is_number "$pnpm_major"; then
    add_problem "无法识别 \`pnpm --version\` 的输出（${pnpm_version:-空}）；需要 pnpm ${required_pnpm_major}.x（见 ${PACKAGE_JSON} 的 packageManager）。"
  elif [ "$pnpm_major" -ne "$required_pnpm_major" ]; then
    add_problem "pnpm 主版本不符：当前 ${pnpm_version}，需要 ${required_pnpm_major}.x（见 ${PACKAGE_JSON} 的 packageManager）；可用 \`npm install -g pnpm@${required_pnpm_major}\` 安装。"
  fi
fi

if [ -n "$problems" ]; then
  {
    printf '错误：本机工具链与仓库要求不符，已在运行任何步骤之前停止（否则要等到 next build 之类的步骤才以难懂的方式失败）：\n'
    printf '%s' "$problems"
  } >&2
  exit 1
fi
