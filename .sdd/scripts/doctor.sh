#!/usr/bin/env bash
# 环境自检：逐项输出 ✓ / ✗ / !。
#   ✓ 通过    ✗ 必需项失败（附修复命令，退出码非 0）    ! 警告（多半重启会话或换启动方式后才会变绿，不影响退出码）
set -u
root=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)
cd "$root" || exit 1
# shellcheck source=/dev/null
. "$root/.sdd/versions.env"

pass=0
fail=0
warn=0
ok() { printf '✓ %s\n' "$1"; pass=$((pass + 1)); }
bad() {
  printf '✗ %s\n' "$1"
  [ -z "${2:-}" ] || printf '    修复：%s\n' "$2"
  fail=$((fail + 1))
}
note() {
  printf '! %s\n' "$1"
  [ -z "${2:-}" ] || printf '    建议：%s\n' "$2"
  warn=$((warn + 1))
}

openspec=".sdd/bin/openspec"

# 1. git
if ! command -v git >/dev/null 2>&1; then
  bad "未找到 git" "安装 git 后重试"
elif git rev-parse --verify -q HEAD >/dev/null 2>&1; then
  ok "git 可用，仓库至少有一个提交"
else
  bad "仓库还没有任何提交（worktree 与 Superpowers 辅助脚本都需要）" "git commit --allow-empty -m 'chore: init'"
fi

# 2. OpenSpec 包装器（同时覆盖 Node >= NODE_MIN_VERSION 的查找）
out=$("$openspec" --version 2>&1)
if [ "$out" = "$OPENSPEC_VERSION" ]; then
  ok "OpenSpec 包装器可运行，版本 $out 与 versions.env 一致（已找到 Node >= ${NODE_MIN_VERSION}）"
else
  bad "OpenSpec 包装器不可用，或版本不符（期望 ${OPENSPEC_VERSION}，得到：${out}）" \
    "安装 Node >= ${NODE_MIN_VERSION}（例如 nvm install 24），或设置 OPENSPEC_NODE=/path/to/node；版本不符时运行 .sdd/scripts/vendor.sh 重新内置"
fi

# 3. 仓库级配置
cfg=$("$openspec" config path 2>/dev/null)
case "$cfg" in
  "$root"/.sdd/config/*) ok "OpenSpec 配置指向仓库内：$cfg" ;;
  *) bad "OpenSpec 配置没有指向仓库内（得到：${cfg:-空}）" "不要绕过 .sdd/bin/openspec；检查包装器是否导出了 XDG_CONFIG_HOME" ;;
esac
if grep -q '"verify"' .sdd/config/openspec/config.json 2>/dev/null; then
  ok "仓库级 profile 的 workflows 包含 verify"
else
  bad "仓库级 profile 的 workflows 不含 verify" ".sdd/bin/openspec config set workflows '[\"propose\",\"explore\",\"apply\",\"update\",\"sync\",\"archive\",\"verify\"]' && .sdd/bin/openspec update"
fi

# 4. OpenSpec 技能（8 个）
missing=""
for n in openspec openspec-explore openspec-propose openspec-apply-change openspec-update-change openspec-sync-specs openspec-archive-change openspec-verify-change; do
  [ -r ".agents/skills/$n/SKILL.md" ] && [ -r ".claude/skills/$n/SKILL.md" ] || missing="$missing $n"
done
if [ -z "$missing" ]; then
  ok "8 个 OpenSpec 技能齐全，.claude/skills 下的链接有效"
else
  bad "OpenSpec 技能缺失或链接失效：$missing" ".sdd/bin/openspec update；Windows 需先开启 git 的 core.symlinks 并重新 checkout"
fi

# 5. 内置 Superpowers
pj=".claude/skills/superpowers/.claude-plugin/plugin.json"
if [ -r "$pj" ] && grep -Eq '"version"[[:space:]]*:[[:space:]]*"'"$SUPERPOWERS_VERSION"'"' "$pj"; then
  ok "内置 Superpowers $SUPERPOWERS_VERSION 就位（${pj}）"
else
  bad "内置 Superpowers 缺失或版本与 versions.env（${SUPERPOWERS_VERSION}）不符" ".sdd/scripts/vendor.sh superpowers v$SUPERPOWERS_VERSION"
fi

# 6. .claude/settings.json
if grep -Eq '"superpowers@skills-dir"[[:space:]]*:[[:space:]]*true' .claude/settings.json 2>/dev/null &&
  grep -q 'session-env.sh' .claude/settings.json 2>/dev/null; then
  ok ".claude/settings.json 启用了内置 Superpowers，并配置了 SessionStart 钩子"
else
  bad ".claude/settings.json 缺少 superpowers@skills-dir 的启用项或 SessionStart 钩子" "对照 docs/sdd/sdd-standard.md 与 .sdd/VENDORED.md 补全该文件"
fi

# 7. .gitignore
if grep -Fxq '.worktrees/' .gitignore 2>/dev/null; then
  ok ".gitignore 已忽略 .worktrees/"
else
  bad ".gitignore 没有忽略 .worktrees/" "在 .gitignore 的 SDD 区块里加入 .worktrees/"
fi
if git check-ignore -q -- .sdd/vendor/openspec/node_modules/@fission-ai/openspec/package.json 2>/dev/null; then
  bad "内置 OpenSpec 的 node_modules 被 .gitignore 忽略了，clone 后会缺失" "把 .gitignore 里的 !/.sdd/vendor/openspec/node_modules/ 放到所有 node_modules 忽略规则之后"
else
  ok "内置 OpenSpec 的依赖没有被忽略规则排除"
fi

# 8. schema 与规格校验
schema=$(sed -n 's/^schema:[[:space:]]*//p' openspec/config.yaml 2>/dev/null | head -1 | tr -d '\r"'"'"' ')
if "$openspec" schema validate "${schema:-team-sdd}" >/dev/null 2>&1; then
  ok "schema ${schema:-team-sdd} 校验通过"
