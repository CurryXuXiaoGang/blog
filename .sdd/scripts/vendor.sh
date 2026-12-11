#!/usr/bin/env bash
# 仅维护人使用：升级内置组件。
#   .sdd/scripts/vendor.sh openspec <版本>        例：.sdd/scripts/vendor.sh openspec 2.4.0
#   .sdd/scripts/vendor.sh superpowers <tag>      例：.sdd/scripts/vendor.sh superpowers v7.1.0
# 流程：下载与校验 → 替换内置目录 → 更新 versions.env 与 VENDORED.md →（openspec）刷新生成的技能 → doctor 与 check → 变更摘要。
# 先在临时目录下载并校验，成功后才替换内置目录。开始前要求 .sdd、.claude、openspec、docs 下已跟踪的文件没有未提交的改动，
# 出错时可以用 git checkout 回滚；首次内置、尚未提交时可设置 SDD_ALLOW_DIRTY=1 跳过这项检查。
set -euo pipefail

root=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)
cd "$root"

die() { echo "错误：$*" >&2; exit 1; }
info() { printf '\n==> %s\n' "$*"; }
usage() {
  cat >&2 <<'EOF'
用法：
  .sdd/scripts/vendor.sh openspec <版本>        例：.sdd/scripts/vendor.sh openspec 2.4.0
  .sdd/scripts/vendor.sh superpowers <tag>      例：.sdd/scripts/vendor.sh superpowers v7.1.0
EOF
  exit 2
}

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

sha256() {
  if command -v shasum >/dev/null 2>&1; then shasum -a 256 "$1" | awk '{print $1}'; else sha256sum "$1" | awk '{print $1}'; fi
}

# 在 KEY=VALUE 文件里设置一个键（不存在则追加）；不用 sed -i，避免 BSD / GNU 差异
set_kv() {
  awk -v k="$2" -v v="$3" '
    BEGIN { FS = OFS = "=" }
    $1 == k { print k "=" v; found = 1; next }
    { print }
    END { if (!found) print k "=" v }
  ' "$1" > "$1.tmp" && mv "$1.tmp" "$1"
}

# 在 VENDORED.md 的「## <章节>」里，把以「| <标签> |」开头的表格行换成新值
set_row() {
  awk -v sec="$2" -v label="$3" -v val="$4" '
    /^## / { insec = (index($0, "## " sec) == 1) }
    insec && index($0, "| " label " |") == 1 { print "| " label " | " val " |"; next }
    { print }
  ' "$1" > "$1.tmp" && mv "$1.tmp" "$1"
}

human_size() {
  local kb
  kb=$(du -sk "$1" | awk '{print $1}')
  if [ "$kb" -ge 1024 ]; then echo "约 $(((kb + 512) / 1024)) MB"; else echo "约 ${kb} KB"; fi
}
file_count() { find "$1" -type f | wc -l | tr -d ' '; }

preflight() {
  { [ -f .sdd/versions.env ] && [ -f .sdd/VENDORED.md ]; } || die "找不到 .sdd/versions.env 或 .sdd/VENDORED.md，请在完整检出的仓库里运行"
  if [ -z "${SDD_ALLOW_DIRTY:-}" ]; then
    local dirty
    dirty=$(git status --porcelain --untracked-files=no -- .sdd .claude openspec docs)
    [ -z "$dirty" ] || die "以下已跟踪文件有未提交的改动，请先提交或还原（首次内置时可设 SDD_ALLOW_DIRTY=1）：
$dirty"
  fi
}

need_node() {
  { command -v node >/dev/null 2>&1 && command -v npm >/dev/null 2>&1; } || die "需要 node 与 npm（Node >= 22.20）。先 nvm use 24 再重试"
  node -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||(a===22&&b>=20)?0:1)' ||
    die "当前 node $(node -v) 低于 22.20，先 nvm use 24 再重试"
}

