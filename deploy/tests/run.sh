#!/usr/bin/env bash
# deploy/tests/run.sh — 脚本测试套件（使用假 aws，不访问真实 AWS）
# 用法：bash deploy/tests/run.sh
# 每个用例输出「通过 <名称>」或「失败 <名称>：<原因>」；任一失败退出码非 0。
set -uo pipefail

TESTS_DIR="$(cd "$(dirname "$0")" && pwd)"
FAKES_DIR="${TESTS_DIR}/fakes"
REPO_ROOT="$(cd "${TESTS_DIR}/../.." && pwd)"
DEPLOY_DIR="${REPO_ROOT}/deploy"

# ---------------------------------------------------------------- 计数
_PASS=0
_FAIL=0

# ---------------------------------------------------------------- 用例状态（全局）
_CASE_NAME=""
_CASE_DIR=""
_CASE_LOG=""
_CASE_RESPONSES=""
_CASE_FAILED=0

# ---------------------------------------------------------------- 单用例超时看门狗（bash 3.2 兼容）
# 记录本进程 PID，供看门狗 kill 使用
_RUN_SH_PID=$$
_CASE_WATCHDOG_PID=""

# ---------------------------------------------------------------- 用例管理

begin_case() {
  _CASE_NAME="$1"
  _CASE_DIR="$(mktemp -d)"
  _CASE_LOG="${_CASE_DIR}/aws.log"
  _CASE_RESPONSES="${_CASE_DIR}/responses"
  _CASE_FAILED=0
  mkdir -p "$_CASE_RESPONSES"
  touch "$_CASE_LOG"
  # 每个用例最多 90 秒，超时则终止整个套件进程（防止 settle 循环等意外挂起）
  ( sleep 90; kill "$_RUN_SH_PID" 2>/dev/null ) &
  _CASE_WATCHDOG_PID=$!
}

end_case() {
  # 取消看门狗
  if [ -n "$_CASE_WATCHDOG_PID" ]; then
    kill "$_CASE_WATCHDOG_PID" 2>/dev/null || true
    wait "$_CASE_WATCHDOG_PID" 2>/dev/null || true
    _CASE_WATCHDOG_PID=""
  fi
  if [ "$_CASE_FAILED" -eq 0 ]; then
    _PASS=$((_PASS + 1))
    printf '通过 %s\n' "$_CASE_NAME"
  else
    _FAIL=$((_FAIL + 1))
  fi
  rm -rf "${_CASE_DIR:-}"
  _CASE_DIR=""
}

_fail() {
  if [ "$_CASE_FAILED" -eq 0 ]; then
    printf '失败 %s：%s\n' "$_CASE_NAME" "$1" >&2
    _CASE_FAILED=1
  fi
}

# ---------------------------------------------------------------- 断言工具

# assert_called <service> <operation> [grep-pattern]
assert_called() {
  local service="$1" op="$2" pattern="${3:-}"
  if ! grep -q "^aws ${service} ${op}" "$_CASE_LOG" 2>/dev/null; then
    _fail "assert_called: 'aws ${service} ${op}' 未被调用"
    return 0
  fi
  if [ -n "$pattern" ]; then
    if ! grep "^aws ${service} ${op}" "$_CASE_LOG" | grep -q -- "$pattern"; then
      _fail "assert_called: 'aws ${service} ${op}' 被调用但无匹配 '${pattern}'"
    fi
  fi
}

# assert_not_called <service> <operation>
assert_not_called() {
  local service="$1" op="$2"
  if grep -q "^aws ${service} ${op}" "$_CASE_LOG" 2>/dev/null; then
    _fail "assert_not_called: 'aws ${service} ${op}' 被意外调用了"
  fi
}

# assert_no_auth_params：日志里没有已删除的认证与代理参数
assert_no_auth_params() {
  local param
  for param in AuthServiceKeySecretArn SiteOrigin AuthApiBaseUrl TrustedProxyHops; do
    if grep -q "$param" "$_CASE_LOG" 2>/dev/null; then
      _fail "assert_no_auth_params: 日志里仍有参数 ${param}"
    fi
  done
}

# assert_order "service op" "service op" ...（按日志出现顺序）
assert_order() {
  local prev_line=0
  for call in "$@"; do
    local line
    line="$(grep -n "^aws ${call}" "$_CASE_LOG" 2>/dev/null | head -1 | cut -d: -f1)"
    if [ -z "$line" ]; then
      _fail "assert_order: 'aws ${call}' 没有出现在日志里"
      return 0
    fi
    if [ "$line" -le "$prev_line" ]; then
      _fail "assert_order: 'aws ${call}'（第 ${line} 行）应在前一步（第 ${prev_line} 行）之后"
      return 0
    fi
    prev_line="$line"
  done
}

# assert_output_lacks <output_string> <forbidden_pattern>
assert_output_lacks() {
  local output="$1" pattern="$2"
  if printf '%s' "$output" | grep -q -- "$pattern" 2>/dev/null; then
    _fail "assert_output_lacks: 输出含有 '${pattern}'"
  fi
}

# assert_exit <actual_rc> <expected_rc>
assert_exit() {
  local actual="$1" expected="$2"
  if [ "$actual" -ne "$expected" ]; then
    _fail "assert_exit: 期望退出码 ${expected}，实际 ${actual}"
  fi
}

# assert_contains <output_string> <required_pattern>
assert_contains() {
  local output="$1" pattern="$2"
  if ! printf '%s' "$output" | grep -q -- "$pattern" 2>/dev/null; then
    _fail "assert_contains: 输出缺少 '${pattern}'"
  fi
}

# assert_line_order <pattern> <pattern> ... 按日志里出现顺序（不加 "aws " 前缀）
assert_line_order() {
  local prev_line=0
  for pattern in "$@"; do
    local line
    line="$(grep -n "$pattern" "$_CASE_LOG" 2>/dev/null | head -1 | cut -d: -f1)"
    if [ -z "$line" ]; then
      _fail "assert_line_order: '${pattern}' 没有出现在日志里"
      return 0
    fi
    if [ "$line" -le "$prev_line" ]; then
      _fail "assert_line_order: '${pattern}'（第 ${line} 行）应在前一步（第 ${prev_line} 行）之后"
      return 0
    fi
    prev_line="$line"
  done
}

# assert_docker_called <operation> [grep-pattern]
assert_docker_called() {
  local op="$1" pattern="${2:-}"
  if ! grep -q "^docker ${op}" "$_CASE_LOG" 2>/dev/null; then
    _fail "assert_docker_called: 'docker ${op}' 未被调用"
    return 0
  fi
  if [ -n "$pattern" ]; then
    if ! grep "^docker ${op}" "$_CASE_LOG" | grep -q -- "$pattern"; then
      _fail "assert_docker_called: 'docker ${op}' 被调用但无匹配 '${pattern}'"
    fi
  fi
}

# assert_docker_not_called <operation>
assert_docker_not_called() {
  local op="$1"
  if grep -q "^docker ${op}" "$_CASE_LOG" 2>/dev/null; then
    _fail "assert_docker_not_called: 'docker ${op}' 被意外调用了"
  fi
}

# ---------------------------------------------------------------- 响应文件辅助

set_resp() {
  # set_resp <key> <content> [rc]
  local key="$1" content="$2" rc="${3:-}"
  printf '%s' "$content" > "${_CASE_RESPONSES}/${key}"
  if [ -n "$rc" ]; then
    printf '%s' "$rc" > "${_CASE_RESPONSES}/${key}.rc"
  fi
}

# ---------------------------------------------------------------- 通用 fake 环境变量辅助

_run_path() {
  printf '%s:%s\n' "$FAKES_DIR" "$PATH"
}

_base_env() {
  printf 'PATH=%s FAKE_LOG=%s FAKE_RESPONSES=%s DEPLOY_REPO_ROOT=%s POLL_INTERVAL=0' \
    "$(_run_path)" "$_CASE_LOG" "$_CASE_RESPONSES" "$REPO_ROOT"
}

# 确认 fake aws 在 PATH 中
_verify_fake_on_path() {
  local which_aws
  which_aws="$(PATH="$(_run_path)" command -v aws 2>/dev/null || true)"
  if [ "$which_aws" != "${FAKES_DIR}/aws" ]; then
    printf '[run.sh] 警告：aws 解析为 %s 而不是 fake\n' "${which_aws:-未找到}" >&2
  fi
}

# 监听器快照的假数据：默认动作与规则是 CLI 按 text 格式给出的「第一列<TAB>JSON」。密钥是假值。
_SNAP_DEFAULT='[{"Type":"forward","TargetGroupArn":"fake-secretary-tg-arn"}]'
_SNAP_404='[{"Type":"fixed-response","FixedResponseConfig":{"StatusCode":"404"}}]'
_FAKE_SECRET='FAKE-ORIGIN-SECRET'
_NEW_FAKE_SECRET='FAKE-ROTATED-SECRET'

# 证书行：<ARN><TAB><是否默认证书>
_CERT_DEFAULT='fake-cert-default	True'
_CERT_SEC='fake-cert-secretary	False'
_CERT_BLOG='fake-cert-blog	False'
_CERT_OTHER='fake-cert-other	False'

# _rule_110 <密钥值> <目标组>
_rule_110() {
  printf 'fake-rule-110\t["110",[{"Field":"http-header","HttpHeaderConfig":{"HttpHeaderName":"X-Origin-Verify","Values":["%s"]}}],[{"Type":"forward","TargetGroupArn":"%s"}],null]' "$1" "$2"
}
_rule_default() {
  printf 'fake-rule-default\t["default",[],%s,null]' "$_SNAP_DEFAULT"
}
# _rule_blog <规则 ARN>
_rule_blog() {
  printf '%s\t["100",[{"Field":"host-header","Values":["blog.curryxu.com"]}],[{"Type":"forward","TargetGroupArn":"fake-blog-tg-arn"}],null]' "$1"
}
_rules_without_blog() {
  printf '%s\n%s\n' "$(_rule_110 "$_FAKE_SECRET" fake-secretary-tg-arn)" "$(_rule_default)"
}
# _rules_with_blog <博客规则 ARN>
_rules_with_blog() {
  printf '%s\n' "$(_rule_blog "$1")"
  _rules_without_blog
}

# ----------------------------------------------------------------
# 设置 infra.sh 完整 happy path 所需的所有响应
# 参数：
#   $1: 博客基础栈状态（NONE 表示首次创建）
#   $2: 是否有成本分配标签 (yes/no)
#   $3: 已有规则优先级（如果非空，表示有同优先级冲突）
#   $4: 是否有 blog.curryxu.com 的已有规则 (yes/no)
#   $5: 是否有 blog.curryxu.com 的 DNS 记录 (yes/no)
_setup_infra_responses() {
  local blog_status="${1:-NONE}"
  local cost_tag="${2:-yes}"
  local priority_conflict="${3:-}"
  local existing_host_rule="${4:-no}"
  local existing_dns="${5:-no}"

  set_resp "sts__get_caller_identity" "111111111111"

  # mysecretary-base 栈查询（8次：status + 4个outputs + 数据库的 3个outputs）
  set_resp "cloudformation__describe_stacks__mysecretary-base.1" "CREATE_COMPLETE"
  set_resp "cloudformation__describe_stacks__mysecretary-base.2" "fake-listener-arn"
  set_resp "cloudformation__describe_stacks__mysecretary-base.3" "fake-alb-sg-id"
  set_resp "cloudformation__describe_stacks__mysecretary-base.4" "mysecretary"
  set_resp "cloudformation__describe_stacks__mysecretary-base.5" "fake-alert-topic-arn"
  set_resp "cloudformation__describe_stacks__mysecretary-base.6" "fake-db-endpoint"
  set_resp "cloudformation__describe_stacks__mysecretary-base.7" "fake-blog-db-secret-arn"
  set_resp "cloudformation__describe_stacks__mysecretary-base.8" "fake-db-sg-id"

  # ALB describe-load-balancers（2次：DNS/Zone/VPC/Name + subnets）
  set_resp "elbv2__describe_load_balancers__fake-alb-arn.1" \
    "alb.example.com	ALBZONEID123	vpc-abc123	fake-alb-arn	mysecretary-alb"
  set_resp "elbv2__describe_load_balancers__fake-alb-arn.2" \
    "subnet-aaa111	subnet-bbb222"

  # 所有监听器（--load-balancer-arn，用于 443/80 检查）
  set_resp "elbv2__describe_listeners__fake-alb-arn" \
    "fake-listener-arn	443
fake-http-listener-arn	80"

  # HTTP 80 监听器详情（--listener-arn，用于 301 检查）
  set_resp "elbv2__describe_listeners__fake-http-listener-arn" \
    "redirect	443	HTTPS	HTTP_301"

  # describe-rules --listener-arn fake-listener-arn 共 3 次调用：
  #   .1 = infra.sh 早期检查（实际规则列表）
  #   .2 = listener_snapshot() 部署前
  #   .3 = listener_snapshot() 部署后
  local rules_content
  if [ -n "$priority_conflict" ]; then
    rules_content="100	host-header	other.example.com
65535	default"
  elif [ "$existing_host_rule" = "yes" ]; then
    rules_content="100	host-header	blog.curryxu.com
65535	default"
  else
    rules_content="65535	default"
  fi
  set_resp "elbv2__describe_rules__fake-listener-arn.1" "$rules_content"
  # 已有栈：部署前后都有博客规则；首次部署：部署后多一条
  case "$blog_status" in
    CREATE_COMPLETE | UPDATE_COMPLETE | UPDATE_ROLLBACK_COMPLETE | IMPORT_COMPLETE)
      set_resp "elbv2__describe_rules__fake-listener-arn.2" "$(_rules_with_blog fake-blog-rule-arn)" ;;
    *)
      set_resp "elbv2__describe_rules__fake-listener-arn.2" "$(_rules_without_blog)" ;;
  esac
  set_resp "elbv2__describe_rules__fake-listener-arn.3" "$(_rules_with_blog fake-blog-rule-arn)"

  # Route 53
  set_resp "route53__list_hosted_zones_by_name" "/hostedzone/ZONE123	curryxu.com."
  # 空响应 = JMESPath 过滤后无匹配（没有 blog.curryxu.com 记录）
  if [ "$existing_dns" = "yes" ]; then
    set_resp "route53__list_resource_record_sets__ZONE123" "blog.curryxu.com."
  else
    set_resp "route53__list_resource_record_sets__ZONE123" ""
  fi

  # 成本分配标签：返回 Active 或空（模拟 JMESPath 过滤结果）
  if [ "$cost_tag" = "yes" ]; then
    set_resp "ce__list_cost_allocation_tags" "Active"
  else
    set_resp "ce__list_cost_allocation_tags" ""
  fi

  # 博客基础栈状态
  if [ "$blog_status" = "NONE" ]; then
    # .1 = stack_status（优先级检查）.2 = prepare_stack  .3 = 部署后取 ListenerRuleArn
    set_resp "cloudformation__describe_stacks__curryxu-blog-base.1" \
      "Stack with id curryxu-blog-base does not exist" "1"
    set_resp "cloudformation__describe_stacks__curryxu-blog-base.2" \
      "Stack with id curryxu-blog-base does not exist" "1"
    set_resp "cloudformation__describe_stacks__curryxu-blog-base.3" "fake-blog-rule-arn"
  elif [ "$blog_status" = "ROLLBACK_COMPLETE" ]; then
    set_resp "cloudformation__describe_stacks__curryxu-blog-base.1" "ROLLBACK_COMPLETE"
    set_resp "cloudformation__describe_stacks__curryxu-blog-base.2" "ROLLBACK_COMPLETE"
    set_resp "cloudformation__describe_stacks__curryxu-blog-base.3" "fake-blog-rule-arn"
    set_resp "cloudformation__delete_stack" ""
    set_resp "cloudformation__wait" ""
  elif [ "$blog_status" = "DELETE_FAILED" ]; then
    set_resp "cloudformation__describe_stacks__curryxu-blog-base" "DELETE_FAILED"
  else
    # 已有栈：5 次调用
    # .1 = stack_status（优先级检查）
    # .2 = stack_parameter（ListenerRulePriority）
    # .3 = prepare_stack -> wait_stack_settled -> stack_status
    # .4 = 部署前取 ListenerRuleArn   .5 = 部署后取 ListenerRuleArn
    set_resp "cloudformation__describe_stacks__curryxu-blog-base.1" "$blog_status"
    set_resp "cloudformation__describe_stacks__curryxu-blog-base.2" "150"
    set_resp "cloudformation__describe_stacks__curryxu-blog-base.3" "$blog_status"
    set_resp "cloudformation__describe_stacks__curryxu-blog-base.4" "fake-blog-rule-arn"
    set_resp "cloudformation__describe_stacks__curryxu-blog-base.5" "fake-blog-rule-arn"
  fi

  # cloudformation deploy
  set_resp "cloudformation__deploy" ""

  # 作者账号参数：默认已经写过
  set_resp "ssm__get_parameter" "/curryxu-blog/author-account-id"

  # describe-listeners（监听器）：.1 反查负载均衡 ARN，.2 部署前快照，.3 部署后快照
  set_resp "elbv2__describe_listeners__fake-listener-arn.1" "fake-alb-arn"
  set_resp "elbv2__describe_listeners__fake-listener-arn.2" "$_SNAP_DEFAULT"
  set_resp "elbv2__describe_listeners__fake-listener-arn.3" "$_SNAP_DEFAULT"

  # describe-listener-certificates：部署前 .1，部署后 .2（已有栈不变；首次部署多一张博客证书）
  local certs_before="${_CERT_DEFAULT}
${_CERT_SEC}"
  case "$blog_status" in
    CREATE_COMPLETE | UPDATE_COMPLETE | UPDATE_ROLLBACK_COMPLETE | IMPORT_COMPLETE)
      certs_before="${certs_before}
${_CERT_BLOG}" ;;
  esac
  set_resp "elbv2__describe_listener_certificates__fake-listener-arn.1" "$certs_before"
  set_resp "elbv2__describe_listener_certificates__fake-listener-arn.2" "${_CERT_DEFAULT}
${_CERT_SEC}
${_CERT_BLOG}"
}

_setup_status_responses() {
  set_resp "sts__get_caller_identity" "111111111111"

  # 三个栈状态
  set_resp "cloudformation__describe_stacks__curryxu-blog-base.1" "CREATE_COMPLETE"
  set_resp "cloudformation__describe_stacks__curryxu-blog-app.1" "CREATE_COMPLETE"
  set_resp "cloudformation__describe_stacks__curryxu-blog-ci.1" \
    "Stack with id curryxu-blog-ci does not exist" "1"

  # app 栈参数 WebImageTag
  set_resp "cloudformation__describe_stacks__curryxu-blog-app.2" "sha-abc123"

  # ECS describe-services running/desired
  set_resp "ecs__describe_services__mysecretary.1" "1	1"

  # lookup_shared_alb (mysecretary-base)
  set_resp "cloudformation__describe_stacks__mysecretary-base.1" "CREATE_COMPLETE"
  set_resp "cloudformation__describe_stacks__mysecretary-base.2" "fake-listener-arn"
  set_resp "cloudformation__describe_stacks__mysecretary-base.3" "fake-alb-sg-id"
  set_resp "cloudformation__describe_stacks__mysecretary-base.4" "mysecretary"
  set_resp "cloudformation__describe_stacks__mysecretary-base.5" "fake-alert-topic-arn"

  set_resp "elbv2__describe_load_balancers__fake-alb-arn.1" \
    "alb.example.com	ALBZONEID123	vpc-abc123	fake-alb-arn	mysecretary-alb"
  set_resp "elbv2__describe_load_balancers__fake-alb-arn.2" "subnet-aaa111	subnet-bbb222"

  # listener_summary: describe-listeners, describe-listener-certificates, describe-rules
  set_resp "elbv2__describe_listeners__fake-listener-arn.1" "fake-alb-arn"
  set_resp "elbv2__describe_listeners__fake-listener-arn.2" "forward	fake-secretary-tg-arn"
  set_resp "elbv2__describe_listener_certificates__fake-listener-arn.1" "2"
  set_resp "elbv2__describe_rules__fake-listener-arn.1" "3"
}

