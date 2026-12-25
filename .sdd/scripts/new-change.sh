#!/usr/bin/env bash
# 为一个新 change 创建专属 worktree 与分支。
# 用法：.sdd/scripts/new-change.sh <change-id>      例如：.sdd/scripts/new-change.sh add-reading-time
# 约定：change-id 为小写 kebab-case，以 add / update / remove / refactor / fix / chore 之一开头，不超过 48 字符；
#       分支 feature/<change-id>，worktree 目录 .worktrees/<change-id>。
set -euo pipefail

PREFIXES="add update remove refactor fix chore"
BRANCH_PREFIX="feature/"
WORKTREE_DIR=".worktrees"
DEFAULT_BRANCH="${SDD_DEFAULT_BRANCH:-main}"

die() { echo "错误：$*" >&2; exit 1; }

[ $# -eq 1 ] || { echo "用法：$0 <change-id>" >&2; exit 2; }
id=$1

# 1. 命名
[ "${#id}" -le 48 ] || die "change-id 不能超过 48 个字符（当前 ${#id}）：$id"
re="^($(echo "$PREFIXES" | tr ' ' '|'))-[a-z0-9]+(-[a-z0-9]+)*$"
[[ $id =~ $re ]] || die "change-id 必须是小写 kebab-case，并以 ${PREFIXES// / / } 之一开头：$id"

root=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd -P)
cd "$root"

# 2. 必须在主检出目录运行
git rev-parse --verify -q HEAD >/dev/null || die "仓库还没有任何提交，请先创建首个提交"
git_dir=$(cd "$(git rev-parse --absolute-git-dir)" && pwd -P)
common_dir=$(cd "$(git rev-parse --git-common-dir)" && pwd -P)
[ "$git_dir" = "$common_dir" ] || die "请在主检出目录运行（当前在 linked worktree：${root}），不要在 worktree 里再建 worktree"

# 3. 已跟踪文件不能有未提交的改动（未跟踪文件不影响 worktree 的创建，所以不算）
[ -z "$(git status --porcelain --untracked-files=no)" ] || die "工作区有未提交的改动，请先提交或暂存：
$(git status --short --untracked-files=no)"

git rev-parse --verify -q "refs/heads/$DEFAULT_BRANCH" >/dev/null || die "找不到默认分支 ${DEFAULT_BRANCH}（可用环境变量 SDD_DEFAULT_BRANCH 指定）"

# 4. 有远端时先 fetch，并提示默认分支是否落后；不会自动合并
if [ -n "$(git remote)" ]; then
  remote=$(git remote | grep -x origin || git remote | head -1)
  if git fetch --quiet "$remote" 2>/dev/null; then
    if git rev-parse --verify -q "refs/remotes/$remote/$DEFAULT_BRANCH" >/dev/null; then
      behind=$(git rev-list --count "$DEFAULT_BRANCH..$remote/$DEFAULT_BRANCH")
      if [ "$behind" -gt 0 ]; then
        echo "提示：本地 $DEFAULT_BRANCH 落后 $remote/$DEFAULT_BRANCH $behind 个提交。如需最新代码，请先 git pull --ff-only，再重新运行本脚本（本次仍基于本地 $DEFAULT_BRANCH 创建）。" >&2
      fi
    fi
  else
    echo "提示：git fetch $remote 失败（可能离线），已跳过落后检查。" >&2
  fi
fi

# 5. 不覆盖已有的目录或分支
[ ! -e "$WORKTREE_DIR/$id" ] || die "目录已存在：$WORKTREE_DIR/$id"
! git rev-parse --verify -q "refs/heads/$BRANCH_PREFIX$id" >/dev/null || die "分支已存在：$BRANCH_PREFIX$id"

# 6. 创建
git worktree add "$WORKTREE_DIR/$id" -b "$BRANCH_PREFIX$id" "$DEFAULT_BRANCH"

# 7. 有锁文件时，在 worktree 内安装依赖
(
  cd "$WORKTREE_DIR/$id"
  run_install() {
    if command -v "$1" >/dev/null 2>&1; then
      "$@"
    else
      echo "提示：worktree 里有 $1 的锁文件，但本机没有 $1，请自行安装依赖。" >&2
    fi
  }
  if [ -f package-lock.json ]; then run_install npm ci
  elif [ -f pnpm-lock.yaml ]; then run_install pnpm install --frozen-lockfile
  elif [ -f yarn.lock ]; then run_install yarn install --frozen-lockfile
  elif [ -f bun.lock ] || [ -f bun.lockb ]; then run_install bun install --frozen-lockfile
  fi
) || echo "警告：worktree 已创建，但依赖安装失败，请进入该目录手动处理。" >&2

echo
echo "已创建 worktree：$WORKTREE_DIR/${id}（分支 $BRANCH_PREFIX${id}）"
echo "下一步："
echo "  cd $WORKTREE_DIR/$id && claude"
echo "  （如果会话里没有 superpowers:* 技能，改用 .sdd/scripts/claude.sh 启动）"
