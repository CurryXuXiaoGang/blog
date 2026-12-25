#!/usr/bin/env bash
# 部署 GitHub OIDC CI 角色栈（curryxu-blog-ci）。
# 由管理员（admin）在首次搭建或更新 CI 角色时手动运行；不由 CI 自身调用。
#
# 用法：deploy/deploy.sh ci-role
# 或直接：bash deploy/ci-role.sh
#
# 功能：
#   1. 查账号里的 GitHub OIDC 身份提供商（token.actions.githubusercontent.com）
#   2. 用 gh api 取账号与仓库的数字 ID，渲染不可变格式的 sub（与「我的秘书」的 CI 角色一致）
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

# ---------------------------------------------------------------- 渲染 sub（不可变格式）
# 与「我的秘书」的 CI 角色一致：sub 里带账号和仓库的数字 ID，仓库改名或转让不会让信任漂移
# （按名字的 sub 在旧名字被别人注册后可以被冒充）。GitHub 对 2026-07-15 之后创建的仓库
# 默认签发这种 sub；仓库若不是这种格式，首次 CI 发布会被 STS 拒绝，见 deploy/README.md 的排错。
# sub 里含账号名和仓库名且整串匹配，这两个名字是本脚本里写死的，不从 gh 的响应读取。改名或转让后
# 须先改这里的名字（gh api 路径、报错文案、GITHUB_SUBJECT）和 deploy/tests/run.sh 用例 46、47，再重跑。
log "查询账号与仓库的数字 ID（gh api）…"
REPO_RESP=""
REPO_RESP="$(gh api repos/CurryXuXiaoGang/blog 2>&1)" || {
  printf '\n[ci-role.sh] gh api 返回的原始输出：\n%s\n' "$REPO_RESP" >&2
  die "无法取得账号与仓库的数字 ID，请查看上方输出；确认 gh 已登录并能访问 CurryXuXiaoGang/blog。"
}
IDS=""
IDS="$(printf '%s' "$REPO_RESP" | python3 -c "
import sys, json
d = json.load(sys.stdin)
print('%d %d' % (d['owner']['id'], d['id']))
" 2>/dev/null)" || {
  printf '\n[ci-role.sh] gh api 返回的原始输出：\n%s\n' "$REPO_RESP" >&2
  die "无法从 gh api 的输出里解析账号与仓库的数字 ID，请查看上方输出。"
}
OWNER_ID="${IDS%% *}"
REPO_ID="${IDS##* }"
GITHUB_SUBJECT="repo:CurryXuXiaoGang@${OWNER_ID}/blog@${REPO_ID}:environment:production"
log "sub（数字 ID，不可变格式）：${GITHUB_SUBJECT}"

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