_make_deploy_env() {
  local dir="$1"
  printf 'BUDGET_EMAIL=test@example.com\nBUDGET_LIMIT_USD=20\nEXPECTED_ACCOUNT_ID=\n' \
    > "${dir}/deploy.local.env"
}

# 改模板里某个参数的 Default（只改测试用的副本，不动仓库里的模板）
# 用法：_set_template_default <模板文件> <参数名> <新值>
_set_template_default() {
  local file="$1" param="$2" value="$3"
  awk -v name="$param" -v val="$value" '
    $0 == "  " name ":" { hit = 1 }
    hit && /^    Default:/ { print "    Default: \047" val "\047"; hit = 0; next }
    { print }
  ' "$file" > "${file}.new"
  mv "${file}.new" "$file"
}

# 删掉模板里某个参数的 Default 行（只改测试用的副本）
_drop_template_default() {
  local file="$1" param="$2"
  awk -v name="$param" '
    $0 == "  " name ":" { hit = 1 }
    hit && /^    Default:/ { hit = 0; next }
    { print }
  ' "$file" > "${file}.new"
  mv "${file}.new" "$file"
}

# ================================================================
# 用例 8：接入共用负载均衡不影响「我的秘书」/ 接入后监听器的默认转发与已有配置不变（首次部署）
# ================================================================
begin_case "接入共用负载均衡不影响「我的秘书」/ 接入后监听器的默认转发与已有配置不变"

_setup_infra_responses "NONE" "yes" "" "no" "no"
_make_deploy_env "$_CASE_DIR"

rc=0
output="$(PATH="$(_run_path)" \
  FAKE_LOG="$_CASE_LOG" FAKE_RESPONSES="$_CASE_RESPONSES" \
  DEPLOY_REPO_ROOT="$REPO_ROOT" POLL_INTERVAL=0 \
  DEPLOY_ENV_FILE="${_CASE_DIR}/deploy.local.env" \
  bash "${DEPLOY_DIR}/infra.sh" 2>&1)" || rc=$?

assert_exit "$rc" 0
assert_called cloudformation deploy
assert_called cloudformation deploy "AlbListenerArn"
assert_called cloudformation deploy "AlbSecurityGroupId"
assert_called cloudformation deploy "AlbDnsName"
assert_called cloudformation deploy "AlbCanonicalHostedZoneId"
assert_called cloudformation deploy "AlbSubnetIds"
assert_called cloudformation deploy "AlbFullName"
assert_called cloudformation deploy "VpcId"
assert_called cloudformation deploy "ClusterName"
assert_called cloudformation deploy "AlertTopicArn"
assert_called cloudformation deploy "HostedZoneId"
assert_called cloudformation deploy "BudgetEmail"
assert_called cloudformation deploy "DbEndpoint=fake-db-endpoint"
assert_called cloudformation deploy "BlogDbSecretArn=fake-blog-db-secret-arn"
assert_called cloudformation deploy "DbSecurityGroupId=fake-db-sg-id"
# 验证顺序：before-snapshot 在 deploy 之前，after-snapshot（由部署后读 ListenerRuleArn 代表）在 deploy 之后
assert_output_lacks "$output" "$_FAKE_SECRET"
assert_order \
  "elbv2 describe-rules --listener-arn fake-listener-arn --query .*to_string" \
  "cloudformation deploy" \
  "cloudformation describe-stacks --stack-name curryxu-blog-base .*ListenerRuleArn"

end_case

# ================================================================
# 用例 9：停止条件 / 「我的秘书」栈状态不是就绪
# ================================================================
begin_case "停止条件 / 「我的秘书」栈状态不是就绪"

set_resp "sts__get_caller_identity" "111111111111"
set_resp "cloudformation__describe_stacks__mysecretary-base.1" "UPDATE_IN_PROGRESS"
_make_deploy_env "$_CASE_DIR"

rc=0
PATH="$(_run_path)" \
  FAKE_LOG="$_CASE_LOG" FAKE_RESPONSES="$_CASE_RESPONSES" \
  DEPLOY_REPO_ROOT="$REPO_ROOT" POLL_INTERVAL=0 \
  DEPLOY_ENV_FILE="${_CASE_DIR}/deploy.local.env" \
  bash "${DEPLOY_DIR}/infra.sh" >/dev/null 2>&1 || rc=$?

assert_exit "$rc" 1
assert_not_called cloudformation deploy

end_case

# ================================================================
# 用例 10：默认动作是固定 404 时也能部署和查看状态
# ================================================================
begin_case "接入共用负载均衡不影响「我的秘书」/ 默认动作不指向任何站点时也能部署（固定 404，部署和查看状态）"

_setup_infra_responses "CREATE_COMPLETE" "yes" "" "no" "no"
# 固定响应没有目标组
set_resp "elbv2__describe_listeners__fake-listener-arn.2" "$_SNAP_404"
set_resp "elbv2__describe_listeners__fake-listener-arn.3" "$_SNAP_404"
_make_deploy_env "$_CASE_DIR"

rc=0
PATH="$(_run_path)" \
  FAKE_LOG="$_CASE_LOG" FAKE_RESPONSES="$_CASE_RESPONSES" \
  DEPLOY_REPO_ROOT="$REPO_ROOT" POLL_INTERVAL=0 \
  DEPLOY_ENV_FILE="${_CASE_DIR}/deploy.local.env" \
  bash "${DEPLOY_DIR}/infra.sh" >/dev/null 2>&1 || rc=$?
assert_exit "$rc" 0
assert_called cloudformation deploy

# status.sh 换一套响应目录（序号从 1 重新计）
_CASE_RESPONSES="${_CASE_DIR}/responses-status"
mkdir -p "$_CASE_RESPONSES"
_setup_status_responses
set_resp "elbv2__describe_listeners__fake-listener-arn.2" "fixed-response	404"

rc=0
output="$(PATH="$(_run_path)" \
  FAKE_LOG="$_CASE_LOG" FAKE_RESPONSES="$_CASE_RESPONSES" \
  DEPLOY_REPO_ROOT="$REPO_ROOT" POLL_INTERVAL=0 \
  DEPLOY_ENV_FILE="${_CASE_DIR}/deploy.local.env" \
  bash "${DEPLOY_DIR}/status.sh" 2>&1)" || rc=$?
assert_exit "$rc" 0
assert_contains "$output" "default=fixed-response:404 certs=2 rules=3"

end_case

# ================================================================
# 用例 11：停止条件 / 80 监听器默认动作不是 301 到 HTTPS 443
# ================================================================
begin_case "停止条件 / 80 监听器默认动作不是 301 到 HTTPS 443"

set_resp "sts__get_caller_identity" "111111111111"
set_resp "cloudformation__describe_stacks__mysecretary-base.1" "CREATE_COMPLETE"
set_resp "cloudformation__describe_stacks__mysecretary-base.2" "fake-listener-arn"
set_resp "cloudformation__describe_stacks__mysecretary-base.3" "fake-alb-sg-id"
set_resp "cloudformation__describe_stacks__mysecretary-base.4" "mysecretary"
set_resp "cloudformation__describe_stacks__mysecretary-base.5" "fake-alert-topic-arn"
set_resp "cloudformation__describe_stacks__mysecretary-base.6" "fake-db-endpoint"
set_resp "cloudformation__describe_stacks__mysecretary-base.7" "fake-blog-db-secret-arn"
set_resp "cloudformation__describe_stacks__mysecretary-base.8" "fake-db-sg-id"
set_resp "elbv2__describe_load_balancers__fake-alb-arn.1" \
  "alb.example.com	ALBZONEID123	vpc-abc123	fake-alb-arn	mysecretary-alb"
set_resp "elbv2__describe_load_balancers__fake-alb-arn.2" "subnet-aaa111	subnet-bbb222"
set_resp "elbv2__describe_listeners__fake-alb-arn" \
  "fake-listener-arn	443
fake-http-listener-arn	80"
# 80 监听器是 302（不是 301）
set_resp "elbv2__describe_listeners__fake-http-listener-arn" \
  "redirect	443	HTTPS	HTTP_302"
set_resp "elbv2__describe_listeners__fake-listener-arn.1" "fake-alb-arn"
_make_deploy_env "$_CASE_DIR"

rc=0
PATH="$(_run_path)" \
  FAKE_LOG="$_CASE_LOG" FAKE_RESPONSES="$_CASE_RESPONSES" \
  DEPLOY_REPO_ROOT="$REPO_ROOT" POLL_INTERVAL=0 \
  DEPLOY_ENV_FILE="${_CASE_DIR}/deploy.local.env" \
  bash "${DEPLOY_DIR}/infra.sh" >/dev/null 2>&1 || rc=$?

assert_exit "$rc" 1
assert_not_called cloudformation deploy

end_case

# ================================================================
# 用例 12：停止条件 / ListenerRulePriority 已被别的规则占用
# ================================================================
begin_case "停止条件 / ListenerRulePriority 已被别的规则占用"

_setup_infra_responses "NONE" "yes" "100" "no" "no"
_make_deploy_env "$_CASE_DIR"

rc=0
output="$(PATH="$(_run_path)" \
  FAKE_LOG="$_CASE_LOG" FAKE_RESPONSES="$_CASE_RESPONSES" \
  DEPLOY_REPO_ROOT="$REPO_ROOT" POLL_INTERVAL=0 \
  DEPLOY_ENV_FILE="${_CASE_DIR}/deploy.local.env" \
  bash "${DEPLOY_DIR}/infra.sh" 2>&1)" || rc=$?

assert_exit "$rc" 1
assert_not_called cloudformation deploy
# 提示里给的办法必须真实存在：脚本没有读 deploy.local.env 里优先级变量的代码，
# 所以不能叫人去那里设；要告诉人怎么查占用优先级 100 的规则。
assert_output_lacks "$output" "deploy.local.env"
assert_contains "$output" "describe-rules"
assert_contains "$output" "--query 'Rules\[\]\.\[Priority,RuleArn,Actions\[0\]\.TargetGroupArn\]'"

end_case

# ================================================================
# 用例 13：停止条件 / 已有主机名为 blog.curryxu.com 的规则且博客栈不存在
# ================================================================
begin_case "停止条件 / 已有 blog.curryxu.com 规则且博客栈不存在"

_setup_infra_responses "NONE" "yes" "" "yes" "no"
_make_deploy_env "$_CASE_DIR"

rc=0
PATH="$(_run_path)" \
  FAKE_LOG="$_CASE_LOG" FAKE_RESPONSES="$_CASE_RESPONSES" \
  DEPLOY_REPO_ROOT="$REPO_ROOT" POLL_INTERVAL=0 \
  DEPLOY_ENV_FILE="${_CASE_DIR}/deploy.local.env" \
  bash "${DEPLOY_DIR}/infra.sh" >/dev/null 2>&1 || rc=$?

assert_exit "$rc" 1
assert_not_called cloudformation deploy

end_case

# ================================================================
# 用例 14：停止条件 / 托管区里已有 blog.curryxu.com 记录而博客栈不存在
# ================================================================
begin_case "停止条件 / 托管区里已有 blog.curryxu.com 记录而博客栈不存在"

_setup_infra_responses "NONE" "yes" "" "no" "yes"
_make_deploy_env "$_CASE_DIR"

rc=0
PATH="$(_run_path)" \
  FAKE_LOG="$_CASE_LOG" FAKE_RESPONSES="$_CASE_RESPONSES" \
  DEPLOY_REPO_ROOT="$REPO_ROOT" POLL_INTERVAL=0 \
  DEPLOY_ENV_FILE="${_CASE_DIR}/deploy.local.env" \
  bash "${DEPLOY_DIR}/infra.sh" >/dev/null 2>&1 || rc=$?

assert_exit "$rc" 1
assert_not_called cloudformation deploy

end_case

# ================================================================
# 用例 15：部署后默认动作的目标组变了 → 非 0 且输出含回退命令
# ================================================================
begin_case "接入共用负载均衡不影响「我的秘书」/ 已有配置被改动时部署失败且不泄露条件值（默认动作）"

_setup_infra_responses "NONE" "yes" "" "no" "no"
# 覆盖：after 快照的默认动作不同
set_resp "elbv2__describe_listeners__fake-listener-arn.3" "$_SNAP_404"
_make_deploy_env "$_CASE_DIR"

rc=0
output="$(PATH="$(_run_path)" \
  FAKE_LOG="$_CASE_LOG" FAKE_RESPONSES="$_CASE_RESPONSES" \
  DEPLOY_REPO_ROOT="$REPO_ROOT" POLL_INTERVAL=0 \
  DEPLOY_ENV_FILE="${_CASE_DIR}/deploy.local.env" \
  bash "${DEPLOY_DIR}/infra.sh" 2>&1)" || rc=$?

assert_exit "$rc" 1
assert_contains "$output" "aws elbv2 delete-rule"
# N1：完整回退的顺序是 app → ci → base（ci 栈与 app 栈都导入 base 的导出），提示不能漏 ci 栈
assert_contains "$output" "先删 curryxu-blog-app 栈，再删 curryxu-blog-ci 栈（如果有），最后删 curryxu-blog-base 栈"

end_case

# ================================================================
# 用例 16：部署后证书数不是预期值 → 非 0 且输出含回退命令
# ================================================================
begin_case "接入共用负载均衡不影响「我的秘书」/ 接入后监听器的默认转发与已有配置不变（首次部署没有新增证书时失败）"

_setup_infra_responses "NONE" "yes" "" "no" "no"
# 覆盖：after 快照里没有新增证书
set_resp "elbv2__describe_listener_certificates__fake-listener-arn.2" "${_CERT_DEFAULT}
${_CERT_SEC}"
_make_deploy_env "$_CASE_DIR"

rc=0
output="$(PATH="$(_run_path)" \
  FAKE_LOG="$_CASE_LOG" FAKE_RESPONSES="$_CASE_RESPONSES" \
  DEPLOY_REPO_ROOT="$REPO_ROOT" POLL_INTERVAL=0 \
  DEPLOY_ENV_FILE="${_CASE_DIR}/deploy.local.env" \
  bash "${DEPLOY_DIR}/infra.sh" 2>&1)" || rc=$?

assert_exit "$rc" 1
assert_output_lacks "$output" "$_FAKE_SECRET"
assert_contains "$output" "aws elbv2 delete-rule"
assert_contains "$output" "先删 curryxu-blog-app 栈，再删 curryxu-blog-ci 栈（如果有），最后删 curryxu-blog-base 栈"

end_case

# ================================================================
# 用例 16a–16h：部署前后整体对比默认动作与规则
# ================================================================

# 用当前用例的响应跑 infra.sh，结果放 output / rc
_run_infra() {
  _make_deploy_env "$_CASE_DIR"
  rc=0
  output="$(PATH="$(_run_path)" \
    FAKE_LOG="$_CASE_LOG" FAKE_RESPONSES="$_CASE_RESPONSES" \
    DEPLOY_REPO_ROOT="$REPO_ROOT" POLL_INTERVAL=0 \
    DEPLOY_ENV_FILE="${_CASE_DIR}/deploy.local.env" \
    bash "${DEPLOY_DIR}/infra.sh" 2>&1)" || rc=$?
}

# 让某个响应以非 0 退出（内容不变）。_fail_call <响应键>
_fail_call() {
  printf '254' > "${_CASE_RESPONSES}/$1.rc"
}

_assert_rejected() {
  assert_exit "$rc" 1
  assert_called cloudformation deploy
  assert_contains "$output" "aws elbv2 delete-rule"
  assert_output_lacks "$output" "$_FAKE_SECRET"
  assert_output_lacks "$output" "$_NEW_FAKE_SECRET"
}

# _case_after_rules <用例名> <部署后的规则列表>
_case_after_rules() {
  begin_case "$1"
  _setup_infra_responses "NONE" "yes" "" "no" "no"
  set_resp "elbv2__describe_rules__fake-listener-arn.3" "$2"
  _run_infra
  _assert_rejected
  end_case
}

_case_after_rules "接入共用负载均衡不影响「我的秘书」/ 已有配置被改动时部署失败且不泄露条件值（条件值）" \
  "$(_rule_blog fake-blog-rule-arn; printf '\n'; _rule_110 "$_NEW_FAKE_SECRET" fake-secretary-tg-arn; printf '\n'; _rule_default)"
_case_after_rules "接入共用负载均衡不影响「我的秘书」/ 已有配置被改动时部署失败且不泄露条件值（规则动作）" \
  "$(_rule_blog fake-blog-rule-arn; printf '\n'; _rule_110 "$_FAKE_SECRET" CHANGED-tg-arn; printf '\n'; _rule_default)"
_case_after_rules "接入共用负载均衡不影响「我的秘书」/ 已有配置被改动时部署失败且不泄露条件值（少了一条规则）" \
  "$(_rule_blog fake-blog-rule-arn; printf '\n'; _rule_default)"
# 规则已经没有了：回退提示不能再叫人删它，要说怎么补回来
begin_case "接入共用负载均衡不影响「我的秘书」/ 接入后监听器的默认转发与已有配置不变（缺博客规则时失败并说明怎么恢复）"
_setup_infra_responses "CREATE_COMPLETE" "yes" "" "no" "no"
set_resp "elbv2__describe_rules__fake-listener-arn.2" "$(_rules_without_blog)"
set_resp "elbv2__describe_rules__fake-listener-arn.3" "$(_rules_without_blog)"
_run_infra
assert_exit "$rc" 1
assert_contains "$output" "找不到博客的规则"
assert_contains "$output" "删除顺序"
assert_contains "$output" "deploy/deploy.sh all"
assert_output_lacks "$output" "delete-rule"
assert_output_lacks "$output" "$_FAKE_SECRET"
end_case

# 规则只是返回顺序不同
begin_case "接入共用负载均衡不影响「我的秘书」/ 接入后监听器的默认转发与已有配置不变（规则返回顺序变了时成功）"
_setup_infra_responses "CREATE_COMPLETE" "yes" "" "no" "no"
set_resp "elbv2__describe_rules__fake-listener-arn.3" "$(_rule_default; printf '\n'; _rule_110 "$_FAKE_SECRET" fake-secretary-tg-arn; printf '\n'; _rule_blog fake-blog-rule-arn)"
_run_infra
assert_exit "$rc" 0
end_case

# 部署后读不到 ListenerRuleArn（调用失败或 None）：只说核对没做成，不猜监听器的状态
# <博客栈状态>:<部署后读 ARN 是第几次 describe-stacks>
for _stack in NONE:3 CREATE_COMPLETE:5; do
  for _mode in 调用失败 None; do
    begin_case "接入共用负载均衡不影响「我的秘书」/ 接入后监听器的默认转发与已有配置不变（部署后读不到 ListenerRuleArn：${_mode}，博客栈 ${_stack%:*}）"
    _setup_infra_responses "${_stack%:*}" "yes" "" "no" "no"
    _resp="cloudformation__describe_stacks__curryxu-blog-base.${_stack#*:}"
    if [ "$_mode" = "None" ]; then
      set_resp "$_resp" "None"
    else
      _fail_call "$_resp"
    fi
    _run_infra
    assert_exit "$rc" 1
    assert_called cloudformation deploy
    assert_contains "$output" "读不到栈 curryxu-blog-base 的输出 ListenerRuleArn"
    assert_contains "$output" "重新运行"
    for _no in delete-rule delete-stack 删除顺序 "deploy.sh all" 与部署前不同 找不到博客的规则 "$_FAKE_SECRET"; do
      assert_output_lacks "$output" "$_no"
    done
    end_case
  done
