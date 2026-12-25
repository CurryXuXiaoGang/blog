#!/usr/bin/env bash
# SessionStart 钩子：把内置的 .sdd/bin 放进会话的 PATH，并关闭 OpenSpec 遥测与更新检查。
# 任何情况下都静默并以 0 退出，不能让会话启动失败。
{
  [ -n "${CLAUDE_ENV_FILE:-}" ] || exit 0
  root="${CLAUDE_PROJECT_DIR:-}"
  [ -n "$root" ] || root=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)
  bin="$root/.sdd/bin"
  {
    # PATH 前置（而不是追加），这样即使本机另有全局 openspec，也优先用内置版；已在 PATH 中时不重复添加
    # 单引号是有意的：$PATH 要原样写进环境文件，由会话的 shell 再展开
    # shellcheck disable=SC2016
    printf 'case ":$PATH:" in *":%s:"*) ;; *) export PATH="%s:$PATH" ;; esac\n' "$bin" "$bin"
    printf 'export OPENSPEC_TELEMETRY=0\n'
    printf 'export OPENSPEC_NO_UPDATE_CHECK=1\n'
  } >> "$CLAUDE_ENV_FILE"
} >/dev/null 2>&1
exit 0