vendor_openspec() {
  local ver=${1#v} got integrity vf=.sdd/VENDORED.md
  need_node
  npm view "@fission-ai/openspec@$ver" version >/dev/null 2>&1 || die "npm 上找不到 @fission-ai/openspec@$ver"

  info "下载并安装 OpenSpec $ver 到临时目录（--ignore-scripts，npm 会校验包的完整性）"
  cp .sdd/vendor/openspec/package.json "$tmp/package.json"
  (cd "$tmp" && npm install "@fission-ai/openspec@$ver" --save-exact --omit=dev --ignore-scripts --no-audit --no-fund >/dev/null)
  got=$(node -p "require('$tmp/node_modules/@fission-ai/openspec/package.json').version")
  [ "$got" = "$ver" ] || die "安装到的版本是 $got，不是 $ver"
  integrity=$(node -p "require('$tmp/package-lock.json').packages['node_modules/@fission-ai/openspec'].integrity")

  info "替换 .sdd/vendor/openspec"
  rm -rf .sdd/vendor/openspec/node_modules .sdd/vendor/openspec/package-lock.json
  mv "$tmp/node_modules" .sdd/vendor/openspec/node_modules
  cp "$tmp/package.json" "$tmp/package-lock.json" .sdd/vendor/openspec/

  info "更新 versions.env 与 VENDORED.md"
  set_kv .sdd/versions.env OPENSPEC_VERSION "$ver"
  set_row "$vf" "OpenSpec CLI" "版本" "$ver"
  set_row "$vf" "OpenSpec CLI" "来源" "https://registry.npmjs.org/@fission-ai/openspec/-/openspec-$ver.tgz"
  set_row "$vf" "OpenSpec CLI" "完整性" "\`$integrity\`"
  set_row "$vf" "OpenSpec CLI" "安装命令" "\`npm install @fission-ai/openspec@$ver --save-exact --omit=dev --ignore-scripts --no-audit --no-fund\`（Node $(node -p 'process.versions.node') / npm $(npm -v)）"
  set_row "$vf" "OpenSpec CLI" "体积" "$(human_size .sdd/vendor/openspec/node_modules)，$(file_count .sdd/vendor/openspec/node_modules) 个文件"

  info "刷新 OpenSpec 生成的项目级技能（openspec update）"
  .sdd/bin/openspec update
}

vendor_superpowers() {
  local tag="v${1#v}" ver top src new refs tagobj commit sum vf=.sdd/VENDORED.md
  ver=${tag#v}
  { command -v curl >/dev/null 2>&1 && command -v tar >/dev/null 2>&1; } || die "需要 curl 与 tar"

  info "解析 $tag"
  refs=$(git ls-remote https://github.com/obra/superpowers.git "refs/tags/$tag" "refs/tags/$tag^{}")
  tagobj=$(printf '%s\n' "$refs" | awk -v r="refs/tags/$tag" '$2 == r {print $1}')
  commit=$(printf '%s\n' "$refs" | awk -v r="refs/tags/$tag^{}" '$2 == r {print $1}')
  [ -n "$tagobj" ] || die "obra/superpowers 上找不到 tag $tag"
  [ -n "$commit" ] || commit=$tagobj # 轻量 tag 没有 ^{} 行，tag 对象就是 commit

  info "下载源码包并校验"
  curl -fsSL "https://github.com/obra/superpowers/archive/refs/tags/$tag.tar.gz" -o "$tmp/sp.tgz"
  sum=$(sha256 "$tmp/sp.tgz")
  top=$(tar tzf "$tmp/sp.tgz" | head -1 | cut -d/ -f1)
  tar xzf "$tmp/sp.tgz" -C "$tmp"
  src="$tmp/$top"
  [ -f "$src/.claude-plugin/plugin.json" ] || die "源码包里没有 .claude-plugin/plugin.json"
  grep -Eq '"name"[[:space:]]*:[[:space:]]*"superpowers"' "$src/.claude-plugin/plugin.json" || die "plugin.json 的 name 不是 superpowers"
  grep -Eq '"version"[[:space:]]*:[[:space:]]*"'"$ver"'"' "$src/.claude-plugin/plugin.json" || die "plugin.json 的版本与 tag $tag 不符"
  { [ -d "$src/skills" ] && [ -d "$src/hooks" ]; } || die "源码包里缺少 skills/ 或 hooks/"

  info "整理要内置的文件（保留 plugin.json、skills/、hooks/、LICENSE、README、RELEASE-NOTES）"
  new="$tmp/superpowers.new"
  mkdir -p "$new/.claude-plugin"
  cp "$src/.claude-plugin/plugin.json" "$new/.claude-plugin/plugin.json"
  cp -R "$src/skills" "$src/hooks" "$new/"
  for f in LICENSE README.md RELEASE-NOTES.md; do cp "$src/$f" "$new/$f"; done
  [ -z "$(find "$new" -type l)" ] || die "插件目录里出现符号链接，请人工检查后再内置：
$(find "$new" -type l)"

  info "替换 .claude/skills/superpowers"
  rm -rf .claude/skills/superpowers
  mv "$new" .claude/skills/superpowers

  info "更新 versions.env 与 VENDORED.md"
  set_kv .sdd/versions.env SUPERPOWERS_VERSION "$ver"
  set_kv .sdd/versions.env SUPERPOWERS_TAG "$tag"
  set_kv .sdd/versions.env SUPERPOWERS_COMMIT "$commit"
  set_row "$vf" "Superpowers" "版本" "$tag"
  set_row "$vf" "Superpowers" "来源" "https://github.com/obra/superpowers ，tag \`$tag\`"
  set_row "$vf" "Superpowers" "tag 对象" "\`$tagobj\`"
  set_row "$vf" "Superpowers" "commit" "\`$commit\`"
  set_row "$vf" "Superpowers" "源码包 sha256" "\`$sum\`"
  set_row "$vf" "Superpowers" "体积" "$(human_size .claude/skills/superpowers)，$(file_count .claude/skills/superpowers) 个文件，$(find .claude/skills/superpowers/skills -mindepth 1 -maxdepth 1 -type d | wc -l | tr -d ' ') 个技能"
}

finish() {
  local rc=0
  info "doctor"
  .sdd/scripts/doctor.sh || rc=1
  info "check"
  .sdd/scripts/check.sh || rc=1
  info "变更摘要（按目录统计的文件数）"
  git status --porcelain -- .sdd .claude .agents openspec docs | awk '{print $2}' | cut -d/ -f1-3 | sort | uniq -c
  echo
  git diff --stat -- .sdd/versions.env .sdd/VENDORED.md 2>/dev/null || true
  echo
  echo "下一步：先用一个演练 change 走一遍 propose → apply（见 docs/sdd/sdd-standard.md §7），确认计划位置、执行方式、worktree 目录等行为没变，再提交并经 PR 评审。"
  return "$rc"
}

[ $# -eq 2 ] || usage
case "$1" in
  openspec)
    preflight
    vendor_openspec "$2"
    finish
    ;;
  superpowers)
    preflight
    vendor_superpowers "$2"
    finish
    ;;
  *) usage ;;
esac