done

# 证书张数不变但换掉了一张已有证书
for _blog in NONE CREATE_COMPLETE; do
  begin_case "接入共用负载均衡不影响「我的秘书」/ 接入后监听器的默认转发与已有配置不变（证书被换掉而张数不变时失败，博客栈 ${_blog}）"
  _setup_infra_responses "$_blog" "yes" "" "no" "no"
  set_resp "elbv2__describe_listener_certificates__fake-listener-arn.2" "${_CERT_DEFAULT}
${_CERT_OTHER}
${_CERT_BLOG}"
  _run_infra
  _assert_rejected
  assert_contains "$output" "证书"
  end_case
done

begin_case "接入共用负载均衡不影响「我的秘书」/ 接入后监听器的默认转发与已有配置不变（博客规则 ARN 换了时成功）"
_setup_infra_responses "CREATE_COMPLETE" "yes" "" "no" "no"
set_resp "cloudformation__describe_stacks__curryxu-blog-base.5" "fake-blog-rule-arn-2"
set_resp "elbv2__describe_rules__fake-listener-arn.3" "$(_rules_with_blog fake-blog-rule-arn-2)"
_run_infra
assert_exit "$rc" 0
assert_output_lacks "$output" "$_FAKE_SECRET"
end_case

# 快照里任一调用失败：响应内容与正常时相同，只有退出码非 0，确保靠退出码发现。
for _key in describe_listeners__fake-listener-arn.3 \
  describe_listener_certificates__fake-listener-arn.2 \
  describe_rules__fake-listener-arn.3; do
  begin_case "接入共用负载均衡不影响「我的秘书」/ 接入后监听器的默认转发与已有配置不变（部署后快照调用失败 ${_key%%__*}）"
  _setup_infra_responses "NONE" "yes" "" "no" "no"
  _fail_call "elbv2__${_key}"
  _run_infra
  _assert_rejected
  end_case
done

for _key in describe_listeners__fake-listener-arn.2 \
  describe_listener_certificates__fake-listener-arn.1 \
  describe_rules__fake-listener-arn.2; do
  begin_case "接入共用负载均衡不影响「我的秘书」/ 接入后监听器的默认转发与已有配置不变（部署前快照调用失败时不部署 ${_key%%__*}）"
  _setup_infra_responses "NONE" "yes" "" "no" "no"
  _fail_call "elbv2__${_key}"
  _run_infra
  assert_exit "$rc" 1
  assert_not_called cloudformation deploy
  assert_output_lacks "$output" "$_FAKE_SECRET"
  end_case
done

# ================================================================
# 用例 17：共用栈缺输出时停止且不部署
# ================================================================
begin_case "共用栈缺输出时停止且不部署"

_setup_infra_responses "NONE" "yes" "" "no" "no"
set_resp "cloudformation__describe_stacks__mysecretary-base.3" "None"
_make_deploy_env "$_CASE_DIR"

rc=0
output="$(PATH="$(_run_path)" \
  FAKE_LOG="$_CASE_LOG" FAKE_RESPONSES="$_CASE_RESPONSES" \
  DEPLOY_REPO_ROOT="$REPO_ROOT" POLL_INTERVAL=0 \
  DEPLOY_ENV_FILE="${_CASE_DIR}/deploy.local.env" \
  bash "${DEPLOY_DIR}/infra.sh" 2>&1)" || rc=$?

assert_exit "$rc" 1
assert_contains "$output" "AlbSecurityGroupId"
assert_not_called cloudformation deploy

end_case

# ================================================================
# 用例 17b：读不到任一数据库共用输出时停止且不部署
# ================================================================
for _missing in 6:DbEndpoint 7:BlogDbSecretArn 8:DbSecurityGroupId; do
  begin_case "后端只经校验证书的加密连接访问线上数据库 / 读不到共用输出 ${_missing#*:} 时停止且不部署"
  _setup_infra_responses "NONE" "yes" "" "no" "no"
  set_resp "cloudformation__describe_stacks__mysecretary-base.${_missing%:*}" "None"
  _run_infra
  assert_exit "$rc" 1
  assert_contains "$output" "的输出 ${_missing#*:}"
  assert_not_called cloudformation deploy
  end_case
done

# ================================================================
# 用例 18：成本分配标签未激活 → 提示含激活/Project，以 CreateBudget=false 部署
# ================================================================
begin_case "成本分配标签未激活时提示含激活和Project且以CreateBudget=false部署"

_setup_infra_responses "NONE" "no" "" "no" "no"
_make_deploy_env "$_CASE_DIR"

rc=0
output="$(PATH="$(_run_path)" \
  FAKE_LOG="$_CASE_LOG" FAKE_RESPONSES="$_CASE_RESPONSES" \
  DEPLOY_REPO_ROOT="$REPO_ROOT" POLL_INTERVAL=0 \
  DEPLOY_ENV_FILE="${_CASE_DIR}/deploy.local.env" \
  bash "${DEPLOY_DIR}/infra.sh" 2>&1)" || rc=$?

assert_exit "$rc" 0
assert_contains "$output" "激活"
assert_contains "$output" "Project"
assert_called cloudformation deploy "CreateBudget=false"

end_case

# ================================================================
# 用例 19：成本分配标签已激活 → 以 CreateBudget=true 部署
# ================================================================
begin_case "成本分配标签已激活时以 CreateBudget=true 部署"

_setup_infra_responses "NONE" "yes" "" "no" "no"
_make_deploy_env "$_CASE_DIR"

rc=0
PATH="$(_run_path)" \
  FAKE_LOG="$_CASE_LOG" FAKE_RESPONSES="$_CASE_RESPONSES" \
  DEPLOY_REPO_ROOT="$REPO_ROOT" POLL_INTERVAL=0 \
  DEPLOY_ENV_FILE="${_CASE_DIR}/deploy.local.env" \
  bash "${DEPLOY_DIR}/infra.sh" >/dev/null 2>&1 || rc=$?

assert_exit "$rc" 0
assert_called cloudformation deploy "CreateBudget=true"

end_case

# ================================================================
# 用例 20：已有栈时 ListenerRulePriority 沿用现值
# ================================================================
begin_case "已有栈时 ListenerRulePriority 沿用现值"

_setup_infra_responses "CREATE_COMPLETE" "yes" "" "no" "no"
_make_deploy_env "$_CASE_DIR"

rc=0
PATH="$(_run_path)" \
  FAKE_LOG="$_CASE_LOG" FAKE_RESPONSES="$_CASE_RESPONSES" \
  DEPLOY_REPO_ROOT="$REPO_ROOT" POLL_INTERVAL=0 \
  DEPLOY_ENV_FILE="${_CASE_DIR}/deploy.local.env" \
  bash "${DEPLOY_DIR}/infra.sh" >/dev/null 2>&1 || rc=$?

assert_exit "$rc" 0
# 已有栈时读取现值 150，部署时应用该值
assert_called cloudformation deploy "ListenerRulePriority=150"

end_case

# ================================================================
# 用例 21：栈处于 ROLLBACK_COMPLETE 时先 delete-stack 再部署
# ================================================================
begin_case "栈处于 ROLLBACK_COMPLETE 时先 delete-stack 再部署"

_setup_infra_responses "ROLLBACK_COMPLETE" "yes" "" "no" "no"
_make_deploy_env "$_CASE_DIR"

rc=0
PATH="$(_run_path)" \
  FAKE_LOG="$_CASE_LOG" FAKE_RESPONSES="$_CASE_RESPONSES" \
  DEPLOY_REPO_ROOT="$REPO_ROOT" POLL_INTERVAL=0 \
  DEPLOY_ENV_FILE="${_CASE_DIR}/deploy.local.env" \
  bash "${DEPLOY_DIR}/infra.sh" >/dev/null 2>&1 || rc=$?

assert_exit "$rc" 0
assert_order \
  "cloudformation delete-stack" \
  "cloudformation deploy"

end_case

# ================================================================
# 用例 22：DELETE_FAILED 时非 0
# ================================================================
begin_case "DELETE_FAILED 时非 0"

_setup_infra_responses "DELETE_FAILED" "yes" "" "no" "no"
_make_deploy_env "$_CASE_DIR"

rc=0
PATH="$(_run_path)" \
  FAKE_LOG="$_CASE_LOG" FAKE_RESPONSES="$_CASE_RESPONSES" \
  DEPLOY_REPO_ROOT="$REPO_ROOT" POLL_INTERVAL=0 \
  DEPLOY_ENV_FILE="${_CASE_DIR}/deploy.local.env" \
  bash "${DEPLOY_DIR}/infra.sh" >/dev/null 2>&1 || rc=$?

assert_exit "$rc" 1
assert_not_called cloudformation deploy

end_case

# ================================================================
# 用例 23：账号与 EXPECTED_ACCOUNT_ID 不符时非 0 且没有变更类调用
# ================================================================
begin_case "账号与 EXPECTED_ACCOUNT_ID 不符时非 0 且没有变更类调用"

set_resp "sts__get_caller_identity" "111111111111"
printf 'BUDGET_EMAIL=test@example.com\nEXPECTED_ACCOUNT_ID=222222222222\n' \
  > "${_CASE_DIR}/deploy.local.env"

rc=0
PATH="$(_run_path)" \
  FAKE_LOG="$_CASE_LOG" FAKE_RESPONSES="$_CASE_RESPONSES" \
  DEPLOY_REPO_ROOT="$REPO_ROOT" POLL_INTERVAL=0 \
  DEPLOY_ENV_FILE="${_CASE_DIR}/deploy.local.env" \
  bash "${DEPLOY_DIR}/infra.sh" >/dev/null 2>&1 || rc=$?

assert_exit "$rc" 1
assert_not_called cloudformation deploy
assert_not_called cloudformation delete-stack

end_case

# ================================================================
# 用例 24：BudgetEmail 缺失时非 0
# ================================================================
begin_case "BudgetEmail 缺失时非 0"

set_resp "sts__get_caller_identity" "111111111111"
printf '# no BUDGET_EMAIL\n' > "${_CASE_DIR}/deploy.local.env"

rc=0
PATH="$(_run_path)" \
  FAKE_LOG="$_CASE_LOG" FAKE_RESPONSES="$_CASE_RESPONSES" \
  DEPLOY_REPO_ROOT="$REPO_ROOT" POLL_INTERVAL=0 \
  DEPLOY_ENV_FILE="${_CASE_DIR}/deploy.local.env" \
  bash "${DEPLOY_DIR}/infra.sh" >/dev/null 2>&1 || rc=$?

assert_exit "$rc" 1

end_case

# ================================================================
# 用例 25：.gitignore 命中 deploy/auth-service-key.local 与 deploy/deploy.local.env
# ================================================================
begin_case ".gitignore 命中 deploy/auth-service-key.local 与 deploy/deploy.local.env"

rc1=0
git -C "$REPO_ROOT" check-ignore -q -- "deploy/auth-service-key.local" 2>/dev/null || rc1=$?
assert_exit "$rc1" 0

rc2=0
git -C "$REPO_ROOT" check-ignore -q -- "deploy/deploy.local.env" 2>/dev/null || rc2=$?
assert_exit "$rc2" 0

end_case

# ================================================================
# 辅助：创建最小 git 仓库（用于 compute_image_tag 的脏工作区测试）
# 返回：在 $1 目录里初始化 git，创建 apps/web/index.ts 并提交
# ================================================================
_make_git_repo() {
  local dir="$1"
  mkdir -p "${dir}/apps/web" "${dir}/docs"
  git -C "$dir" init -q
  git -C "$dir" config user.email "test@test.local"
  git -C "$dir" config user.name "Test"
  printf 'export default function Home() { return <main/>; }\n' \
    > "${dir}/apps/web/index.ts"
  git -C "$dir" add .
  git -C "$dir" commit -q -m "init"
}

# ----------------------------------------------------------------
# release / rollback / restart / status 公用响应设置辅助
# ----------------------------------------------------------------

_IMAGE_MISSING="An error occurred (ImageNotFoundException) when calling the DescribeImages operation"
_ECR_PREFIX="111111111111.dkr.ecr.ap-southeast-1.amazonaws.com"
_MIGRATE_TD="arn:aws:ecs:ap-southeast-1:111111111111:task-definition/curryxu-blog-migrate:1"
_MIGRATE_TASK="arn:aws:ecs:ap-southeast-1:111111111111:task/mysecretary/fake-task-id"

# release.sh 读 base 栈的 13 次 describe-stacks。
# $1: 第一次是这个用例里对 base 栈的第几次 describe-stacks
_set_release_base_outputs() {
  local n="$1" value
  for value in CREATE_COMPLETE mysecretary "subnet-aaa111,subnet-bbb222" \
    "${_ECR_PREFIX}/curryxu-blog-web" fake-execution-role-arn sg-fake-task \
    "${_ECR_PREFIX}/curryxu-blog-api" /ecs/curryxu-blog/api fake-db-host fake-db-secret-arn \
    fake-media-bucket fake-task-role-arn None; do
    set_resp "cloudformation__describe_stacks__curryxu-blog-base.${n}" "$value"
    n=$((n + 1))
  done
}

# 迁移栈首次创建、迁移任务以 0 退出
_set_migration_ok() {
  set_resp "cloudformation__describe_stacks__curryxu-blog-migrate.1" \
    "Stack with id curryxu-blog-migrate does not exist" "1"
  set_resp "cloudformation__describe_stacks__curryxu-blog-migrate.2" "$_MIGRATE_TD"
  set_resp "cloudformation__deploy" ""
  set_resp "ecs__run_task" "${_MIGRATE_TASK}	None"
  set_resp "ecs__wait__mysecretary" ""
  set_resp "ecs__describe_tasks" "0	Essential container in task exited"
}

# 设置 release.sh 完整 happy-path 响应
# $1: image_found (yes=镜像已存在/跳过构建; no=需要构建)
# $2: deploy_fails (yes=cfn deploy 失败; no=成功)
# $3: wait_fails   (yes=ecs wait 失败;    no=成功)
# $4: sha (镜像标签，用于 cfn deploy 参数断言)
_setup_release_responses() {
  local image_found="${1:-no}"
  local deploy_fails="${2:-no}"
  local wait_fails="${3:-no}"
  local _sha="${4:-deadbeef}"

  set_resp "sts__get_caller_identity" "111111111111"

  _set_release_base_outputs 1

  if [ "$image_found" = "yes" ]; then
    set_resp "ecr__describe_images__curryxu-blog-web" ""
    set_resp "ecr__describe_images__curryxu-blog-api" ""
  else
    set_resp "ecr__describe_images__curryxu-blog-web" "$_IMAGE_MISSING" "1"
    set_resp "ecr__describe_images__curryxu-blog-api" "$_IMAGE_MISSING" "1"
    set_resp "ecr__get_login_password" "mypassword"
  fi

  _set_migration_ok

  # app 栈 prepare_stack → NONE
  set_resp "cloudformation__describe_stacks__curryxu-blog-app.1" \
    "Stack with id curryxu-blog-app does not exist" "1"

  if [ "$deploy_fails" = "yes" ]; then
    # 迁移栈照常成功，只让应用栈的 deploy 失败
    set_resp "cloudformation__deploy__curryxu-blog-app" "Error deploying stack" "1"
    # report_failed_rollout: stack_status(app) + ecs describe-services
    set_resp "cloudformation__describe_stacks__curryxu-blog-app.2" "UPDATE_ROLLBACK_COMPLETE"
    set_resp "ecs__describe_services__mysecretary.1" ""
    return 0
  fi

  if [ "$wait_fails" = "yes" ]; then
    # 第 1 次 wait 是等迁移任务停止，第 2 次才是等服务稳定
    set_resp "ecs__wait__mysecretary.1" ""
    set_resp "ecs__wait__mysecretary.2" "" "1"
    set_resp "cloudformation__describe_stacks__curryxu-blog-app.2" "UPDATE_ROLLBACK_COMPLETE"
    set_resp "ecs__describe_services__mysecretary.1" ""
    return 0
  fi
  set_resp "ecs__wait__mysecretary" ""

  local td_arn="arn:aws:ecs:ap-southeast-1:111111111111:task-definition/curryxu-blog-web:1"
  # app 栈 stack_output WebTaskDefinitionArn
  set_resp "cloudformation__describe_stacks__curryxu-blog-app.2" "$td_arn"

  # service_on_release (while check) + service_on_release (post-loop check)
  set_resp "ecs__describe_services__mysecretary.1" "PRIMARY	COMPLETED	${td_arn}"
  set_resp "ecs__describe_services__mysecretary.2" "PRIMARY	COMPLETED	${td_arn}"
  # final log running/desired
  set_resp "ecs__describe_services__mysecretary.3" "1	1"
}

# 设置 rollback.sh 响应
# $1: tag_exists (yes/no)，站点镜像是否在仓库里
# $2: 回滚目标标签
# $3: 后端情况 (yes=后端镜像在; missing=后端仓库没有这个标签; norepo=基础栈还没有后端仓库输出)
_setup_rollback_responses() {
  local tag_exists="${1:-yes}"
  local _tag="${2:-prev-sha1}"
  local api="${3:-yes}"

  set_resp "sts__get_caller_identity" "111111111111"

  # app stack_status (ready)
  set_resp "cloudformation__describe_stacks__curryxu-blog-app.1" "CREATE_COMPLETE"
  # base stack_output WebRepositoryUri
  set_resp "cloudformation__describe_stacks__curryxu-blog-base.1" \
    "111111111111.dkr.ecr.ap-southeast-1.amazonaws.com/curryxu-blog-web"
  # base stack_output ApiRepositoryUri, ApiLogGroupName, DbHost, DbSecretArn, MediaBucketName, TaskRoleArn
  if [ "$api" = "norepo" ]; then
    set_resp "cloudformation__describe_stacks__curryxu-blog-base.2" "None"
  else
    local n=2 value
    for value in "${_ECR_PREFIX}/curryxu-blog-api" /ecs/curryxu-blog/api fake-db-host fake-db-secret-arn \
      fake-media-bucket fake-task-role-arn; do
      set_resp "cloudformation__describe_stacks__curryxu-blog-base.${n}" "$value"
      n=$((n + 1))
    done
    if [ "$api" = "missing" ]; then
      set_resp "ecr__describe_images__curryxu-blog-api" "$_IMAGE_MISSING" "1"
    else
      set_resp "ecr__describe_images__curryxu-blog-api" ""
    fi
  fi

  # 最后读 AuthorParameterArn：带后端时是第 8 次，否则是第 3 次
  local author_call=8
  if [ "$api" != "yes" ]; then author_call=3; fi
  set_resp "cloudformation__describe_stacks__curryxu-blog-base.${author_call}" "None"

  if [ "$tag_exists" = "yes" ]; then
    set_resp "ecr__describe_images__curryxu-blog-web" ""  # rc=0 = exists
    # stack_parameter × 5：ClusterName, SubnetIds, WebDesiredCount, WebCpu, WebMemory
    set_resp "cloudformation__describe_stacks__curryxu-blog-app.2" "mysecretary"
    set_resp "cloudformation__describe_stacks__curryxu-blog-app.3" "subnet-aaa111,subnet-bbb222"
    # 线上现值故意取与模板默认值不同的数，证明回滚沿用的是现有栈而不是模板
    set_resp "cloudformation__describe_stacks__curryxu-blog-app.4" "3"
    set_resp "cloudformation__describe_stacks__curryxu-blog-app.5" "512"
    set_resp "cloudformation__describe_stacks__curryxu-blog-app.6" "2048"
    set_resp "cloudformation__deploy" ""
    set_resp "ecs__wait__mysecretary" ""
  else
    set_resp "ecr__describe_images__curryxu-blog-web" \
      "An error occurred (ImageNotFoundException) when calling the DescribeImages operation" "1"
  fi
}

