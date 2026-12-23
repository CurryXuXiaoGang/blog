#!/usr/bin/env bash
# 部署 GitHub OIDC CI 角色栈（curryxu-blog-ci）。
# 由管理员（admin）在首次搭建或更新 CI 角色时手动运行；不由 CI 自身调用。
#
# 用法：deploy/deploy.sh ci-role
# 或直接：bash deploy/ci-role.sh
#
# 功能：
#   1. 查账号里的 GitHub OIDC 身份提供商（token.actions.githubusercontent.com）
#   2. 用 gh api 判断 sub 格式（use_default: true 或 false）
#   3. 部署 curryxu-blog-ci 栈（CAPABILITY_NAMED_IAM）
#   4. 打印 RoleArn 与要写入 GitHub production Environment 的 secrets
set -euo pipefail
# shellcheck source=lib/common.sh
. "$(dirname "$0")/lib/common.sh"

load_config
preflight

# ---------------------------------------------------------------- 查 OIDC 提供商
log "查找账号 ${ACCOUNT_ID} 里的 GitHub OIDC 身份提供商…"
OIDC_PROVIDER_ARN=""
OIDC_PROVIDER_ARN="$(aws iam list-open-id-connect-providers \
  --query "OpenIDConnectProviderList[?ends_with(Arn, '/token.actions.githubusercontent.com')].Arn | [0]" \
  --output text 2>/dev/null)" || true
if [ -z "$OIDC_PROVIDER_ARN" ] || [ "$OIDC_PROVIDER_ARN" = "None" ]; then
  die "账号 ${ACCOUNT_ID} 里找不到 token.actions.githubusercontent.com 的 OIDC 提供商。
请先在 IAM 控制台创建（Identity providers → Add provider → OpenID Connect，
URL: https://token.actions.githubusercontent.com，
Audience: sts.amazonaws.com）。"
fi
log "OIDC 提供商：${OIDC_PROVIDER_ARN}"

# ---------------------------------------------------------------- 判断 sub 格式
log "查询 GitHub OIDC sub 格式（gh api）…"
OIDC_RESP=""
OIDC_RESP="$(gh api repos/CurryXuXiaoGang/curryxu/actions/oidc/customization/sub 2>&1)"
USE_DEFAULT=""
USE_DEFAULT="$(printf '%s' "$OIDC_RESP" | python3 -c "
import sys, json
try:
    d = json.load(sys.stdin)
    if isinstance(d.get('use_default'), bool):
        print('true' if d['use_default'] else 'false')
    else:
        sys.exit(2)
except Exception:
    sys.exit(1)
" 2>/dev/null)" || {
  printf '\n[ci-role.sh] gh api 返回的原始输出：\n%s\n' "$OIDC_RESP" >&2
  die "无法从 gh api 判断 OIDC sub 格式，请查看上方输出后手动设置。"
}

GITHUB_SUBJECT=""
if [ "$USE_DEFAULT" = "true" ]; then
  GITHUB_SUBJECT="repo:CurryXuXiaoGang/curryxu:environment:production"
  log "sub 格式：default（${GITHUB_SUBJECT}）"
else
  # use_default=false：用带数字 ID 的格式
  REPO_RESP=""
  REPO_RESP="$(gh api repos/CurryXuXiaoGang/curryxu 2>&1)"
  OWNER_ID=""
  OWNER_ID="$(printf '%s' "$REPO_RESP" | python3 -c \
    "import sys,json; d=json.load(sys.stdin); print(d['owner']['id'])" 2>&1)" || {
    printf '\n[ci-role.sh] 解析 owner.id 失败，原始输出：\n%s\n' "$REPO_RESP" >&2
    die "无法解析仓库 owner.id，请查看上方输出。"
  }
  REPO_ID=""
  REPO_ID="$(printf '%s' "$REPO_RESP" | python3 -c \
    "import sys,json; d=json.load(sys.stdin); print(d['id'])" 2>&1)" || {
    printf '\n[ci-role.sh] 解析 repo.id 失败，原始输出：\n%s\n' "$REPO_RESP" >&2
    die "无法解析仓库 id，请查看上方输出。"
  }
  GITHUB_SUBJECT="repo:CurryXuXiaoGang@${OWNER_ID}/curryxu@${REPO_ID}:environment:production"
  log "sub 格式：数字 ID（${GITHUB_SUBJECT}）"
fi

# ---------------------------------------------------------------- 部署栈
CI_TEMPLATE="${DEPLOY_DIR}/cfn/ci.yaml"
[ -f "$CI_TEMPLATE" ] || die "找不到模板文件 ${CI_TEMPLATE}"

prepare_stack "$CI_STACK"
log "部署栈 ${CI_STACK}（CAPABILITY_NAMED_IAM）…"
cfn_deploy_named_iam "$CI_STACK" "$CI_TEMPLATE" \
  "ProjectName=${PROJECT_NAME}" \
  "GitHubOidcProviderArn=${OIDC_PROVIDER_ARN}" \
  "GitHubSubject=${GITHUB_SUBJECT}"

# ---------------------------------------------------------------- 打印结果
ROLE_ARN=""
ROLE_ARN="$(stack_output "$CI_STACK" RoleArn)"

log "CI 角色栈部署完成"
printf '\n角色 ARN：%s\n\n' "$ROLE_ARN"
printf '要写入 GitHub production Environment 的 secrets：\n'
printf '  AWS_ROLE_ARN         = %s\n' "$ROLE_ARN"
printf '  EXPECTED_ACCOUNT_ID  = %s\n' "$ACCOUNT_ID"