else
  bad "schema ${schema:-team-sdd} 校验失败" ".sdd/bin/openspec schema validate ${schema:-team-sdd} 查看详情"
fi
if "$openspec" validate --all --strict >/dev/null 2>&1; then
  ok "validate --all --strict 通过（含 lifecycle 配置）"
else
  bad "validate --all --strict 失败" ".sdd/scripts/check.sh 查看详情"
fi

# 9. 以下两项依赖会话与启动方式，失败只给警告
resolved=$(command -v openspec 2>/dev/null || true)
if [ "$resolved" = "$root/.sdd/bin/openspec" ]; then
  ok "当前环境里 openspec 指向内置包装器"
else
  note "当前环境里 openspec 没有指向内置包装器（得到：${resolved:-未找到}）" \
    "Claude 会话里由 SessionStart 钩子设置，重启会话后生效；普通终端里用 direnv allow，或直接运行 .sdd/bin/openspec"
fi

if command -v claude >/dev/null 2>&1; then
  plist=$(claude plugin list 2>&1 || true)
  if printf '%s' "$plist" | grep -q 'superpowers@skills-dir: ✘ Not loaded'; then
    note "内置 Superpowers 被同名插件遮蔽（Not loaded），会话里没有 superpowers:* 技能" \
      "用 .sdd/scripts/claude.sh 启动 claude（等价于 claude --plugin-dir .claude/skills/superpowers）；或卸载用户级的同名市场版。如果当前会话本来就是用 claude.sh 启动的，本条可以忽略（这里是独立的 claude 进程，看不到启动参数）"
  elif printf '%s' "$plist" | grep -q 'superpowers@skills-dir'; then
    ok "内置 Superpowers 已作为 skills-dir 插件加载"
  else
    note "没有在 claude plugin list 中看到 superpowers@skills-dir" \
      "确认已信任本目录、在仓库根目录运行；托管设置可能禁止了 skills-directory 插件（会话里运行 /status 查看）"
  fi
else
  note "未找到 claude 命令，跳过 Superpowers 加载状态检查" ""
fi

printf '\n通过 %d 项，警告 %d 项，失败 %d 项\n' "$pass" "$warn" "$fail"
[ "$fail" -eq 0 ]