# 设置 restart.sh 响应
# $1: deployment_changes (yes=部署 ID 变化/成功; no=未变/被回滚)
_setup_restart_responses() {
  local deployment_changes="${1:-yes}"

  set_resp "sts__get_caller_identity" "111111111111"

  # app stack_status (ready)
  set_resp "cloudformation__describe_stacks__curryxu-blog-app.1" "CREATE_COMPLETE"

  local td_arn="arn:aws:ecs:ap-southeast-1:111111111111:task-definition/curryxu-blog-web:1"
  # primary_deployment_id (before)
  set_resp "ecs__describe_services__mysecretary.1" "ecs-svc/deploy-aaa-before"
  # update-service
  set_resp "ecs__update_service__mysecretary" ""
  # ecs wait
  set_resp "ecs__wait__mysecretary" ""

  if [ "$deployment_changes" = "yes" ]; then
    # primary_deployment_id (after) - different = success
    set_resp "ecs__describe_services__mysecretary.2" "ecs-svc/deploy-bbb-after"
    # describe-services for task definition + service_on_release
    set_resp "ecs__describe_services__mysecretary.3" "$td_arn"
    set_resp "ecs__describe_services__mysecretary.4" "PRIMARY	COMPLETED	${td_arn}"
    # final log running/desired
    set_resp "ecs__describe_services__mysecretary.5" "1	1"
  else
    # primary_deployment_id (after) - same = failure (被回滚)
    set_resp "ecs__describe_services__mysecretary.2" "ecs-svc/deploy-aaa-before"
    # report_failed_rollout: stack_status + ecs describe-services events
    set_resp "cloudformation__describe_stacks__curryxu-blog-app.2" "UPDATE_ROLLBACK_COMPLETE"
    set_resp "ecs__describe_services__mysecretary.3" ""
  fi
}

# 设置 status.sh 响应

# ================================================================
# 用例 26：发布时新版本通过健康检查才接收流量，失败时保持旧版本 / 发布成功
# ================================================================
begin_case "发布时新版本通过健康检查才接收流量，失败时保持旧版本 / 发布成功"

git_dir="${_CASE_DIR}/repo"
_make_git_repo "$git_dir"
_sha="$(git -C "$git_dir" rev-parse --short=8 HEAD)"

_setup_release_responses "no" "no" "no" "$_sha"
_make_deploy_env "$_CASE_DIR"

rc=0
output="$(PATH="$(_run_path)" \
  FAKE_LOG="$_CASE_LOG" FAKE_RESPONSES="$_CASE_RESPONSES" \
  DEPLOY_REPO_ROOT="$git_dir" POLL_INTERVAL=0 \
  DEPLOY_ENV_FILE="${_CASE_DIR}/deploy.local.env" \
  bash "${DEPLOY_DIR}/release.sh" 2>&1)" || rc=$?

assert_exit "$rc" 0
# 顺序：ecr describe-images → docker build → docker push → cloudformation deploy → ecs wait
assert_line_order \
  "^aws ecr describe-images" \
  "^docker build" \
  "^docker push" \
  "^aws cloudformation deploy" \
  "^aws ecs wait"
# cfn deploy 带正确参数
assert_called cloudformation deploy "WebImageTag=${_sha}"
assert_called cloudformation deploy "ClusterName=mysecretary"
assert_called cloudformation deploy "SubnetIds=subnet-aaa111,subnet-bbb222"
assert_called cloudformation deploy "WebDesiredCount=1"
# 开关总是显式传模板默认值，不沿用栈里的旧值
assert_called cloudformation deploy " AuthorProfilesEnabled=true"
assert_called cloudformation deploy " OpenWritingEnabled=true"

end_case

# ================================================================
# 用例 27：发布时新版本通过健康检查才接收流量，失败时保持旧版本 / 镜像构建失败时不改线上
# ================================================================
begin_case "发布时新版本通过健康检查才接收流量，失败时保持旧版本 / 镜像构建失败时不改线上"

git_dir="${_CASE_DIR}/repo"
_make_git_repo "$git_dir"

_setup_release_responses "no" "no" "no"
# 覆盖：让 docker build 失败
printf '1' > "${_CASE_RESPONSES}/docker__build.rc"
_make_deploy_env "$_CASE_DIR"

rc=0
PATH="$(_run_path)" \
  FAKE_LOG="$_CASE_LOG" FAKE_RESPONSES="$_CASE_RESPONSES" \
  DEPLOY_REPO_ROOT="$git_dir" POLL_INTERVAL=0 \
  DEPLOY_ENV_FILE="${_CASE_DIR}/deploy.local.env" \
  bash "${DEPLOY_DIR}/release.sh" >/dev/null 2>&1 || rc=$?

assert_exit "$rc" 1
assert_not_called cloudformation deploy

end_case

# ================================================================
# 用例 28：发布时新版本通过健康检查才接收流量，失败时保持旧版本 / 新版本起不来时自动保持旧版本
# ================================================================
begin_case "发布时新版本通过健康检查才接收流量，失败时保持旧版本 / 新版本起不来时自动保持旧版本"

git_dir="${_CASE_DIR}/repo"
_make_git_repo "$git_dir"

_setup_release_responses "no" "no" "yes"  # wait_fails=yes
_make_deploy_env "$_CASE_DIR"

rc=0
output="$(PATH="$(_run_path)" \
  FAKE_LOG="$_CASE_LOG" FAKE_RESPONSES="$_CASE_RESPONSES" \
  DEPLOY_REPO_ROOT="$git_dir" POLL_INTERVAL=0 \
  DEPLOY_ENV_FILE="${_CASE_DIR}/deploy.local.env" \
  bash "${DEPLOY_DIR}/release.sh" 2>&1)" || rc=$?

assert_exit "$rc" 1
# report_failed_rollout: 应调用 ecs describe-services
assert_called ecs describe-services
assert_contains "$output" "aws logs tail /ecs/curryxu-blog/web"
assert_contains "$output" "aws logs tail /ecs/curryxu-blog/api"

end_case

# ================================================================
# 用例 28a：发布时新版本通过健康检查才接收流量，失败时保持旧版本 / 新版本起不来时自动保持旧版本（栈更新失败）
# ================================================================
begin_case "发布时新版本通过健康检查才接收流量，失败时保持旧版本 / 新版本起不来时自动保持旧版本（栈更新失败）"

git_dir="${_CASE_DIR}/repo"
_make_git_repo "$git_dir"

_setup_release_responses "no" "yes" "no"   # deploy_fails=yes
_make_deploy_env "$_CASE_DIR"

rc=0
output="$(PATH="$(_run_path)" \
  FAKE_LOG="$_CASE_LOG" FAKE_RESPONSES="$_CASE_RESPONSES" \
  DEPLOY_REPO_ROOT="$git_dir" POLL_INTERVAL=0 \
  RELEASE_SETTLE_SECONDS=0 RELEASE_SETTLE_INTERVAL=0 \
  DEPLOY_ENV_FILE="${_CASE_DIR}/deploy.local.env" \
  bash "${DEPLOY_DIR}/release.sh" 2>&1)" || rc=$?

assert_exit "$rc" 1
# report_failed_rollout 应打印 ECS 事件标题
assert_contains "$output" "ECS 最近的事件"
# 栈部署失败时不应调用 ecs wait services-stable
assert_not_called ecs "wait services-stable"

end_case

# ================================================================
# 用例 28b：发布时新版本通过健康检查才接收流量，失败时保持旧版本 / 新版本起不来时自动保持旧版本（主部署不是这次的任务定义）
# ================================================================
begin_case "发布时新版本通过健康检查才接收流量，失败时保持旧版本 / 新版本起不来时自动保持旧版本（主部署不是这次的任务定义）"

git_dir="${_CASE_DIR}/repo"
_make_git_repo "$git_dir"

set_resp "sts__get_caller_identity" "111111111111"
_set_release_base_outputs 1
_set_migration_ok
# 镜像已存在，跳过构建
set_resp "ecr__describe_images__curryxu-blog-web" ""
set_resp "ecr__describe_images__curryxu-blog-api" ""
# app 栈不存在 → prepare_stack 允许首次创建
set_resp "cloudformation__describe_stacks__curryxu-blog-app.1" \
  "Stack with id curryxu-blog-app does not exist" "1"
set_resp "cloudformation__deploy" ""
set_resp "ecs__wait__mysecretary" ""

td_arn28b="arn:aws:ecs:ap-southeast-1:111111111111:task-definition/curryxu-blog-web:5"
wrong_td28b="arn:aws:ecs:ap-southeast-1:111111111111:task-definition/curryxu-blog-web:4"
# stack_output WebTaskDefinitionArn → 本次发布的任务定义
set_resp "cloudformation__describe_stacks__curryxu-blog-app.2" "$td_arn28b"
# service_on_release while check → PRIMARY COMPLETED 旧版本（不是本次） → false
set_resp "ecs__describe_services__mysecretary.1" "PRIMARY	COMPLETED	${wrong_td28b}"
# service_rollout_in_progress while check → 无 IN_PROGRESS → false → 循环立即退出
set_resp "ecs__describe_services__mysecretary.2" "PRIMARY	COMPLETED	${wrong_td28b}"
# service_on_release post-loop → 仍然是旧版本 → false → report_failed_rollout + die
set_resp "ecs__describe_services__mysecretary.3" "PRIMARY	COMPLETED	${wrong_td28b}"
# report_failed_rollout: stack_status(app)
set_resp "cloudformation__describe_stacks__curryxu-blog-app.3" "UPDATE_ROLLBACK_COMPLETE"
# report_failed_rollout: ecs describe-services events（|| true 忽略错误）
set_resp "ecs__describe_services__mysecretary.4" ""

_make_deploy_env "$_CASE_DIR"

rc=0
output="$(PATH="$(_run_path)" \
  FAKE_LOG="$_CASE_LOG" FAKE_RESPONSES="$_CASE_RESPONSES" \
  DEPLOY_REPO_ROOT="$git_dir" POLL_INTERVAL=0 \
  RELEASE_SETTLE_SECONDS=0 RELEASE_SETTLE_INTERVAL=0 \
  DEPLOY_ENV_FILE="${_CASE_DIR}/deploy.local.env" \
  bash "${DEPLOY_DIR}/release.sh" 2>&1)" || rc=$?

assert_exit "$rc" 1
assert_contains "$output" "回滚"
# ecs wait 应被调用（成功路径）
assert_called ecs wait

end_case

# ================================================================
# 用例 29：（支撑）同一标签重复发布
# ================================================================
begin_case "（支撑）同一标签重复发布"

git_dir="${_CASE_DIR}/repo"
_make_git_repo "$git_dir"
_sha="$(git -C "$git_dir" rev-parse --short=8 HEAD)"

_setup_release_responses "yes" "no" "no" "$_sha"
_make_deploy_env "$_CASE_DIR"

rc=0
PATH="$(_run_path)" \
  FAKE_LOG="$_CASE_LOG" FAKE_RESPONSES="$_CASE_RESPONSES" \
  DEPLOY_REPO_ROOT="$git_dir" POLL_INTERVAL=0 \
  DEPLOY_ENV_FILE="${_CASE_DIR}/deploy.local.env" \
  bash "${DEPLOY_DIR}/release.sh" >/dev/null 2>&1 || rc=$?

assert_exit "$rc" 0
assert_docker_not_called build
assert_docker_not_called push
# 栈无变化（no-fail-on-empty-changeset）仍 deploy 被调用（cfn 自己判断没有变化）
assert_called cloudformation deploy

end_case

# ================================================================
# 用例 29b：（支撑）release / 显式传入规格参数且不再传认证参数（改模板默认值再发布能生效）
# aws cloudformation deploy 更新已有栈时会沿用栈里的旧值，所以必须显式传；
# 复制一份 deploy/ 并改副本里的 app.yaml 默认值，证明「改默认值再发布」真的生效。
# ================================================================
begin_case "（支撑）release / 显式传入规格参数且不再传认证参数（改模板默认值再发布能生效）"

git_dir="${_CASE_DIR}/repo"
_make_git_repo "$git_dir"
_deploy_copy="${_CASE_DIR}/deploy-copy"
cp -R "$DEPLOY_DIR" "$_deploy_copy"
_set_template_default "${_deploy_copy}/cfn/app.yaml" WebMemory 2048

_setup_release_responses "yes" "no" "no"
_make_deploy_env "$_CASE_DIR"

rc=0
PATH="$(_run_path)" \
  FAKE_LOG="$_CASE_LOG" FAKE_RESPONSES="$_CASE_RESPONSES" \
  DEPLOY_REPO_ROOT="$git_dir" POLL_INTERVAL=0 \
  DEPLOY_ENV_FILE="${_CASE_DIR}/deploy.local.env" \
  bash "${_deploy_copy}/release.sh" >/dev/null 2>&1 || rc=$?

assert_exit "$rc" 0
assert_called cloudformation deploy "WebCpu=256"
assert_called cloudformation deploy "WebMemory=2048"
assert_not_called secretsmanager describe-secret
assert_no_auth_params

end_case

# ================================================================
# 用例 29b2：作者资料功能开关 / 改模板默认值就传新值
# ================================================================
begin_case "作者资料功能开关__改了模板默认值，发布时带上"

git_dir="${_CASE_DIR}/repo"
_make_git_repo "$git_dir"
_deploy_copy="${_CASE_DIR}/deploy-copy"
cp -R "$DEPLOY_DIR" "$_deploy_copy"
_set_template_default "${_deploy_copy}/cfn/app.yaml" AuthorProfilesEnabled false

_setup_release_responses "yes" "no" "no"
_make_deploy_env "$_CASE_DIR"

rc=0
PATH="$(_run_path)" \
  FAKE_LOG="$_CASE_LOG" FAKE_RESPONSES="$_CASE_RESPONSES" \
  DEPLOY_REPO_ROOT="$git_dir" POLL_INTERVAL=0 \
  DEPLOY_ENV_FILE="${_CASE_DIR}/deploy.local.env" \
  bash "${_deploy_copy}/release.sh" >/dev/null 2>&1 || rc=$?

assert_exit "$rc" 0
assert_called cloudformation deploy " AuthorProfilesEnabled=false"

end_case

# ================================================================
# 用例 29b3：开放写作开关 / 改模板默认值就传新值（关掉就是这样关）
# ================================================================
begin_case "开放写作开关__改了模板默认值，发布时带上"

git_dir="${_CASE_DIR}/repo"
_make_git_repo "$git_dir"
_deploy_copy="${_CASE_DIR}/deploy-copy"
cp -R "$DEPLOY_DIR" "$_deploy_copy"
_set_template_default "${_deploy_copy}/cfn/app.yaml" OpenWritingEnabled false

_setup_release_responses "yes" "no" "no"
_make_deploy_env "$_CASE_DIR"

rc=0
PATH="$(_run_path)" \
  FAKE_LOG="$_CASE_LOG" FAKE_RESPONSES="$_CASE_RESPONSES" \
  DEPLOY_REPO_ROOT="$git_dir" POLL_INTERVAL=0 \
  DEPLOY_ENV_FILE="${_CASE_DIR}/deploy.local.env" \
  bash "${_deploy_copy}/release.sh" >/dev/null 2>&1 || rc=$?

assert_exit "$rc" 0
assert_called cloudformation deploy " OpenWritingEnabled=false"

end_case

# ================================================================
# 用例 29c：（支撑）release / 模板里读不到参数默认值时停止，不部署
# ================================================================
begin_case "（支撑）release / 模板里读不到参数默认值时停止且不部署"

git_dir="${_CASE_DIR}/repo"
_make_git_repo "$git_dir"
_deploy_copy="${_CASE_DIR}/deploy-copy"
cp -R "$DEPLOY_DIR" "$_deploy_copy"
_drop_template_default "${_deploy_copy}/cfn/app.yaml" WebMemory

_setup_release_responses "yes" "no" "no"
_make_deploy_env "$_CASE_DIR"

rc=0
output="$(PATH="$(_run_path)" \
  FAKE_LOG="$_CASE_LOG" FAKE_RESPONSES="$_CASE_RESPONSES" \
  DEPLOY_REPO_ROOT="$git_dir" POLL_INTERVAL=0 \
  DEPLOY_ENV_FILE="${_CASE_DIR}/deploy.local.env" \
  bash "${_deploy_copy}/release.sh" 2>&1)" || rc=$?

assert_exit "$rc" 1
assert_contains "$output" "WebMemory"
assert_not_called cloudformation deploy

end_case

# ================================================================
# 用例 30a：（支撑）脏工作区标签 / 改动只在 docs/ 时标签不变
# ================================================================
begin_case "（支撑）脏工作区标签 / 改动只在 docs/ 时标签不变"

git_dir="${_CASE_DIR}/repo"
_make_git_repo "$git_dir"
_sha="$(git -C "$git_dir" rev-parse --short=8 HEAD)"
# 只在 docs/ 下新增文件，不 commit（dirty，但不在镜像路径）
printf 'doc\n' > "${git_dir}/docs/note.md"

_setup_release_responses "yes" "no" "no" "$_sha"
_make_deploy_env "$_CASE_DIR"

rc=0
PATH="$(_run_path)" \
  FAKE_LOG="$_CASE_LOG" FAKE_RESPONSES="$_CASE_RESPONSES" \
  DEPLOY_REPO_ROOT="$git_dir" POLL_INTERVAL=0 \
  DEPLOY_ENV_FILE="${_CASE_DIR}/deploy.local.env" \
  bash "${DEPLOY_DIR}/release.sh" >/dev/null 2>&1 || rc=$?

assert_exit "$rc" 0
# 标签应为干净的 sha，不带 -dirty
assert_called cloudformation deploy "WebImageTag=${_sha}"

end_case

# ================================================================
# 用例 30b：（支撑）脏工作区标签 / apps/web 有改动时带 -dirty-<哈希>
# ================================================================
begin_case "（支撑）脏工作区标签 / apps/web 有改动时带 -dirty-<哈希>"

git_dir="${_CASE_DIR}/repo"
_make_git_repo "$git_dir"
_sha="$(git -C "$git_dir" rev-parse --short=8 HEAD)"
# 修改 apps/web 文件，不 commit（会让标签带 dirty 后缀）
printf 'changed\n' >> "${git_dir}/apps/web/index.ts"

# 不知道具体 dirty hash，所以只设 ecr__describe_images 返回"不存在"
set_resp "sts__get_caller_identity" "111111111111"
_set_release_base_outputs 1
_set_migration_ok
set_resp "ecr__describe_images__curryxu-blog-web" "$_IMAGE_MISSING" "1"
set_resp "ecr__describe_images__curryxu-blog-api" "$_IMAGE_MISSING" "1"
set_resp "ecr__get_login_password" "mypassword"
set_resp "cloudformation__describe_stacks__curryxu-blog-app.1" \
  "Stack with id curryxu-blog-app does not exist" "1"
set_resp "cloudformation__deploy" ""
td_arn2="arn:aws:ecs:ap-southeast-1:111111111111:task-definition/curryxu-blog-web:1"
set_resp "ecs__wait__mysecretary" ""
set_resp "cloudformation__describe_stacks__curryxu-blog-app.2" "$td_arn2"
set_resp "ecs__describe_services__mysecretary.1" "PRIMARY	COMPLETED	${td_arn2}"
set_resp "ecs__describe_services__mysecretary.2" "PRIMARY	COMPLETED	${td_arn2}"
set_resp "ecs__describe_services__mysecretary.3" "1	1"
_make_deploy_env "$_CASE_DIR"

