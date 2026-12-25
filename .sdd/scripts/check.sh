#!/usr/bin/env bash
# 规格校验：本地与 CI 共用。通过内置包装器依次运行 schema 校验、全量严格校验和已归档 change 校验。
# 任何一项失败都会继续跑完其余项，最后以非 0 退出。
set -u
root=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)
cd "$root" || exit 1
openspec=".sdd/bin/openspec"

schema=$(sed -n 's/^schema:[[:space:]]*//p' openspec/config.yaml 2>/dev/null | head -1 | tr -d '\r"'"'"' ')
[ -n "$schema" ] || schema="team-sdd"

failed=0
run() {
  printf '\n$ openspec %s\n' "$*"
  if "$openspec" "$@"; then :; else failed=$((failed + 1)); fi
}

run schema validate "$schema"
run validate --all --strict
run validate --archived

echo
if [ "$failed" -eq 0 ]; then
  echo "✓ 规格校验全部通过"
else
  echo "✗ 有 $failed 项校验失败，见上方输出"
fi
[ "$failed" -eq 0 ]
