#!/usr/bin/env bash
# 兜底启动器：用 --plugin-dir 强制加载内置的 Superpowers。
# 用途：成员在用户级装过同名的市场版 Superpowers 时，它会占着 "superpowers" 这个名字，
# 内置副本显示 Not loaded（项目里把市场版设为 false 也没用）。--plugin-dir 的优先级更高，可以绕过。
# 用法：.sdd/scripts/claude.sh [claude 的其他参数]，例如 .sdd/scripts/claude.sh --continue
root=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)
cd "$root" || exit 1
# 顺手把 .sdd/bin 放进 PATH：用 --continue / --resume 恢复的会话拿不到 SessionStart 钩子注入的 PATH（Claude Code 2.1.212 实测），
# 从这里启动则由进程环境直接继承，新会话和恢复的会话都一样。
case ":$PATH:" in *":$root/.sdd/bin:"*) ;; *) export PATH="$root/.sdd/bin:$PATH" ;; esac
export OPENSPEC_TELEMETRY=0
export OPENSPEC_NO_UPDATE_CHECK=1
exec claude --plugin-dir "$root/.claude/skills/superpowers" "$@"