rc=0
_output2="$(PATH="$(_run_path)" \
  FAKE_LOG="$_CASE_LOG" FAKE_RESPONSES="$_CASE_RESPONSES" \
  DEPLOY_REPO_ROOT="$git_dir" POLL_INTERVAL=0 \
  DEPLOY_ENV_FILE="${_CASE_DIR}/deploy.local.env" \
  bash "${DEPLOY_DIR}/release.sh" 2>&1)" || rc=$?

assert_exit "$rc" 0
# cfn deploy 被调用且 WebImageTag 含 -dirty-
if ! grep "^aws cloudformation deploy" "$_CASE_LOG" | grep -q "WebImageTag=${_sha}-dirty-"; then
  _fail "assert: cfn deploy 未使用 dirty 标签（期望含 ${_sha}-dirty-），实际调用：$(grep 'cloudformation deploy' "$_CASE_LOG" || true)"
fi

end_case

# ================================================================
# 用例 30c：（支撑）脏工作区标签 / 只改 apps/api 时带 -dirty-<哈希>
# ================================================================
begin_case "（支撑）脏工作区标签 / 只改 apps/api 时带 -dirty-<哈希>"

git_dir="${_CASE_DIR}/repo"
_make_git_repo "$git_dir"
mkdir -p "${git_dir}/apps/api"
printf 'app = None\n' > "${git_dir}/apps/api/main.py"
git -C "$git_dir" add apps/api
git -C "$git_dir" commit -q -m "api"
_sha="$(git -C "$git_dir" rev-parse --short=8 HEAD)"
printf 'changed\n' >> "${git_dir}/apps/api/main.py"

_setup_release_responses "no" "no" "no" "$_sha"
_make_deploy_env "$_CASE_DIR"

rc=0
PATH="$(_run_path)" \
  FAKE_LOG="$_CASE_LOG" FAKE_RESPONSES="$_CASE_RESPONSES" \
  DEPLOY_REPO_ROOT="$git_dir" POLL_INTERVAL=0 \
  DEPLOY_ENV_FILE="${_CASE_DIR}/deploy.local.env" \
  bash "${DEPLOY_DIR}/release.sh" >/dev/null 2>&1 || rc=$?

assert_exit "$rc" 0
assert_called cloudformation deploy "WebImageTag=${_sha}-dirty-"

end_case

# ================================================================
# 用例 31：可回滚到仓库中保留的任一版本 / 回滚到上一个版本
# ================================================================
# 跑 rollback.sh <标签>，结果放 output / rc
_run_rollback() {
  rc=0
  output="$(PATH="$(_run_path)" \
    FAKE_LOG="$_CASE_LOG" FAKE_RESPONSES="$_CASE_RESPONSES" \
    DEPLOY_REPO_ROOT="$REPO_ROOT" POLL_INTERVAL=0 \
    DEPLOY_ENV_FILE="${_CASE_DIR}/deploy.local.env" \
    bash "${DEPLOY_DIR}/rollback.sh" "$1" 2>&1)" || rc=$?
}

begin_case "可回滚到仓库中保留的任一版本__回滚到上一个版本"

_setup_rollback_responses "yes" "prev-sha1"
_make_deploy_env "$_CASE_DIR"
_run_rollback "prev-sha1"

assert_exit "$rc" 0
# 只有一次 cfn deploy，带正确 WebImageTag，没有 docker build，没有迁移
assert_called cloudformation deploy "WebImageTag=prev-sha1"
for _p31 in "ApiImageTag=prev-sha1" \
  "ApiRepositoryUri=${_ECR_PREFIX}/curryxu-blog-api" "ApiLogGroupName=/ecs/curryxu-blog/api" \
  "DbHost=fake-db-host" "DbSecretArn=fake-db-secret-arn" \
  "MediaBucketName=fake-media-bucket" "TaskRoleArn=fake-task-role-arn"; do
  assert_called cloudformation deploy " ${_p31}"
done
# 其余参数显式沿用现有栈的值（回滚只换镜像）
assert_called cloudformation deploy "ClusterName=mysecretary"
assert_called cloudformation deploy "SubnetIds=subnet-aaa111,subnet-bbb222"
assert_called cloudformation deploy "WebDesiredCount=3"
assert_called cloudformation deploy "WebCpu=512"
assert_called cloudformation deploy "WebMemory=2048"
# 回滚不传功能开关：cloudformation deploy 对没传的参数沿用现有栈的值
# 所以回滚不会关掉开关，也不受模板新默认值影响
if grep "^aws cloudformation deploy" "$_CASE_LOG" | grep -q "AuthorProfilesEnabled="; then
  _fail "回滚不应改动功能开关"
fi
if grep "^aws cloudformation deploy" "$_CASE_LOG" | grep -q "OpenWritingEnabled="; then
  _fail "开放写作开关：回滚应沿用现有栈的值，不应传参数"
fi
assert_output_lacks "$output" "这个版本没有后端"
assert_no_auth_params
assert_docker_not_called build
assert_docker_not_called push
assert_not_called ecs run-task

end_case

# 目标版本只跑站点：退出 0、显式传空的 ApiImageTag（不传的话栈会沿用旧值）、给出警告
_assert_web_only_rollback() {
  assert_exit "$rc" 0
  assert_called cloudformation deploy "WebImageTag=prev-sha1"
  assert_called cloudformation deploy "WebMemory=2048"
  if ! grep "^aws cloudformation deploy" "$_CASE_LOG" | grep -Eq ' ApiImageTag=( |$)'; then
    _fail "cfn deploy 没有传空的 ApiImageTag"
  fi
  # 只运行站点时不带任务角色：两个值都显式传空，不沿用栈里的旧值
  local _empty
  for _empty in MediaBucketName TaskRoleArn; do
    if ! grep "^aws cloudformation deploy" "$_CASE_LOG" | grep -Eq " ${_empty}=( |\$)"; then
      _fail "cfn deploy 没有传空的 ${_empty}"
    fi
  done
  assert_contains "$output" "警告.*这个版本没有后端"
  assert_docker_not_called build
  assert_docker_not_called push
  assert_not_called ecs run-task
}

begin_case "可回滚到仓库中保留的任一版本__回滚到接入后端之前的版本"
_setup_rollback_responses "yes" "prev-sha1" "missing"
_make_deploy_env "$_CASE_DIR"
_run_rollback "prev-sha1"
_assert_web_only_rollback
assert_called ecr describe-images "curryxu-blog-api --image-ids imageTag=prev-sha1"
end_case

begin_case "可回滚到仓库中保留的任一版本__回滚到接入后端之前的版本（还没有后端仓库）"
_setup_rollback_responses "yes" "prev-sha1" "norepo"
_make_deploy_env "$_CASE_DIR"
_run_rollback "prev-sha1"
_assert_web_only_rollback
assert_not_called ecr "describe-images --repository-name curryxu-blog-api"
end_case

# 基础栈第 3~7 次 describe-stacks 依次是带后端回滚要读的五个输出
for _missing31 in 3:ApiLogGroupName 4:DbHost 5:DbSecretArn 6:MediaBucketName 7:TaskRoleArn; do
  begin_case "可回滚到仓库中保留的任一版本__回滚到上一个版本（基础栈输出 ${_missing31#*:} 缺失时不改线上）"
  _setup_rollback_responses "yes" "prev-sha1"
  set_resp "cloudformation__describe_stacks__curryxu-blog-base.${_missing31%:*}" "None"
  _make_deploy_env "$_CASE_DIR"
  _run_rollback "prev-sha1"
  assert_exit "$rc" 1
  assert_contains "$output" "输出 ${_missing31#*:}"
  assert_contains "$output" "deploy/deploy.sh infra"
  assert_not_called cloudformation deploy
  end_case
done

# ================================================================
# 用例 32：可回滚到仓库中保留的任一版本 / 目标版本不存在
# ================================================================
begin_case "可回滚到仓库中保留的任一版本 / 目标版本不存在"

_setup_rollback_responses "no" "ghost-tag"
_make_deploy_env "$_CASE_DIR"

rc=0
PATH="$(_run_path)" \
  FAKE_LOG="$_CASE_LOG" FAKE_RESPONSES="$_CASE_RESPONSES" \
  DEPLOY_REPO_ROOT="$REPO_ROOT" POLL_INTERVAL=0 \
  DEPLOY_ENV_FILE="${_CASE_DIR}/deploy.local.env" \
  bash "${DEPLOY_DIR}/rollback.sh" "ghost-tag" >/dev/null 2>&1 || rc=$?

assert_exit "$rc" 1
assert_not_called cloudformation deploy

end_case

# ================================================================
# 用例 33：（支撑）restart / 主部署编号没变时判定为被回滚而非 0
# ================================================================
begin_case "（支撑）restart / 主部署编号没变时判定为被回滚而非 0"

_setup_restart_responses "no"
_make_deploy_env "$_CASE_DIR"

rc=0
PATH="$(_run_path)" \
  FAKE_LOG="$_CASE_LOG" FAKE_RESPONSES="$_CASE_RESPONSES" \
  DEPLOY_REPO_ROOT="$REPO_ROOT" POLL_INTERVAL=0 \
  DEPLOY_ENV_FILE="${_CASE_DIR}/deploy.local.env" \
  bash "${DEPLOY_DIR}/restart.sh" >/dev/null 2>&1 || rc=$?

assert_exit "$rc" 1
assert_called ecs update-service "--force-new-deployment"

end_case

# ================================================================
# 用例 34：接入共用负载均衡不影响「我的秘书」/ status
# ================================================================
begin_case "接入共用负载均衡不影响「我的秘书」/ 接入后监听器的默认转发与已有配置不变（status）"

_setup_status_responses
_make_deploy_env "$_CASE_DIR"

rc=0
output="$(PATH="$(_run_path)" \
  FAKE_LOG="$_CASE_LOG" FAKE_RESPONSES="$_CASE_RESPONSES" \
  DEPLOY_REPO_ROOT="$REPO_ROOT" POLL_INTERVAL=0 \
  DEPLOY_ENV_FILE="${_CASE_DIR}/deploy.local.env" \
  bash "${DEPLOY_DIR}/status.sh" 2>&1)" || rc=$?

assert_exit "$rc" 0
assert_contains "$output" "default=forward:fake-secretary-tg-arn certs=2 rules=3"
assert_output_lacks "$output" "$_FAKE_SECRET"

end_case

# ================================================================
# 辅助：设置一套健康的 smoke 响应文件（fake curl 专用目录）
# _setup_smoke_responses <curl_dir> [healthz_status] [hsts_value] [login_status] [home_body] [readyz_status]
# ================================================================
_setup_smoke_responses() {
  local _cdir="$1"
  local _healthz_status="${2:-200}"
  local _hsts_val="${3:-max-age=31536000}"
  local _login_status="${4:-404}"
  local _home_body="${5:-<a href=\"https://curryxu.com/account\">账号</a>}"
  local _readyz_status="${6:-200}"
  mkdir -p "$_cdir"

  # 1. healthz（DNS 探测 + healthz 检查共用同一响应文件）
  printf '%s\nCache-Control: no-store\n' "$_healthz_status" \
    > "${_cdir}/https__blog_curryxu_com_healthz"

  # 2. home（/ → 200；hsts 与 account-link 检查也用这个响应）
  printf '200\nStrict-Transport-Security: %s\n\n%s\n' "$_hsts_val" "$_home_body" \
    > "${_cdir}/https__blog_curryxu_com_"

  # 3. http-redirect（HTTP /healthz?from=smoke → 301）
  printf '301\nLocation: https://blog.curryxu.com/healthz?from=smoke\n' \
    > "${_cdir}/http__blog_curryxu_com_healthz_from_smoke"

  # 4. login-gone（/login → 404）
  printf '%s\n' "$_login_status" > "${_cdir}/https__blog_curryxu_com_login"

  # 5. api-readyz（/api/readyz → 200）
  printf '%s\n' "$_readyz_status" > "${_cdir}/https__blog_curryxu_com_api_readyz"
}

# ================================================================
# 用例 35：（支撑）deploy.sh all / 顺序是 infra → release → status → smoke
# ================================================================
begin_case "（支撑）deploy.sh all / 顺序是 infra → release → status → smoke"

git_dir="${_CASE_DIR}/repo"
_make_git_repo "$git_dir"
_sha35="$(git -C "$git_dir" rev-parse --short=8 HEAD)"

# --- infra.sh 响应（已有栈 = CREATE_COMPLETE）
_setup_infra_responses "CREATE_COMPLETE" "yes" "" "no" "no"

# --- release.sh 额外响应（base 栈已有 5 次 describe-stacks，接下来用 .6~.18）
_set_release_base_outputs 6
_set_migration_ok
set_resp "ecr__describe_images__curryxu-blog-api" "$_IMAGE_MISSING" "1"

set_resp "ecr__describe_images__curryxu-blog-web" \
  "An error occurred (ImageNotFoundException) when calling the DescribeImages operation" "1"
set_resp "ecr__get_login_password" "mypassword"

set_resp "cloudformation__describe_stacks__curryxu-blog-app.1" \
  "Stack with id curryxu-blog-app does not exist" "1"

td_arn35="arn:aws:ecs:ap-southeast-1:111111111111:task-definition/curryxu-blog-web:1"
set_resp "ecs__wait__mysecretary" ""
set_resp "cloudformation__describe_stacks__curryxu-blog-app.2" "$td_arn35"
set_resp "ecs__describe_services__mysecretary.1" "PRIMARY	COMPLETED	${td_arn35}"
set_resp "ecs__describe_services__mysecretary.2" "PRIMARY	COMPLETED	${td_arn35}"
set_resp "ecs__describe_services__mysecretary.3" "1	1"

# --- status.sh 额外响应
set_resp "cloudformation__describe_stacks__curryxu-blog-base.19" "CREATE_COMPLETE"
set_resp "cloudformation__describe_stacks__curryxu-blog-app.3" "CREATE_COMPLETE"
set_resp "cloudformation__describe_stacks__curryxu-blog-ci.1" \
  "Stack with id curryxu-blog-ci does not exist" "1"
set_resp "cloudformation__describe_stacks__curryxu-blog-app.4" "sha-abc123"
set_resp "ecs__describe_services__mysecretary.4" "1	1"

# lookup_shared_alb for status（mysecretary-base 还需要 5 次 describe-stacks，接 .9~.13）
# 以及 describe-load-balancers 的 .3、.4（infra.sh 用了 .1、.2）
set_resp "elbv2__describe_load_balancers__fake-alb-arn.3" \
  "alb.example.com	ALBZONEID123	vpc-abc123	fake-alb-arn	mysecretary-alb"
set_resp "elbv2__describe_load_balancers__fake-alb-arn.4" "subnet-aaa111	subnet-bbb222"
set_resp "cloudformation__describe_stacks__mysecretary-base.9" "CREATE_COMPLETE"
set_resp "cloudformation__describe_stacks__mysecretary-base.10" "fake-listener-arn"
set_resp "cloudformation__describe_stacks__mysecretary-base.11" "fake-alb-sg-id"
set_resp "cloudformation__describe_stacks__mysecretary-base.12" "mysecretary"
set_resp "cloudformation__describe_stacks__mysecretary-base.13" "fake-alert-topic-arn"

set_resp "elbv2__describe_listeners__fake-listener-arn.4" "fake-alb-arn"
set_resp "elbv2__describe_listeners__fake-listener-arn.5" "forward	fake-secretary-tg-arn"
set_resp "elbv2__describe_listener_certificates__fake-listener-arn.3" "2"
set_resp "elbv2__describe_rules__fake-listener-arn.4" "3"

_make_deploy_env "$_CASE_DIR"

# --- smoke 响应（健康的站点）
_case35_curl_dir="${_CASE_DIR}/curl35"
_setup_smoke_responses "$_case35_curl_dir"

rc=0
PATH="$(_run_path)" \
  FAKE_LOG="$_CASE_LOG" FAKE_RESPONSES="$_CASE_RESPONSES" \
  FAKE_CURL_DIR="$_case35_curl_dir" \
  DEPLOY_REPO_ROOT="$git_dir" POLL_INTERVAL=0 \
  DEPLOY_ENV_FILE="${_CASE_DIR}/deploy.local.env" \
  bash "${DEPLOY_DIR}/deploy.sh" all >/dev/null 2>&1 || rc=$?

assert_exit "$rc" 0
# 顺序：infra（lookup_shared_alb）→ release（ecr describe-images）→ release/status（ecs describe-services）
assert_line_order \
  "^aws cloudformation describe-stacks --stack-name mysecretary-base" \
  "^aws ecr describe-images" \
  "^aws ecs describe-services"
# smoke 在 status 之后运行（curl 出现在日志里）
if ! grep -q '^curl ' "$_CASE_LOG" 2>/dev/null; then
  _fail "smoke.sh 没有运行（日志里没有 curl 记录）"
fi
# status（ecs describe-services）必须先于 smoke（curl）
_ecs_line="$(grep -n '^aws ecs describe-services' "$_CASE_LOG" 2>/dev/null | tail -1 | cut -d: -f1)"
_curl_line="$(grep -n '^curl ' "$_CASE_LOG" 2>/dev/null | head -1 | cut -d: -f1)"
if [ -n "$_ecs_line" ] && [ -n "$_curl_line" ]; then
  if [ "$_curl_line" -le "$_ecs_line" ]; then
    _fail "smoke 应在 status 之后运行（curl 第 ${_curl_line} 行，ecs 第 ${_ecs_line} 行）"
  fi
fi

end_case

# ================================================================
# 用例 36：发布后自动冒烟检查 / 全部检查通过
# ================================================================
begin_case "发布后自动冒烟检查 / 全部检查通过"

_curl_dir36="${_CASE_DIR}/curl"
_setup_smoke_responses "$_curl_dir36"

rc=0
output="$(PATH="$(_run_path)" \
  FAKE_LOG="$_CASE_LOG" FAKE_CURL_DIR="$_curl_dir36" \
  bash "${DEPLOY_DIR}/smoke.sh" 2>&1)" || rc=$?

assert_exit "$rc" 0
_pass_count="$(printf '%s\n' "$output" | grep -c '^通过 ' || true)"
_fail_count="$(printf '%s\n' "$output" | grep -c '^失败 ' || true)"
if [ "$_pass_count" -ne 7 ]; then
  _fail "期望 7 项通过，实际 ${_pass_count}；输出：${output}"
fi
if [ "$_fail_count" -ne 0 ]; then
  _fail "期望 0 项失败，实际 ${_fail_count}；输出：${output}"
fi

end_case

# ================================================================
# 用例 37：发布后自动冒烟检查 / 某项检查失败
# ================================================================
begin_case "发布后自动冒烟检查 / 某项检查失败"

_curl_dir37="${_CASE_DIR}/curl"
_setup_smoke_responses "$_curl_dir37" "503"

rc=0
output="$(PATH="$(_run_path)" \
  FAKE_LOG="$_CASE_LOG" FAKE_CURL_DIR="$_curl_dir37" \
  bash "${DEPLOY_DIR}/smoke.sh" 2>&1)" || rc=$?

if [ "$rc" -eq 0 ]; then
  _fail "healthz=503 时 smoke 应以非 0 退出，实际退出码 0；输出：${output}"
fi
assert_contains "$output" "healthz"
assert_contains "$output" "503"
# 其余 6 项仍应报告
_pass_count37="$(printf '%s\n' "$output" | grep -c '^通过 ' || true)"
if [ "$_pass_count37" -ne 6 ]; then
  _fail "期望其余 6 项通过，实际 ${_pass_count37}；输出：${output}"
fi

end_case

# ================================================================
# 用例 37a：发布后自动冒烟检查 / 后端未就绪时冒烟失败
# ================================================================
begin_case "发布后自动冒烟检查__后端未就绪时冒烟失败"

_curl_dir37a="${_CASE_DIR}/curl"
_setup_smoke_responses "$_curl_dir37a" "200" "max-age=31536000" "404" "" "503"

rc=0
output="$(PATH="$(_run_path)" \
  FAKE_LOG="$_CASE_LOG" FAKE_CURL_DIR="$_curl_dir37a" \
  bash "${DEPLOY_DIR}/smoke.sh" 2>&1)" || rc=$?

if [ "$rc" -eq 0 ]; then
  _fail "/api/readyz=503 时 smoke 应以非 0 退出，实际退出码 0；输出：${output}"
fi
assert_contains "$output" "失败 api-readyz：HTTP 503"
_pass_count37a="$(printf '%s\n' "$output" | grep -c '^通过 ' || true)"
if [ "$_pass_count37a" -ne 6 ]; then
  _fail "期望其余 6 项通过，实际 ${_pass_count37a}；输出：${output}"
fi

end_case

# ================================================================
# 用例 38：发布后自动冒烟检查 / 域名尚未解析时重试
# ================================================================
begin_case "发布后自动冒烟检查 / 域名尚未解析时重试"

_curl_dir38="${_CASE_DIR}/curl"
mkdir -p "$_curl_dir38"
# 只有 .rc 文件（exit 6 = DNS 失败），无响应文件
printf '6' > "${_curl_dir38}/https__blog_curryxu_com_healthz.rc"

rc=0
output="$(PATH="$(_run_path)" \
  FAKE_LOG="$_CASE_LOG" FAKE_CURL_DIR="$_curl_dir38" \
  SMOKE_RETRY_INTERVAL=0 SMOKE_RETRY_MAX_SECONDS=2 \
  bash "${DEPLOY_DIR}/smoke.sh" 2>&1)" || rc=$?

if [ "$rc" -eq 0 ]; then
  _fail "DNS 失败时 smoke 应以非 0 退出，实际退出码 0；输出：${output}"
fi
assert_contains "$output" "dns"
assert_contains "$output" "域名解析失败"
# curl 应被调用不止一次（有重试）
_curl_calls38="$(grep -c '^curl ' "$_CASE_LOG" || true)"
if [ "$_curl_calls38" -le 1 ]; then
  _fail "期望 curl 被调用多次（有重试），实际 ${_curl_calls38} 次"
fi

end_case

# ================================================================
# 用例 39：（支撑）hsts / 响应头含 includeSubDomains 时判失败
# ================================================================
begin_case "（支撑）hsts / 响应头含 includeSubDomains 时判失败"

_curl_dir39="${_CASE_DIR}/curl"
_setup_smoke_responses "$_curl_dir39" "200" "max-age=31536000; includeSubDomains"

rc=0
output="$(PATH="$(_run_path)" \
  FAKE_LOG="$_CASE_LOG" FAKE_CURL_DIR="$_curl_dir39" \
  bash "${DEPLOY_DIR}/smoke.sh" 2>&1)" || rc=$?

if [ "$rc" -eq 0 ]; then
  _fail "includeSubDomains 时 smoke 应以非 0 退出，实际退出码 0"
fi
assert_contains "$output" "hsts"
assert_contains "$output" "includeSubDomains"

end_case

# ================================================================
# 用例 39b：（支撑）hsts / 响应头含 preload 时判失败
# ================================================================
begin_case "（支撑）hsts / 响应头含 preload 时判失败"

_curl_dir39b="${_CASE_DIR}/curl"
_setup_smoke_responses "$_curl_dir39b" "200" "max-age=31536000; preload"

rc=0
output="$(PATH="$(_run_path)" \
  FAKE_LOG="$_CASE_LOG" FAKE_CURL_DIR="$_curl_dir39b" \
  bash "${DEPLOY_DIR}/smoke.sh" 2>&1)" || rc=$?

if [ "$rc" -eq 0 ]; then
  _fail "preload 时 smoke 应以非 0 退出，实际退出码 0"
fi
assert_contains "$output" "hsts"
assert_contains "$output" "preload"

end_case

# ================================================================
# 用例 39c：（支撑）hsts / max-age 低于 31536000 时判失败
# ================================================================
begin_case "（支撑）hsts / max-age 低于 31536000 时判失败"

_curl_dir39c="${_CASE_DIR}/curl"
_setup_smoke_responses "$_curl_dir39c" "200" "max-age=86400"

rc=0
output="$(PATH="$(_run_path)" \
  FAKE_LOG="$_CASE_LOG" FAKE_CURL_DIR="$_curl_dir39c" \
  bash "${DEPLOY_DIR}/smoke.sh" 2>&1)" || rc=$?

if [ "$rc" -eq 0 ]; then
  _fail "max-age=86400 时 smoke 应以非 0 退出，实际退出码 0"
fi
assert_contains "$output" "hsts"
assert_contains "$output" "86400"

end_case

# ================================================================
# 用例 40：account-link / 首页没有账号链接时判失败
# ================================================================
begin_case "account-link / 首页没有账号链接时判失败"

_curl_dir40="${_CASE_DIR}/curl"
_setup_smoke_responses "$_curl_dir40" "200" "max-age=31536000" "404" "<p>首页</p>"

rc=0
output="$(PATH="$(_run_path)" \
  FAKE_LOG="$_CASE_LOG" FAKE_CURL_DIR="$_curl_dir40" \
  bash "${DEPLOY_DIR}/smoke.sh" 2>&1)" || rc=$?

if [ "$rc" -eq 0 ]; then
  _fail "首页没有账号链接时 smoke 应以非 0 退出，实际退出码 0；输出：${output}"
fi
assert_contains "$output" "失败 account-link"

end_case

# ================================================================
# 用例 41：login-gone / 登录页仍返回 200 时判失败
# ================================================================
begin_case "login-gone / 登录页仍返回 200 时判失败"

_curl_dir41="${_CASE_DIR}/curl"
_setup_smoke_responses "$_curl_dir41" "200" "max-age=31536000" "200"

rc=0
output="$(PATH="$(_run_path)" \
  FAKE_LOG="$_CASE_LOG" FAKE_CURL_DIR="$_curl_dir41" \
  bash "${DEPLOY_DIR}/smoke.sh" 2>&1)" || rc=$?

if [ "$rc" -eq 0 ]; then
  _fail "/login 返回 200 时 smoke 应以非 0 退出，实际退出码 0；输出：${output}"
fi
assert_contains "$output" "失败 login-gone"

end_case

# ================================================================
# 用例 41a：account-link / 首页正文很大时仍通过
# 链接在前、后面接 ≥ 200 KB 正文：钉住 pipefail 下不因 grep 提前退出而误报。
# ================================================================
begin_case "account-link / 首页正文很大时仍通过"

_curl_dir41a="${_CASE_DIR}/curl"
_body41a="$(printf '<a href="https://curryxu.com/account">账号</a>\n'
  awk 'BEGIN { for (i = 0; i < 3000; i++) printf "<p>%096d</p>\n", i }')"
_setup_smoke_responses "$_curl_dir41a" "200" "max-age=31536000" "404" "$_body41a"

rc=0
output="$(PATH="$(_run_path)" \
  FAKE_LOG="$_CASE_LOG" FAKE_CURL_DIR="$_curl_dir41a" \
  bash "${DEPLOY_DIR}/smoke.sh" 2>&1)" || rc=$?

assert_exit "$rc" 0
assert_contains "$output" "通过 account-link"

end_case

# ================================================================
# 用例 42：（支撑）http-redirect / 非 301 时判失败
# ================================================================
begin_case "（支撑）http-redirect / 非 301 时判失败"

_curl_dir42="${_CASE_DIR}/curl"
_setup_smoke_responses "$_curl_dir42"
# 覆盖 http-redirect 响应为 302
printf '302\nLocation: https://blog.curryxu.com/healthz?from=smoke\n' \
  > "${_curl_dir42}/http__blog_curryxu_com_healthz_from_smoke"

rc=0
output="$(PATH="$(_run_path)" \
  FAKE_LOG="$_CASE_LOG" FAKE_CURL_DIR="$_curl_dir42" \
  bash "${DEPLOY_DIR}/smoke.sh" 2>&1)" || rc=$?

if [ "$rc" -eq 0 ]; then
  _fail "HTTP 302 时 smoke 应以非 0 退出，实际退出码 0"
fi
assert_contains "$output" "http-redirect"
assert_contains "$output" "301"

end_case

# ================================================================
# 用例 42a：发布后自动冒烟检查 / 明文重定向的地址带默认端口 443 时仍通过
# 共用 ALB 的 80 监听器会把 :443 显式写进 Location，与不带端口的地址是同一个地址。
# ================================================================
begin_case "发布后自动冒烟检查 / 明文重定向的地址带默认端口 443 时仍通过"

_curl_dir42a="${_CASE_DIR}/curl"
_setup_smoke_responses "$_curl_dir42a"
printf '301\nLocation: %s\n' 'https://blog.curryxu.com:443/healthz?from=smoke' \
  > "${_curl_dir42a}/http__blog_curryxu_com_healthz_from_smoke"

rc=0
output="$(PATH="$(_run_path)" \
  FAKE_LOG="$_CASE_LOG" FAKE_CURL_DIR="$_curl_dir42a" \
  bash "${DEPLOY_DIR}/smoke.sh" 2>&1)" || rc=$?

assert_exit "$rc" 0
assert_contains "$output" "通过 http-redirect"
_pass_count42a="$(printf '%s\n' "$output" | grep -c '^通过 ' || true)"
_fail_count42a="$(printf '%s\n' "$output" | grep -c '^失败 ' || true)"
if [ "$_pass_count42a" -ne 7 ]; then
  _fail "期望 7 项通过，实际 ${_pass_count42a}；输出：${output}"
fi
if [ "$_fail_count42a" -ne 0 ]; then
  _fail "期望 0 项失败，实际 ${_fail_count42a}；输出：${output}"
fi

end_case

# ================================================================
# 用例 42b：发布后自动冒烟检查 / 明文重定向的地址与期望不一致时失败
# 只放宽 https 主机后紧跟的 :443，其余差异都必须仍然判失败。
# 前 5 个来自 spec 的场景；后 3 个钉住「只认主机后恰为 :443」的边界。
# ================================================================
begin_case "发布后自动冒烟检查 / 明文重定向的地址与期望不一致时失败"

_curl_dir42b="${_CASE_DIR}/curl"
_setup_smoke_responses "$_curl_dir42b"

for _loc42b in \
  'https://blog.curryxu.com:8443/healthz?from=smoke' \
  'https://other.curryxu.com/healthz?from=smoke' \
  'https://blog.curryxu.com/other?from=smoke' \
  'https://blog.curryxu.com/healthz?from=other' \
  'http://blog.curryxu.com:443/healthz?from=smoke' \
  'https://blog.curryxu.com:443/other?from=smoke' \
  'https://blog.curryxu.com/healthz?from=smoke:443' \
  ''; do
  printf '301\nLocation: %s\n' "$_loc42b" \
    > "${_curl_dir42b}/http__blog_curryxu_com_healthz_from_smoke"

  rc=0
  output="$(PATH="$(_run_path)" \
    FAKE_LOG="$_CASE_LOG" FAKE_CURL_DIR="$_curl_dir42b" \
    bash "${DEPLOY_DIR}/smoke.sh" 2>&1)" || rc=$?

  if [ "$rc" -eq 0 ]; then
    _fail "Location=「${_loc42b}」时 smoke 应以非 0 退出，实际退出码 0"
  fi
  if ! printf '%s\n' "$output" | grep -q '^失败 http-redirect'; then
    _fail "Location=「${_loc42b}」时输出缺少「失败 http-redirect」；输出：${output}"
  fi
  if ! printf '%s' "$output" | grep -qF -- "实际 ${_loc42b}）"; then
    _fail "Location=「${_loc42b}」时输出没有原样显示实际 Location；输出：${output}"
  fi
  _pass_count42b="$(printf '%s\n' "$output" | grep -c '^通过 ' || true)"
  if [ "$_pass_count42b" -ne 6 ]; then
    _fail "Location=「${_loc42b}」时期望其余 6 项通过，实际 ${_pass_count42b}；输出：${output}"
  fi
done

end_case

# ================================================================
# 用例 43：（支撑）home / TLS 错误（exit 60）不报为 DNS 失败
# ================================================================
begin_case "（支撑）home / TLS 错误（exit 60）不报为 DNS 失败"

_curl_dir43="${_CASE_DIR}/curl"
_setup_smoke_responses "$_curl_dir43"
# 覆盖 home 响应为 TLS 错误（exit 60）
rm -f "${_curl_dir43}/https__blog_curryxu_com_"
printf '60' > "${_curl_dir43}/https__blog_curryxu_com_.rc"

rc=0
output="$(PATH="$(_run_path)" \
  FAKE_LOG="$_CASE_LOG" FAKE_CURL_DIR="$_curl_dir43" \
  bash "${DEPLOY_DIR}/smoke.sh" 2>&1)" || rc=$?

if [ "$rc" -eq 0 ]; then
  _fail "TLS 错误时 smoke 应以非 0 退出，实际退出码 0"
fi
# 应报告 home 失败，不应报告 dns 失败
assert_contains "$output" "home"
assert_contains "$output" "60"
if printf '%s\n' "$output" | grep -q '^失败 dns'; then
  _fail "exit 60 被误报为 DNS 失败；输出：${output}"
fi

end_case

# ================================================================
# 用例 44：（支撑）deploy.sh all / SKIP_SMOKE=1 时跳过冒烟
# ================================================================
begin_case "（支撑）deploy.sh all / SKIP_SMOKE=1 时跳过冒烟"

git_dir44="${_CASE_DIR}/repo"
_make_git_repo "$git_dir44"

_setup_infra_responses "CREATE_COMPLETE" "yes" "" "no" "no"
_set_release_base_outputs 6
_set_migration_ok
set_resp "ecr__describe_images__curryxu-blog-api" "$_IMAGE_MISSING" "1"
set_resp "ecr__describe_images__curryxu-blog-web" \
  "An error occurred (ImageNotFoundException) when calling the DescribeImages operation" "1"
set_resp "ecr__get_login_password" "mypassword"
set_resp "cloudformation__describe_stacks__curryxu-blog-app.1" \
  "Stack with id curryxu-blog-app does not exist" "1"
_td_arn44="arn:aws:ecs:ap-southeast-1:111111111111:task-definition/curryxu-blog-web:1"
set_resp "ecs__wait__mysecretary" ""
set_resp "cloudformation__describe_stacks__curryxu-blog-app.2" "$_td_arn44"
set_resp "ecs__describe_services__mysecretary.1" "PRIMARY	COMPLETED	${_td_arn44}"
set_resp "ecs__describe_services__mysecretary.2" "PRIMARY	COMPLETED	${_td_arn44}"
set_resp "ecs__describe_services__mysecretary.3" "1	1"
set_resp "cloudformation__describe_stacks__curryxu-blog-base.19" "CREATE_COMPLETE"
set_resp "cloudformation__describe_stacks__curryxu-blog-app.3" "CREATE_COMPLETE"
set_resp "cloudformation__describe_stacks__curryxu-blog-ci.1" \
  "Stack with id curryxu-blog-ci does not exist" "1"
set_resp "cloudformation__describe_stacks__curryxu-blog-app.4" "sha-abc123"
set_resp "ecs__describe_services__mysecretary.4" "1	1"
set_resp "elbv2__describe_load_balancers__fake-alb-arn.3" \
  "alb.example.com	ALBZONEID123	vpc-abc123	fake-alb-arn	mysecretary-alb"
set_resp "elbv2__describe_load_balancers__fake-alb-arn.4" "subnet-aaa111	subnet-bbb222"
set_resp "cloudformation__describe_stacks__mysecretary-base.9" "CREATE_COMPLETE"
set_resp "cloudformation__describe_stacks__mysecretary-base.10" "fake-listener-arn"
set_resp "cloudformation__describe_stacks__mysecretary-base.11" "fake-alb-sg-id"
set_resp "cloudformation__describe_stacks__mysecretary-base.12" "mysecretary"
set_resp "cloudformation__describe_stacks__mysecretary-base.13" "fake-alert-topic-arn"
set_resp "elbv2__describe_listeners__fake-listener-arn.4" "fake-alb-arn"
set_resp "elbv2__describe_listeners__fake-listener-arn.5" "forward	fake-secretary-tg-arn"
set_resp "elbv2__describe_listener_certificates__fake-listener-arn.3" "2"
set_resp "elbv2__describe_rules__fake-listener-arn.4" "3"
_make_deploy_env "$_CASE_DIR"

rc=0
output="$(PATH="$(_run_path)" \
  FAKE_LOG="$_CASE_LOG" FAKE_RESPONSES="$_CASE_RESPONSES" \
  DEPLOY_REPO_ROOT="$git_dir44" POLL_INTERVAL=0 \
  DEPLOY_ENV_FILE="${_CASE_DIR}/deploy.local.env" \
  SKIP_SMOKE=1 \
  bash "${DEPLOY_DIR}/deploy.sh" all 2>&1)" || rc=$?

assert_exit "$rc" 0
# curl 不应被调用（smoke 被跳过）
if grep -q '^curl ' "$_CASE_LOG" 2>/dev/null; then
  _fail "SKIP_SMOKE=1 时 curl 不应被调用（smoke 被跳过）"
fi
assert_contains "$output" "跳过冒烟"

end_case

# ================================================================
# 用例 45：（支撑）deploy.sh all / 冒烟失败时整体以非 0 退出
# ================================================================
begin_case "（支撑）deploy.sh all / 冒烟失败时整体以非 0 退出"

git_dir45="${_CASE_DIR}/repo"
_make_git_repo "$git_dir45"

_setup_infra_responses "CREATE_COMPLETE" "yes" "" "no" "no"
_set_release_base_outputs 6
_set_migration_ok
set_resp "ecr__describe_images__curryxu-blog-api" "$_IMAGE_MISSING" "1"
set_resp "ecr__describe_images__curryxu-blog-web" \
  "An error occurred (ImageNotFoundException) when calling the DescribeImages operation" "1"
set_resp "ecr__get_login_password" "mypassword"
set_resp "cloudformation__describe_stacks__curryxu-blog-app.1" \
  "Stack with id curryxu-blog-app does not exist" "1"
_td_arn45="arn:aws:ecs:ap-southeast-1:111111111111:task-definition/curryxu-blog-web:1"
set_resp "ecs__wait__mysecretary" ""
set_resp "cloudformation__describe_stacks__curryxu-blog-app.2" "$_td_arn45"
set_resp "ecs__describe_services__mysecretary.1" "PRIMARY	COMPLETED	${_td_arn45}"
set_resp "ecs__describe_services__mysecretary.2" "PRIMARY	COMPLETED	${_td_arn45}"
set_resp "ecs__describe_services__mysecretary.3" "1	1"
set_resp "cloudformation__describe_stacks__curryxu-blog-base.19" "CREATE_COMPLETE"
set_resp "cloudformation__describe_stacks__curryxu-blog-app.3" "CREATE_COMPLETE"
set_resp "cloudformation__describe_stacks__curryxu-blog-ci.1" \
  "Stack with id curryxu-blog-ci does not exist" "1"
set_resp "cloudformation__describe_stacks__curryxu-blog-app.4" "sha-abc123"
set_resp "ecs__describe_services__mysecretary.4" "1	1"
set_resp "elbv2__describe_load_balancers__fake-alb-arn.3" \
  "alb.example.com	ALBZONEID123	vpc-abc123	fake-alb-arn	mysecretary-alb"
set_resp "elbv2__describe_load_balancers__fake-alb-arn.4" "subnet-aaa111	subnet-bbb222"
set_resp "cloudformation__describe_stacks__mysecretary-base.9" "CREATE_COMPLETE"
set_resp "cloudformation__describe_stacks__mysecretary-base.10" "fake-listener-arn"
set_resp "cloudformation__describe_stacks__mysecretary-base.11" "fake-alb-sg-id"
set_resp "cloudformation__describe_stacks__mysecretary-base.12" "mysecretary"
set_resp "cloudformation__describe_stacks__mysecretary-base.13" "fake-alert-topic-arn"
set_resp "elbv2__describe_listeners__fake-listener-arn.4" "fake-alb-arn"
set_resp "elbv2__describe_listeners__fake-listener-arn.5" "forward	fake-secretary-tg-arn"
set_resp "elbv2__describe_listener_certificates__fake-listener-arn.3" "2"
set_resp "elbv2__describe_rules__fake-listener-arn.4" "3"
_make_deploy_env "$_CASE_DIR"

# smoke 响应：healthz 返回 503（失败）
_curl_dir45="${_CASE_DIR}/curl"
_setup_smoke_responses "$_curl_dir45" "503"

rc=0
output="$(PATH="$(_run_path)" \
  FAKE_LOG="$_CASE_LOG" FAKE_RESPONSES="$_CASE_RESPONSES" \
  FAKE_CURL_DIR="$_curl_dir45" \
  DEPLOY_REPO_ROOT="$git_dir45" POLL_INTERVAL=0 \
  DEPLOY_ENV_FILE="${_CASE_DIR}/deploy.local.env" \
  bash "${DEPLOY_DIR}/deploy.sh" all 2>&1)" || rc=$?

if [ "$rc" -eq 0 ]; then
  _fail "冒烟失败时 deploy.sh all 应以非 0 退出，实际退出码 0；输出：${output}"
fi
assert_contains "$output" "冒烟检查失败"

end_case

# ================================================================
# 用例 46：CI 角色栈 / GitHubSubject 用带数字 ID 的不可变格式（与「我的秘书」一致）
# 不再查 oidc/customization：按名字的 sub 在仓库改名或转让后会漂移，所以只信数字 ID 格式。
# fake gh 是严格模式：没有给 oidc/customization 的响应文件，脚本若还去查就会以 99 失败。
# ================================================================
begin_case "CI 角色栈 / GitHubSubject 用带数字 ID 的不可变格式"

_gh_dir46="${_CASE_DIR}/gh"
mkdir -p "$_gh_dir46"
printf '{"owner":{"id":363370841},"id":1510359029}' \
  > "${_gh_dir46}/repos__CurryXuXiaoGang__blog"

set_resp "sts__get_caller_identity" "111111111111"
set_resp "iam__list_open_id_connect_providers" \
  "arn:aws:iam::111111111111:oidc-provider/token.actions.githubusercontent.com"
# prepare_stack：ci 栈不存在
set_resp "cloudformation__describe_stacks__curryxu-blog-ci.1" \
  "Stack with id curryxu-blog-ci does not exist" "1"
set_resp "cloudformation__deploy" ""
# stack_output RoleArn（第 2 次 describe-stacks）
set_resp "cloudformation__describe_stacks__curryxu-blog-ci.2" \
  "arn:aws:iam::111111111111:role/curryxu-blog-github-deploy"
_make_deploy_env "$_CASE_DIR"

rc=0
output="$(PATH="$(_run_path)" \
  FAKE_LOG="$_CASE_LOG" FAKE_RESPONSES="$_CASE_RESPONSES" \
  FAKE_GH_DIR="$_gh_dir46" \
  DEPLOY_REPO_ROOT="$REPO_ROOT" POLL_INTERVAL=0 \
  DEPLOY_ENV_FILE="${_CASE_DIR}/deploy.local.env" \
  bash "${DEPLOY_DIR}/ci-role.sh" 2>&1)" || rc=$?

assert_exit "$rc" 0
assert_called cloudformation deploy \
  "GitHubSubject=repo:CurryXuXiaoGang@363370841/blog@1510359029:environment:production"
assert_called cloudformation deploy "CAPABILITY_NAMED_IAM"
assert_contains "$output" "arn:aws:iam::111111111111:role/curryxu-blog-github-deploy"

end_case

# ================================================================
# 用例 47：CI 角色栈 / 取不到仓库数字 ID 时非 0 且不部署
# ================================================================
begin_case "CI 角色栈 / 取不到仓库数字 ID 时非 0 且不部署"

_gh_dir47="${_CASE_DIR}/gh"
mkdir -p "$_gh_dir47"
printf '{"message":"Not Found"}' \
  > "${_gh_dir47}/repos__CurryXuXiaoGang__blog"
printf '1' > "${_gh_dir47}/repos__CurryXuXiaoGang__blog.rc"

set_resp "sts__get_caller_identity" "111111111111"
set_resp "iam__list_open_id_connect_providers" \
  "arn:aws:iam::111111111111:oidc-provider/token.actions.githubusercontent.com"
_make_deploy_env "$_CASE_DIR"

rc=0
output="$(PATH="$(_run_path)" \
  FAKE_LOG="$_CASE_LOG" FAKE_RESPONSES="$_CASE_RESPONSES" \
  FAKE_GH_DIR="$_gh_dir47" \
  DEPLOY_REPO_ROOT="$REPO_ROOT" POLL_INTERVAL=0 \
  DEPLOY_ENV_FILE="${_CASE_DIR}/deploy.local.env" \
  bash "${DEPLOY_DIR}/ci-role.sh" 2>&1)" || rc=$?

assert_exit "$rc" 1
assert_not_called cloudformation deploy
assert_contains "$output" "数字 ID"

end_case

# ================================================================
# 用例 48：CI 角色栈 / OIDC 提供商不存在时非 0 且不调用 deploy
# ================================================================
begin_case "CI 角色栈 / OIDC 提供商不存在时非 0 且不调用 deploy"

_gh_dir48="${_CASE_DIR}/gh"
mkdir -p "$_gh_dir48"

set_resp "sts__get_caller_identity" "111111111111"
# list-open-id-connect-providers 返回 None（JMESPath 过滤结果为空）
set_resp "iam__list_open_id_connect_providers" "None"
_make_deploy_env "$_CASE_DIR"

rc=0
output="$(PATH="$(_run_path)" \
  FAKE_LOG="$_CASE_LOG" FAKE_RESPONSES="$_CASE_RESPONSES" \
  FAKE_GH_DIR="$_gh_dir48" \
  DEPLOY_REPO_ROOT="$REPO_ROOT" POLL_INTERVAL=0 \
  DEPLOY_ENV_FILE="${_CASE_DIR}/deploy.local.env" \
  bash "${DEPLOY_DIR}/ci-role.sh" 2>&1)" || rc=$?

assert_exit "$rc" 1
assert_not_called cloudformation deploy

end_case

# ================================================================
# 用例 49：（支撑）README 引用的脚本与文件都存在
# ================================================================
begin_case "（支撑）README 引用的脚本与文件都存在"

_readme49="${DEPLOY_DIR}/README.md"

# 1. 检查 README 中引用的 deploy/... 路径是否存在（跳过含 local 的文件）
grep -oE 'deploy/[a-zA-Z0-9._/-]+' "$_readme49" \
  | sort -u > "${_CASE_DIR}/readme_paths.txt" || true
while IFS= read -r _p; do
  case "$_p" in *local*) continue ;; esac
  [ -e "${REPO_ROOT}/${_p}" ] || _fail "README 引用的路径不存在：${_p}"
done < "${_CASE_DIR}/readme_paths.txt"

# 2. 检查 README 中的 make 目标是否在 Makefile 里定义
grep -oE 'make [a-z][a-z0-9_-]+' "$_readme49" \
  | sed 's/^make //' | sort -u > "${_CASE_DIR}/readme_targets.txt" || true
while IFS= read -r _t; do
  grep -qE "^${_t}[[:space:]]*:" "${REPO_ROOT}/Makefile" \
    || _fail "README 引用的 make 目标不在 Makefile：${_t}"
done < "${_CASE_DIR}/readme_targets.txt"

# 3. 检查 deploy.sh 子命令是合法的
_valid49="all infra release rollback restart status smoke ci-role"
grep -oE 'deploy/deploy\.sh [a-z][a-z0-9_-]*' "$_readme49" \
  | sed 's|deploy/deploy\.sh ||' | sort -u > "${_CASE_DIR}/readme_subcmds.txt" || true
while IFS= read -r _sc; do
  _ok49=0
  for _v49 in $_valid49; do [ "$_sc" = "$_v49" ] && _ok49=1 && break; done
  [ "$_ok49" -eq 1 ] || _fail "README 引用了不存在的 deploy.sh 子命令：${_sc}"
done < "${_CASE_DIR}/readme_subcmds.txt"

# 3b. README 建议的 describe-rules 都带 --query：不带会打印规则条件里的回源密钥
grep 'elbv2 describe-rules' "$_readme49" | grep -qvF "Rules[].[Priority,RuleArn,Actions[0].TargetGroupArn]" \
  && _fail "README 建议了会打印规则条件值的 describe-rules 命令"

# 4. 断言 README 含必需章节标题
for _h in "前置条件" "首次部署" "日常发布" "回滚" "冒烟检查" "CI 凭证" "接入共用 ALB 的回退" "费用" "排错" "删除顺序"; do
  grep -q "##.*${_h}" "$_readme49" || _fail "README 缺少章节：${_h}"
done

end_case

# ================================================================
# 用例 50：（支撑）README 验收清单完整且排错命令正确
# ================================================================
begin_case "（支撑）README 验收清单完整且排错命令正确"

_readme50="${DEPLOY_DIR}/README.md"

# 提取「上线后手工验收清单」章节内容（到下一个 ## 标题为止）
_in50=0
while IFS= read -r _l50; do
  if [ "$_in50" -eq 0 ]; then
    if printf '%s\n' "$_l50" | grep -q "^## 上线后手工验收清单"; then
      _in50=1
    fi
    continue
  fi
  if printf '%s\n' "$_l50" | grep -q "^## "; then
    break
  fi
  printf '%s\n' "$_l50"
done < "$_readme50" > "${_CASE_DIR}/accept_section.txt"

# 断言验收清单含关键检查项
for _kw50 in "nc -w 10" "rollback" "MemoryUtilization" "/health"; do
  grep -q "$_kw50" "${_CASE_DIR}/accept_section.txt" \
    || _fail "README 验收清单缺少关键项：${_kw50}"
done

# 断言无行将 app.yaml 修改与 deploy.sh infra 配对（应为 deploy.sh release）
if grep "app.yaml" "$_readme50" | grep -q "deploy.sh infra"; then
  _fail "README 排错章节错误地将 app.yaml 修改与 deploy.sh infra 配对（应为 deploy.sh release）"
fi

end_case

# ================================================================
# 用例 51：（支撑）deploy/ 下直接运行的脚本有可执行位
# README 与脚本的报错提示都写 deploy/release.sh 这种直接运行的写法，没有可执行位会 Permission denied。
# lib/common.sh 只被 source，不需要。
# ================================================================
begin_case "（支撑）deploy/ 下直接运行的脚本在 git 与磁盘上都有可执行位"

for _f51 in "${DEPLOY_DIR}"/*.sh "${DEPLOY_DIR}/tests/run.sh" "${FAKES_DIR}"/*; do
  _rel51="${_f51#"${REPO_ROOT}"/}"
  _mode51="$(git -C "$REPO_ROOT" ls-files -s -- "$_rel51" | awk '{print $1}')"
  if [ "$_mode51" != "100755" ]; then
    _fail "${_rel51} 的 git 模式是 ${_mode51:-未跟踪}，应为 100755"
  fi
  if [ ! -x "$_f51" ]; then
    _fail "${_rel51} 在磁盘上没有可执行位"
  fi
done

end_case

# ================================================================
# 用例 52：（支撑）README 与脚本、站点、模板的实际行为一致
# 第 1 次 verify 发现 README 的预期输出、回退顺序、验收流程与实际不符；
# 这里把能机械核对的几处钉住，免得再漂移。
# ================================================================

# 打印 README 里从标题行（行首匹配 $2）到下一个同级或更高级标题之前的内容；
# 围栏代码块里以 # 开头的 shell 注释不算标题。
_readme_section() {
  awk -v h="$2" '
    index($0, h) == 1 { on = 1; level = match($0, /[^#]/) - 1; next }
    /^```/ { fence = !fence }
    on && !fence && /^#+ / { l = match($0, /[^#]/) - 1; if (l <= level) exit }
    on { print }
  ' "$1"
}

begin_case "（支撑）README 与脚本、站点、模板的实际行为一致"

_readme52="${DEPLOY_DIR}/README.md"
_first52="${_CASE_DIR}/first_deploy.txt"
_rollback52="${_CASE_DIR}/full_rollback.txt"
_delorder52="${_CASE_DIR}/delete_order.txt"
_ci52="${_CASE_DIR}/ci.txt"
_accept52="${_CASE_DIR}/accept.txt"
_offline52="${_CASE_DIR}/offline.txt"
_readme_section "$_readme52" "## 首次部署" > "$_first52"
_readme_section "$_readme52" "### 完整回退" > "$_rollback52"
_readme_section "$_readme52" "## 删除顺序" > "$_delorder52"
_readme_section "$_readme52" "## CI 凭证" > "$_ci52"
_readme_section "$_readme52" "## 上线后手工验收清单" > "$_accept52"

# W1：CPU 指标名与 AWS 文档一致（大小写敏感）
grep -q 'CpuUtilization' "$_readme52" && _fail "README 仍写着拼错的 CpuUtilization"
grep -q 'CPUUtilization' "$_readme52" || _fail "README 没有写 CPUUtilization"

# W4：完整回退要删 ci 栈，且在 base 栈之前（ci 栈导入 base 的导出）；不能说 ci 与 base 可互换顺序
_ci_line52="$(grep -n 'delete-stack --stack-name curryxu-blog-ci' "$_rollback52" | head -1 | cut -d: -f1)"
_base_line52="$(grep -n 'delete-stack --stack-name curryxu-blog-base' "$_rollback52" | head -1 | cut -d: -f1)"
if [ -z "$_ci_line52" ]; then
  _fail "README「完整回退」没有删除 curryxu-blog-ci 栈"
elif [ -z "$_base_line52" ] || [ "$_ci_line52" -ge "$_base_line52" ]; then
  _fail "README「完整回退」应先删 ci 栈再删 base 栈"
fi
grep -q '可与 base 栈顺序互换' "$_readme52" && _fail "README 仍说 ci 栈可与 base 栈顺序互换"
grep -q '导出' "$_delorder52" || _fail "README「删除顺序」没有说明 app/ci 栈导入 base 栈的导出，所以要先删"
# S3：删栈不是原子的，不能把「秘书删栈会失败」说成保护机制
grep -q '保护机制' "$_readme52" && _fail "README 仍把秘书删栈失败称为「保护机制」"

# W5：CI 凭证章节要写清怎么建 production Environment，以及私有仓库的退路
for _kw52 in "Environment" "必需审批人" "部署分支" "main" "私有"; do
  grep -q "$_kw52" "$_ci52" || _fail "README「CI 凭证」缺少：${_kw52}"
done

# 验收清单查账号与协议链接、旧登录页下线（与 smoke.sh 的检查名一致）
for _kw52 in "account-link" "login-gone"; do
  grep -q "$_kw52" "$_accept52" || _fail "README 验收清单缺少：${_kw52}"
  grep -q "\"${_kw52}\"" "${DEPLOY_DIR}/smoke.sh" || _fail "smoke.sh 没有 README 引用的检查项：${_kw52}"
done

# 账号功能下线的上线步骤：收回权限、按恢复期删密钥、通知「我的秘书」去掉信任的值
_readme_section "$_readme52" "## 账号功能下线的上线步骤" > "$_offline52"
[ -s "$_offline52" ] || _fail "README 缺少章节：账号功能下线的上线步骤"
for _kw52 in "trusted_client_ip_keys" "delete-secret" "恢复期" "ci-role"; do
  grep -q -- "$_kw52" "$_offline52" || _fail "README「账号功能下线的上线步骤」缺少：${_kw52}"
done
grep -q -- '--force-delete-without-recovery' "$_readme52" \
  && _fail "README 不应跳过恢复期强制删除密钥"

# W7：首次部署的预期输出来自脚本真实输出
grep -q '\[INFO\]' "$_first52" && _fail "README 首次部署仍写脚本不会输出的 [INFO]"
for _pair52 in "infra.sh:部署完成" "release.sh:发布完成" "status.sh:服务任务数：运行"; do
  _script52="${_pair52%%:*}"
  _phrase52="${_pair52#*:}"
  grep -qF "$_phrase52" "${DEPLOY_DIR}/${_script52}" \
    || _fail "${_script52} 的输出里没有「${_phrase52}」（README 引用的预期输出对不上脚本）"
  grep -qF "$_phrase52" "$_first52" \
    || _fail "README 首次部署没有写脚本的真实输出「${_phrase52}」"
done

# S4：CI 信任用带数字 ID 的不可变格式，README 不能再讲 use_default 的两种格式
grep -q 'use_default' "$_readme52" && _fail "README 仍在讲 use_default 两种 sub 格式"
grep -q '数字 ID' "$_ci52" || _fail "README「CI 凭证」没有说明 sub 用数字 ID 的不可变格式"

# W2 / S7：升级路径与期望任务数的文档
grep -q 'WEB_DESIRED_COUNT' "$_readme52" || _fail "README 没有说明 WEB_DESIRED_COUNT"
grep -q 'WEB_DESIRED_COUNT' "${DEPLOY_DIR}/deploy.example.env" \
  || _fail "deploy.example.env 没有说明 WEB_DESIRED_COUNT"

# W9：验收清单要有两步只能上线后做的证明（spec「发布成功」「新版本起不来时自动保持旧版本」）
# ① 发布期间每 5 秒轮询 /healthz，输出全是 200
for _kw52 in "sleep 5" "/healthz" "发布期间" "000"; do
  grep -qF -- "$_kw52" "$_accept52" || _fail "README 验收清单缺少「发布期间轮询 /healthz」这一步：${_kw52}"
done
# ② 用一个启动就退出的镜像发布一次：以非 0 退出、线上仍是旧版本。
#   README 里让人替换的那一行必须与 Dockerfile 现在的写法一致，否则照着改会找不到这一行。
_cmd52='CMD ["node", "server.js"]'
grep -qF "$_cmd52" "${REPO_ROOT}/apps/web/Dockerfile" \
  || _fail "apps/web/Dockerfile 的 CMD 行变了，README 验收清单里「新版本起不来」的改法要同步"
for _kw52 in "$_cmd52" 'process.exit(1)' "起不来" "UPDATE_ROLLBACK_COMPLETE" "git restore apps/web/Dockerfile"; do
  grep -qF -- "$_kw52" "$_accept52" || _fail "README 验收清单缺少「新版本起不来时保持旧版本」这一步：${_kw52}"
done

end_case

# ================================================================
# （支撑）网页镜像带上 public/（默认分享图在里面）
# ================================================================
begin_case "（支撑）网页镜像带上 public/"
grep -qxF 'COPY --from=build /app/public ./public' "${REPO_ROOT}/apps/web/Dockerfile" \
  || _fail "apps/web/Dockerfile 没有把 public/ 复制进运行镜像，默认分享图会打不开"
end_case

# ================================================================
# 用例 53：数据库迁移与基础设施检查（release.sh）
# ================================================================

# 建 git 仓库、设好 happy path 响应；设置 git_dir 与 _sha
_prepare_release_case() {
  git_dir="${_CASE_DIR}/repo"
  _make_git_repo "$git_dir"
  _sha="$(git -C "$git_dir" rev-parse --short=8 HEAD)"
  _setup_release_responses "${1:-no}"
  _make_deploy_env "$_CASE_DIR"
}

# 跑 release.sh，结果放 output / rc
_run_release() {
  rc=0
  output="$(PATH="$(_run_path)" \
    FAKE_LOG="$_CASE_LOG" FAKE_RESPONSES="$_CASE_RESPONSES" \
    DEPLOY_REPO_ROOT="$git_dir" POLL_INTERVAL=0 \
    DEPLOY_ENV_FILE="${_CASE_DIR}/deploy.local.env" \
    bash "${DEPLOY_DIR}/release.sh" 2>&1)" || rc=$?
}

_assert_app_untouched() {
  if grep -q "^aws cloudformation deploy --stack-name curryxu-blog-app" "$_CASE_LOG"; then
    _fail "应用栈被部署了"
  fi
}

begin_case "数据库迁移先于应用发布__迁移成功后更新应用"
_prepare_release_case
_run_release
assert_exit "$rc" 0
assert_line_order \
  "^docker push .*/curryxu-blog-web:${_sha}" \
  "^docker push .*/curryxu-blog-api:${_sha}" \
  "^aws cloudformation deploy --stack-name curryxu-blog-migrate" \
  "^aws ecs run-task" \
  "^aws ecs wait tasks-stopped" \
  "^aws ecs describe-tasks" \
  "^aws cloudformation deploy --stack-name curryxu-blog-app"
assert_docker_called build "apps/api/Dockerfile"
for _p53 in "RepositoryUri=${_ECR_PREFIX}/curryxu-blog-api" "ImageTag=${_sha}" \
  "ExecutionRoleArn=fake-execution-role-arn" "LogGroupName=/ecs/curryxu-blog/api" \
  "DbHost=fake-db-host" "DbSecretArn=fake-db-secret-arn"; do
  assert_called cloudformation "deploy --stack-name curryxu-blog-migrate" " ${_p53}"
done
for _p53 in "--cluster mysecretary" "--task-definition ${_MIGRATE_TD}" "--launch-type FARGATE" \
  "--propagate-tags TASK_DEFINITION" "subnets=\[subnet-aaa111,subnet-bbb222\]" \
  "securityGroups=\[sg-fake-task\]" "assignPublicIp=ENABLED"; do
  assert_called ecs run-task "$_p53"
done
assert_called ecs "wait tasks-stopped" "$_MIGRATE_TASK"
assert_called ecs describe-tasks "$_MIGRATE_TASK"
for _p53 in "WebImageTag=${_sha}" "ApiImageTag=${_sha}" \
  "ApiRepositoryUri=${_ECR_PREFIX}/curryxu-blog-api" "ApiLogGroupName=/ecs/curryxu-blog/api" \
  "DbHost=fake-db-host" "DbSecretArn=fake-db-secret-arn" \
  "MediaBucketName=fake-media-bucket" "TaskRoleArn=fake-task-role-arn"; do
  assert_called cloudformation "deploy --stack-name curryxu-blog-app" " ${_p53}"
done
_ok53="$(printf '%s\n' "$output" | grep -n '迁移成功' | head -1 | cut -d: -f1)"
_app53="$(printf '%s\n' "$output" | grep -n '部署栈 curryxu-blog-app' | head -1 | cut -d: -f1)"
if [ -z "$_ok53" ] || [ -z "$_app53" ] || [ "$_ok53" -ge "$_app53" ]; then
  _fail "输出里应先报迁移成功再更新应用；输出：${output}"
fi
end_case

begin_case "数据库迁移先于应用发布__迁移失败时应用不动"
_prepare_release_case yes
set_resp "ecs__describe_tasks" "1	Essential container in task exited"
_run_release
assert_exit "$rc" 1
assert_contains "$output" "退出码 1"
assert_contains "$output" "aws logs tail /ecs/curryxu-blog/api"
_assert_app_untouched
end_case

begin_case "数据库迁移先于应用发布__迁移任务没能启动"
_prepare_release_case yes
set_resp "ecs__describe_tasks" "None	CannotPullContainerError: fake pull failure"
_run_release
assert_exit "$rc" 1
assert_contains "$output" "CannotPullContainerError: fake pull failure"
_assert_app_untouched
end_case

begin_case "数据库迁移先于应用发布__run-task只返回failures"
_prepare_release_case yes
set_resp "ecs__run_task" "None	RESOURCE:MEMORY"
_run_release
assert_exit "$rc" 1
assert_contains "$output" "RESOURCE:MEMORY"
assert_not_called ecs wait
_assert_app_untouched
end_case

begin_case "数据库迁移先于应用发布__等待超时打印任务ID"
_prepare_release_case yes
set_resp "ecs__wait__mysecretary" "Waiter TasksStopped failed: Max attempts exceeded" "255"
_run_release
assert_exit "$rc" 1
assert_contains "$output" "任务 ID：fake-task-id"
assert_contains "$output" "任务可能还在运行"
assert_contains "$output" "确认它已经停止再重跑"
assert_not_called ecs describe-tasks
assert_not_called ecs stop-task
_assert_app_untouched
end_case

begin_case "数据库迁移先于应用发布__迁移栈部署失败时应用不动"
_prepare_release_case yes
set_resp "cloudformation__deploy__curryxu-blog-migrate" "Error deploying stack" "1"
_run_release
assert_exit "$rc" 1
assert_contains "$output" "迁移栈 curryxu-blog-migrate 部署失败，应用没有更新"
assert_not_called ecs run-task
_assert_app_untouched
end_case

begin_case "数据库迁移先于应用发布__run-task调用失败时应用不动"
_prepare_release_case yes
set_resp "ecs__run_task" "An error occurred (AccessDeniedException) when calling the RunTask operation" "255"
_run_release
assert_exit "$rc" 1
assert_contains "$output" "启动迁移任务失败，应用没有更新"
assert_not_called ecs wait
_assert_app_untouched
end_case

begin_case "数据库迁移先于应用发布__describe-tasks失败时应用不动"
_prepare_release_case yes
set_resp "ecs__describe_tasks" "An error occurred (ClientException) when calling the DescribeTasks operation" "255"
_run_release
assert_exit "$rc" 1
assert_contains "$output" "读不到迁移任务的结果"
assert_contains "$output" "应用没有更新"
_assert_app_untouched
end_case

# 基础栈第 7~12 次 describe-stacks 依次是后端要用的六个输出
for _missing53 in 7:ApiRepositoryUri 8:ApiLogGroupName 9:DbHost 10:DbSecretArn \
  11:MediaBucketName 12:TaskRoleArn; do
  for _value53 in None ""; do
    begin_case "基础设施未就绪时发布不改动线上__管理员还没部署基础设施（${_missing53#*:}=${_value53:-空}）"
    _prepare_release_case
    set_resp "cloudformation__describe_stacks__curryxu-blog-base.${_missing53%:*}" "$_value53"
    _run_release
    assert_exit "$rc" 1
    assert_contains "$output" "${_missing53#*:}"
    assert_contains "$output" "deploy/deploy.sh infra"
    assert_contains "$output" "deploy/deploy.sh ci-role"
    assert_docker_not_called build
    assert_docker_not_called push
    assert_docker_not_called login
    assert_not_called cloudformation deploy
    assert_not_called cloudformation delete-stack
    assert_not_called ecs run-task
    end_case
  done
done

begin_case "基础设施未就绪时发布不改动线上__只跑了infra没跑ci-role时在构建前停下并提示"
_prepare_release_case
set_resp "ecr__describe_images__curryxu-blog-api" \
  "An error occurred (AccessDeniedException) when calling the DescribeImages operation" "255"
_run_release
assert_exit "$rc" 1
assert_contains "$output" "CI 角色还没有后端仓库的权限，请管理员运行 deploy/deploy.sh ci-role 后重新发布"
assert_contains "$output" "线上没有任何变化"
assert_docker_not_called login
assert_docker_not_called build
assert_docker_not_called push
assert_not_called cloudformation deploy
assert_not_called ecs run-task
end_case

begin_case "基础设施未就绪时发布不改动线上__基础设施已就绪"
_prepare_release_case yes
_run_release
assert_exit "$rc" 0
assert_output_lacks "$output" "deploy/deploy.sh ci-role"
assert_called ecs run-task
assert_called cloudformation "deploy --stack-name curryxu-blog-app"
end_case

begin_case "发布时新版本通过健康检查才接收流量，失败时保持旧版本 / 镜像构建失败时不改线上（后端镜像）"
_prepare_release_case
# 站点镜像已在仓库，只有后端需要构建，让它失败
set_resp "ecr__describe_images__curryxu-blog-web" "" "0"
printf '1' > "${_CASE_RESPONSES}/docker__build.rc"
_run_release
assert_exit "$rc" 1
assert_docker_called build "apps/api/Dockerfile"
assert_not_called cloudformation deploy
assert_not_called ecs run-task
end_case

# ================================================================
# 作者账号参数（add-author-api，D4）
# 编号一律是假值
# ================================================================
_AUTHOR_NAME="/curryxu-blog/author-account-id"
_AUTHOR_ARN="arn:aws:ssm:ap-southeast-1:111111111111:parameter/curryxu-blog/author-account-id"
_AUTHOR_ID="42424242424242424242"   # 20 位，长度上限
_NOT_FOUND="An error occurred (ParameterNotFound) when calling the GetParameter operation: "

# 用给定的标准输入跑 infra.sh。_run_infra_input <输入>
_run_infra_input() {
  _make_deploy_env "$_CASE_DIR"
  rc=0
  output="$(printf '%s' "$1" | PATH="$(_run_path)" \
    FAKE_LOG="$_CASE_LOG" FAKE_RESPONSES="$_CASE_RESPONSES" \
    DEPLOY_REPO_ROOT="$REPO_ROOT" POLL_INTERVAL=0 \
    DEPLOY_ENV_FILE="${_CASE_DIR}/deploy.local.env" \
    bash "${DEPLOY_DIR}/infra.sh" 2>&1)" || rc=$?
}

# 参数查不到；写入后第二次查询能查到
_setup_author_missing() {
  _setup_infra_responses "NONE" "yes" "" "no" "no"
  set_resp "ssm__get_parameter" "$_NOT_FOUND" "254"
  set_resp "ssm__put_parameter" ""
}

_assert_nothing_written_or_deployed() {
  assert_not_called ssm put-parameter
  assert_not_called cloudformation deploy
  assert_not_called cloudformation delete-stack
}

begin_case "登录凭据与账号编号不外泄 / 部署输出__参数已存在时不提示不写入，且查询不解密"
_setup_infra_responses "NONE" "yes" "" "no" "no"
_run_infra_input ""
assert_exit "$rc" 0
assert_called ssm get-parameter "--name ${_AUTHOR_NAME} --query Parameter.Name"
if grep -q -- "--with-decryption" "$_CASE_LOG"; then _fail "查询参数时不应解密"; fi
assert_not_called ssm put-parameter
assert_output_lacks "$output" "请输入编号"
assert_called cloudformation deploy " AuthorParameterExists=true"
end_case

begin_case "登录凭据与账号编号不外泄 / 部署输出__参数不存在时经标准输入写入，编号不进命令行参数与输出"
_setup_author_missing
set_resp "ssm__get_parameter.1" "$_NOT_FOUND" "254"
set_resp "ssm__get_parameter.2" "$_AUTHOR_NAME"
_run_infra_input "${_AUTHOR_ID}
"
assert_exit "$rc" 0
assert_called ssm put-parameter "--name ${_AUTHOR_NAME} --type SecureString --value file:///dev/stdin --tags Key=Project,Value=curryxu-blog\$"
if grep -q -- "--overwrite" "$_CASE_LOG"; then _fail "不应覆盖已有参数"; fi
[ "$(cat "${_CASE_RESPONSES}/ssm__put_parameter.stdin" 2>/dev/null)" = "$_AUTHOR_ID" ] ||
  _fail "put-parameter 的标准输入应恰为编号"
if grep -q "$_AUTHOR_ID" "$_CASE_LOG"; then _fail "编号出现在了命令行参数里"; fi
assert_output_lacks "$output" "$_AUTHOR_ID"
# 提示里有查编号的三步
assert_contains "$output" "https://curryxu.com/login"
assert_contains "$output" "https://curryxu.com/api/auth/session"
assert_contains "$output" "user.id"
# 写后再查一次确认存在，然后才部署
[ "$(grep -c '^aws ssm get-parameter' "$_CASE_LOG")" = "2" ] || _fail "写入后应再查一次参数"
assert_order "ssm put-parameter" "cloudformation deploy"
assert_called cloudformation deploy " AuthorParameterExists=true"
end_case

# 直接回车 / 没有终端输入（EOF）
for _empty_name in 直接回车 没有终端输入; do
  begin_case "作者配置缺失时一律拒绝__${_empty_name}时跳过写入、告警并照常部署"
  _setup_author_missing
  if [ "$_empty_name" = "直接回车" ]; then
    _run_infra_input "
"
  else
    _run_infra_input ""
  fi
  assert_exit "$rc" 0
  assert_not_called ssm put-parameter
  assert_contains "$output" "警告.*写作接口会拒绝所有请求"
  assert_contains "$output" "deploy/deploy.sh infra"
  assert_called cloudformation deploy " AuthorParameterExists=false"
  end_case
done

# 非数字、超过 20 位、带空格与符号
for _bad in "abc123secret" "424242424242424242421" "4242 4242" "-4242424242"; do
  begin_case "登录凭据与账号编号不外泄 / 部署输出__输入不是 1 到 20 位数字（${_bad}）时停止且不写入"
  _setup_author_missing
  _run_infra_input "${_bad}
"
  assert_exit "$rc" 1
  assert_contains "$output" "1 到 20 位数字"
  assert_output_lacks "$output" "$_bad"
  _assert_nothing_written_or_deployed
  end_case
done

begin_case "作者配置缺失时一律拒绝__查询参数出错时停止，不当成不存在"
_setup_author_missing
set_resp "ssm__get_parameter" "An error occurred (AccessDeniedException) when calling the GetParameter operation" "254"
_run_infra_input "${_AUTHOR_ID}
"
assert_exit "$rc" 1
assert_contains "$output" "查询参数 ${_AUTHOR_NAME} 失败"
assert_output_lacks "$output" "请输入编号"
_assert_nothing_written_or_deployed
end_case

begin_case "登录凭据与账号编号不外泄 / 部署输出__写入失败时停止，错误信息里的编号被遮掉"
_setup_author_missing
set_resp "ssm__put_parameter" "An error occurred (ValidationException): value '${_AUTHOR_ID}' rejected" "254"
_run_infra_input "${_AUTHOR_ID}
"
assert_exit "$rc" 1
assert_contains "$output" "写入参数 ${_AUTHOR_NAME} 失败"
assert_contains "$output" "ValidationException"
assert_output_lacks "$output" "$_AUTHOR_ID"
assert_not_called cloudformation deploy
end_case

begin_case "作者配置缺失时一律拒绝__写入后仍查不到参数时停止且不部署"
_setup_author_missing
_run_infra_input "${_AUTHOR_ID}
"
assert_exit "$rc" 1
assert_called ssm put-parameter
assert_contains "$output" "写入后查不到参数"
assert_output_lacks "$output" "$_AUTHOR_ID"
assert_not_called cloudformation deploy
end_case

# 应用栈收到的 AuthorParameterArn：有输出传 ARN，没有传空串（不能传 None）
_assert_author_arn() {
  local line
  line="$(grep '^aws cloudformation deploy --stack-name curryxu-blog-app' "$_CASE_LOG")"
  printf '%s\n' "$line" | grep -Eq " AuthorParameterArn=$1( |\$)" ||
    _fail "应用栈应收到 AuthorParameterArn=$1，实际：${line}"
}

for _value in "$_AUTHOR_ARN" None; do
  _expected="$_value"
  if [ "$_value" = None ]; then _expected=""; fi

  begin_case "作者配置缺失时一律拒绝__发布时把 base 输出传给应用栈（AuthorParameterArn=${_value}）"
  _prepare_release_case yes
  set_resp "cloudformation__describe_stacks__curryxu-blog-base.13" "$_value"
  _run_release
  assert_exit "$rc" 0
  assert_called cloudformation "describe-stacks --stack-name curryxu-blog-base --query .*AuthorParameterArn"
  _assert_author_arn "$_expected"
  assert_not_called ssm get-parameter
  end_case

  for _api in yes:8 missing:3 norepo:3; do
    begin_case "作者配置缺失时一律拒绝__回滚时把 base 输出传给应用栈（AuthorParameterArn=${_value}，后端=${_api%:*}）"
    _setup_rollback_responses "yes" "prev-sha1" "${_api%:*}"
    set_resp "cloudformation__describe_stacks__curryxu-blog-base.${_api#*:}" "$_value"
    _make_deploy_env "$_CASE_DIR"
    _run_rollback "prev-sha1"
    assert_exit "$rc" 0
    assert_called cloudformation "describe-stacks --stack-name curryxu-blog-base --query .*AuthorParameterArn"
    _assert_author_arn "$_expected"
    assert_not_called ssm get-parameter
    end_case
  done
done

begin_case "作者配置缺失时一律拒绝__发布时读输出失败就停下，不当成没有参数"
_prepare_release_case yes
set_resp "cloudformation__describe_stacks__curryxu-blog-base.13" "An error occurred (Throttling)" "254"
_run_release
assert_exit "$rc" 1
assert_contains "$output" "AuthorParameterArn"
assert_not_called cloudformation deploy
end_case

begin_case "作者配置缺失时一律拒绝__回滚时读输出失败就停下，不当成没有参数"
_setup_rollback_responses "yes" "prev-sha1"
set_resp "cloudformation__describe_stacks__curryxu-blog-base.8" "An error occurred (Throttling)" "254"
_make_deploy_env "$_CASE_DIR"
_run_rollback "prev-sha1"
assert_exit "$rc" 1
assert_contains "$output" "AuthorParameterArn"
assert_not_called cloudformation deploy
end_case

# ================================================================
# 投递通道：infra.sh 总是传 AgentUploaderUser（空值即关闭）
# ================================================================
unset AGENT_UPLOADER_USER

begin_case "通道权限最多只能存草稿 / 指定了调用方（infra.sh 传入配置的用户名）"
_setup_infra_responses "NONE" "yes" "" "no" "no"
_make_deploy_env "$_CASE_DIR"
printf 'AGENT_UPLOADER_USER=fake-agent-user\n' >> "${_CASE_DIR}/deploy.local.env"
rc=0
output="$(PATH="$(_run_path)" \
  FAKE_LOG="$_CASE_LOG" FAKE_RESPONSES="$_CASE_RESPONSES" \
  DEPLOY_REPO_ROOT="$REPO_ROOT" POLL_INTERVAL=0 \
  DEPLOY_ENV_FILE="${_CASE_DIR}/deploy.local.env" \
  bash "${DEPLOY_DIR}/infra.sh" 2>&1)" || rc=$?
assert_exit "$rc" 0
assert_called cloudformation deploy " AgentUploaderUser=fake-agent-user\( \|$\)"
assert_contains "$output" "机器人投递：开给 IAM 用户 fake-agent-user"
end_case

begin_case "通道权限最多只能存草稿 / 未指定即关闭（infra.sh 显式传空值）"
_setup_infra_responses "NONE" "yes" "" "no" "no"
_run_infra
assert_exit "$rc" 0
assert_called cloudformation deploy " AgentUploaderUser=\( \|$\)"
assert_contains "$output" "机器人投递：没有设置 AGENT_UPLOADER_USER，这次不开；原来开着的会关掉"
end_case

# ================================================================
# 结果汇总
# ================================================================
printf '\n--- 测试结果：通过 %d / 失败 %d ---\n' "$_PASS" "$_FAIL"
if [ "$_FAIL" -gt 0 ]; then
  exit 1
fi
exit 0
