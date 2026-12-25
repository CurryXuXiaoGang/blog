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

# ----------------------------------------------------------------
# 设置 secrets.sh 测试所需的 preflight 响应
_setup_preflight() {
  set_resp "sts__get_caller_identity" "111111111111"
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

  # mysecretary-base 栈查询（4次：status + 3个outputs）
  set_resp "cloudformation__describe_stacks__mysecretary-base.1" "CREATE_COMPLETE"
  set_resp "cloudformation__describe_stacks__mysecretary-base.2" "mysecretary"
  set_resp "cloudformation__describe_stacks__mysecretary-base.3" "fake-alert-topic-arn"
  set_resp "cloudformation__describe_stacks__mysecretary-base.4" "fake-secretary-tg-arn"

  set_resp "cloudformation__describe_stack_resource__HttpsListener" "fake-listener-arn"
  set_resp "cloudformation__describe_stack_resource__AlbSecurityGroup" "fake-alb-sg-id"
  set_resp "cloudformation__describe_stack_resource__LoadBalancer" "fake-alb-arn"

  # ALB describe-load-balancers（2次：DNS/Zone/VPC/Name + subnets）
  set_resp "elbv2__describe_load_balancers__fake-alb-arn.1" \
    "alb.example.com	ALBZONEID123	vpc-abc123	fake-alb-arn	mysecretary-alb"
  set_resp "elbv2__describe_load_balancers__fake-alb-arn.2" \
    "subnet-aaa111	subnet-bbb222"

  # 所有监听器（--load-balancer-arn，用于 443/80 检查）
  set_resp "elbv2__describe_listeners__fake-alb-arn" \
    "fake-listener-arn	443	HTTPS	forward	fake-secretary-tg-arn
fake-http-listener-arn	80	HTTP	redirect	"

  # HTTP 80 监听器详情（--listener-arn，用于 301 检查）
  set_resp "elbv2__describe_listeners__fake-http-listener-arn" \
    "redirect	443	HTTPS	HTTP_301"

  # describe-rules --listener-arn fake-listener-arn 共 3 次调用：
  #   .1 = infra.sh 早期检查（实际规则列表）
  #   .2 = listener_snapshot() 部署前（规则数量）
  #   .3 = listener_snapshot() 部署后（规则数量）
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
  set_resp "elbv2__describe_rules__fake-listener-arn.2" "1"
  # 重复部署（已有栈）数量不变；首次部署 +1
  case "$blog_status" in
    CREATE_COMPLETE | UPDATE_COMPLETE | UPDATE_ROLLBACK_COMPLETE | IMPORT_COMPLETE)
      set_resp "elbv2__describe_rules__fake-listener-arn.3" "1" ;;
    *)
      set_resp "elbv2__describe_rules__fake-listener-arn.3" "2" ;;
  esac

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
    # base key（无序列）：所有调用都返回 does not exist
    set_resp "cloudformation__describe_stacks__curryxu-blog-base" \
      "Stack with id curryxu-blog-base does not exist" "1"
  elif [ "$blog_status" = "ROLLBACK_COMPLETE" ]; then
    # base key：两次 stack_status 都返回 ROLLBACK_COMPLETE
    set_resp "cloudformation__describe_stacks__curryxu-blog-base" "ROLLBACK_COMPLETE"
    set_resp "cloudformation__delete_stack" ""
    set_resp "cloudformation__wait" ""
  elif [ "$blog_status" = "DELETE_FAILED" ]; then
    set_resp "cloudformation__describe_stacks__curryxu-blog-base" "DELETE_FAILED"
  else
    # 已有栈：3 次调用
    # .1 = stack_status（优先级检查）
    # .2 = stack_parameter（ListenerRulePriority）
    # .3 = prepare_stack -> wait_stack_settled -> stack_status
    set_resp "cloudformation__describe_stacks__curryxu-blog-base.1" "$blog_status"
    set_resp "cloudformation__describe_stacks__curryxu-blog-base.2" "150"
    set_resp "cloudformation__describe_stacks__curryxu-blog-base.3" "$blog_status"
  fi

  # cloudformation deploy
  set_resp "cloudformation__deploy" ""

  # 监听器快照：describe-listeners --listener-arn（部署前 .1，部署后 .2）
  set_resp "elbv2__describe_listeners__fake-listener-arn.1" "fake-secretary-tg-arn"
  set_resp "elbv2__describe_listeners__fake-listener-arn.2" "fake-secretary-tg-arn"

  # describe-listener-certificates：部署前 .1（2），部署后 .2（重复=2，首次=3）
  set_resp "elbv2__describe_listener_certificates__fake-listener-arn.1" "2"
  case "$blog_status" in
    CREATE_COMPLETE | UPDATE_COMPLETE | UPDATE_ROLLBACK_COMPLETE | IMPORT_COMPLETE)
      set_resp "elbv2__describe_listener_certificates__fake-listener-arn.2" "2" ;;
    *)
      set_resp "elbv2__describe_listener_certificates__fake-listener-arn.2" "3" ;;
  esac

  # Secretary TG 健康检查
  set_resp "elbv2__describe_target_health__fake-secretary-tg-arn" "healthy	fake-task-ip"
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
# 用例 1：密钥只存在于密钥服务与运行时 / 上传密钥的脚本不打印密钥
# ================================================================
begin_case "密钥只存在于密钥服务与运行时 / 上传密钥的脚本不打印密钥"

_setup_preflight
# get-secret-value: ResourceNotFoundException (secret doesn't exist yet)
set_resp "secretsmanager__get_secret_value" \
  "ResourceNotFoundException: Secrets Manager can't find the specified secret." "254"
set_resp "secretsmanager__create_secret" ""

KEY="s3cr3t_k3y_v4lue_xyz"
printf '%s\n' "$KEY" > "${_CASE_DIR}/auth-key.local"
_make_deploy_env "$_CASE_DIR"

rc=0
output="$(PATH="$(_run_path)" \
  FAKE_LOG="$_CASE_LOG" FAKE_RESPONSES="$_CASE_RESPONSES" \
  DEPLOY_REPO_ROOT="$REPO_ROOT" POLL_INTERVAL=0 \
  DEPLOY_ENV_FILE="${_CASE_DIR}/deploy.local.env" \
  AUTH_KEY_FILE="${_CASE_DIR}/auth-key.local" \
  bash "${DEPLOY_DIR}/secrets.sh" 2>&1)" || rc=$?

assert_exit "$rc" 0
assert_output_lacks "$output" "$KEY"
assert_called secretsmanager create-secret "file://"
# 确认 create-secret 的参数不含密钥值本身
if grep "^aws secretsmanager create-secret" "$_CASE_LOG" | grep -q "$KEY"; then
  _fail "create-secret 参数里含有密钥明文"
fi

end_case

# ================================================================
# 用例 2：secrets.sh / 文件缺失时非 0
# ================================================================
begin_case "secrets.sh / 文件缺失时非 0"

_setup_preflight
_make_deploy_env "$_CASE_DIR"

rc=0
PATH="$(_run_path)" \
  FAKE_LOG="$_CASE_LOG" FAKE_RESPONSES="$_CASE_RESPONSES" \
  DEPLOY_REPO_ROOT="$REPO_ROOT" POLL_INTERVAL=0 \
  DEPLOY_ENV_FILE="${_CASE_DIR}/deploy.local.env" \
  AUTH_KEY_FILE="${_CASE_DIR}/nonexistent.local" \
  bash "${DEPLOY_DIR}/secrets.sh" >/dev/null 2>&1 || rc=$?
assert_exit "$rc" 1

end_case

# ================================================================
# 用例 3：secrets.sh / YOUR_ 开头时非 0
# ================================================================
begin_case "secrets.sh / YOUR_ 开头时非 0"

_setup_preflight
printf 'YOUR_SECRET_HERE\n' > "${_CASE_DIR}/auth-key.local"
_make_deploy_env "$_CASE_DIR"

rc=0
PATH="$(_run_path)" \
  FAKE_LOG="$_CASE_LOG" FAKE_RESPONSES="$_CASE_RESPONSES" \
  DEPLOY_REPO_ROOT="$REPO_ROOT" POLL_INTERVAL=0 \
  DEPLOY_ENV_FILE="${_CASE_DIR}/deploy.local.env" \
  AUTH_KEY_FILE="${_CASE_DIR}/auth-key.local" \
  bash "${DEPLOY_DIR}/secrets.sh" >/dev/null 2>&1 || rc=$?
assert_exit "$rc" 1

end_case

# ================================================================
# 用例 4：secrets.sh / 内容带尾部换行/空白/CRLF 时去掉后与云上相同就不更新
# 通过「去掉后 == 云上值 → 不调用 put-secret-value」来验证剥离是否生效
# ================================================================
begin_case "secrets.sh / 内容带尾部换行空白CRLF时去掉后等于云上值则不更新"

_setup_preflight
# 云上已有 "realkey123"（没有尾部空白）
set_resp "secretsmanager__get_secret_value" "realkey123"

# 本地文件带 CRLF 和尾部空白，剥离后也是 realkey123
printf 'realkey123\r\n   ' > "${_CASE_DIR}/auth-key.local"
_make_deploy_env "$_CASE_DIR"

rc=0
PATH="$(_run_path)" \
  FAKE_LOG="$_CASE_LOG" FAKE_RESPONSES="$_CASE_RESPONSES" \
  DEPLOY_REPO_ROOT="$REPO_ROOT" POLL_INTERVAL=0 \
  DEPLOY_ENV_FILE="${_CASE_DIR}/deploy.local.env" \
  AUTH_KEY_FILE="${_CASE_DIR}/auth-key.local" \
  bash "${DEPLOY_DIR}/secrets.sh" >/dev/null 2>&1 || rc=$?

# 剥离后值相等，应该不调用 put-secret-value，退出码 0
assert_exit "$rc" 0
assert_not_called secretsmanager put-secret-value
assert_not_called secretsmanager create-secret

end_case

# ================================================================
# 用例 5：secrets.sh / 云上内容相同时不调用 put-secret-value
# ================================================================
begin_case "secrets.sh / 云上内容相同时不调用 put-secret-value"

_setup_preflight
printf 'samekey456' > "${_CASE_DIR}/auth-key.local"
set_resp "secretsmanager__get_secret_value" "samekey456"
_make_deploy_env "$_CASE_DIR"

rc=0
PATH="$(_run_path)" \
  FAKE_LOG="$_CASE_LOG" FAKE_RESPONSES="$_CASE_RESPONSES" \
  DEPLOY_REPO_ROOT="$REPO_ROOT" POLL_INTERVAL=0 \
  DEPLOY_ENV_FILE="${_CASE_DIR}/deploy.local.env" \
  AUTH_KEY_FILE="${_CASE_DIR}/auth-key.local" \
  bash "${DEPLOY_DIR}/secrets.sh" >/dev/null 2>&1 || rc=$?

assert_exit "$rc" 0
assert_not_called secretsmanager put-secret-value

end_case

# ================================================================
# 用例 6：secrets.sh / 云上内容不同时调用 put-secret-value
# ================================================================
begin_case "secrets.sh / 云上内容不同时调用 put-secret-value"

_setup_preflight
printf 'newkey789' > "${_CASE_DIR}/auth-key.local"
set_resp "secretsmanager__get_secret_value" "oldkey000"
set_resp "secretsmanager__put_secret_value" ""
_make_deploy_env "$_CASE_DIR"

rc=0
PATH="$(_run_path)" \
  FAKE_LOG="$_CASE_LOG" FAKE_RESPONSES="$_CASE_RESPONSES" \
  DEPLOY_REPO_ROOT="$REPO_ROOT" POLL_INTERVAL=0 \
  DEPLOY_ENV_FILE="${_CASE_DIR}/deploy.local.env" \
  AUTH_KEY_FILE="${_CASE_DIR}/auth-key.local" \
  bash "${DEPLOY_DIR}/secrets.sh" >/dev/null 2>&1 || rc=$?

assert_exit "$rc" 0
assert_called secretsmanager put-secret-value

end_case

# ================================================================
# 用例 7：secrets.sh / 创建密钥时带 --tags Key=Project,Value=curryxu-blog
# ================================================================
begin_case "secrets.sh / 创建密钥时带 Project 标签"

_setup_preflight
printf 'taggedkey999' > "${_CASE_DIR}/auth-key.local"
set_resp "secretsmanager__get_secret_value" \
  "ResourceNotFoundException: not found" "254"
set_resp "secretsmanager__create_secret" ""
_make_deploy_env "$_CASE_DIR"

rc=0
PATH="$(_run_path)" \
  FAKE_LOG="$_CASE_LOG" FAKE_RESPONSES="$_CASE_RESPONSES" \
  DEPLOY_REPO_ROOT="$REPO_ROOT" POLL_INTERVAL=0 \
  DEPLOY_ENV_FILE="${_CASE_DIR}/deploy.local.env" \
  AUTH_KEY_FILE="${_CASE_DIR}/auth-key.local" \
  bash "${DEPLOY_DIR}/secrets.sh" >/dev/null 2>&1 || rc=$?

assert_exit "$rc" 0
assert_called secretsmanager create-secret "Key=Project,Value=curryxu-blog"

end_case

# ================================================================
# 用例 8a：密钥只存在于密钥服务与运行时 / 上传失败时不留下含密钥的临时文件（create-secret 失败）
# ================================================================
begin_case "密钥只存在于密钥服务与运行时 / 上传失败时不留下含密钥的临时文件（create-secret 失败）"

_setup_preflight
printf 'cleanup_test_key_abc123' > "${_CASE_DIR}/auth-key.local"
set_resp "secretsmanager__get_secret_value" \
  "ResourceNotFoundException: not found" "254"
set_resp "secretsmanager__create_secret" "InternalError: simulated upload failure" "1"
_make_deploy_env "$_CASE_DIR"

_case_tmpdir="${_CASE_DIR}/tmpfiles"
mkdir -p "$_case_tmpdir"

rc=0
PATH="$(_run_path)" \
  FAKE_LOG="$_CASE_LOG" FAKE_RESPONSES="$_CASE_RESPONSES" \
  DEPLOY_REPO_ROOT="$REPO_ROOT" POLL_INTERVAL=0 \
  DEPLOY_ENV_FILE="${_CASE_DIR}/deploy.local.env" \
  AUTH_KEY_FILE="${_CASE_DIR}/auth-key.local" \
  TMPDIR="$_case_tmpdir" \
  bash "${DEPLOY_DIR}/secrets.sh" >/dev/null 2>&1 || rc=$?

assert_exit "$rc" 1
# TMPDIR 中不得留有任何残留文件（否则密钥泄露）
_leftover="$(find "$_case_tmpdir" -maxdepth 1 -type f 2>/dev/null)"
if [ -n "$_leftover" ]; then
  _fail "临时目录有残留文件（密钥泄露风险）：${_leftover}"
fi

end_case

# ================================================================
# 用例 8b：密钥只存在于密钥服务与运行时 / 上传失败时不留下含密钥的临时文件（put-secret-value 失败）
# ================================================================
begin_case "密钥只存在于密钥服务与运行时 / 上传失败时不留下含密钥的临时文件（put-secret-value 失败）"

_setup_preflight
printf 'cleanup_test_key_xyz789' > "${_CASE_DIR}/auth-key.local"
set_resp "secretsmanager__get_secret_value" "old_value_different"
set_resp "secretsmanager__put_secret_value" "InternalError: simulated update failure" "1"
_make_deploy_env "$_CASE_DIR"

_case_tmpdir="${_CASE_DIR}/tmpfiles"
mkdir -p "$_case_tmpdir"

rc=0
PATH="$(_run_path)" \
  FAKE_LOG="$_CASE_LOG" FAKE_RESPONSES="$_CASE_RESPONSES" \
  DEPLOY_REPO_ROOT="$REPO_ROOT" POLL_INTERVAL=0 \
  DEPLOY_ENV_FILE="${_CASE_DIR}/deploy.local.env" \
  AUTH_KEY_FILE="${_CASE_DIR}/auth-key.local" \
  TMPDIR="$_case_tmpdir" \
  bash "${DEPLOY_DIR}/secrets.sh" >/dev/null 2>&1 || rc=$?

assert_exit "$rc" 1
_leftover="$(find "$_case_tmpdir" -maxdepth 1 -type f 2>/dev/null)"
if [ -n "$_leftover" ]; then
  _fail "临时目录有残留文件（密钥泄露风险）：${_leftover}"
fi

end_case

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
# 验证顺序：before-snapshot 在 deploy 之前，after-snapshot（由 TG 健康检查代表）在 deploy 之后
assert_order \
  "elbv2 describe-listeners --listener-arn fake-listener-arn" \
  "cloudformation deploy" \
  "elbv2 describe-target-health --target-group-arn fake-secretary-tg-arn"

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
# 用例 10：停止条件 / 默认动作的目标组与 TargetGroupArn 不一致
# ================================================================
begin_case "停止条件 / 默认动作的目标组与 TargetGroupArn 不一致"

set_resp "sts__get_caller_identity" "111111111111"
set_resp "cloudformation__describe_stacks__mysecretary-base.1" "CREATE_COMPLETE"
set_resp "cloudformation__describe_stacks__mysecretary-base.2" "mysecretary"
set_resp "cloudformation__describe_stacks__mysecretary-base.3" "fake-alert-topic-arn"
set_resp "cloudformation__describe_stacks__mysecretary-base.4" "fake-secretary-tg-arn"
set_resp "cloudformation__describe_stack_resource__HttpsListener" "fake-listener-arn"
set_resp "cloudformation__describe_stack_resource__AlbSecurityGroup" "fake-alb-sg-id"
set_resp "cloudformation__describe_stack_resource__LoadBalancer" "fake-alb-arn"
set_resp "elbv2__describe_load_balancers__fake-alb-arn.1" \
  "alb.example.com	ALBZONEID123	vpc-abc123	fake-alb-arn	mysecretary-alb"
set_resp "elbv2__describe_load_balancers__fake-alb-arn.2" "subnet-aaa111	subnet-bbb222"
# 443 监听器默认动作指向了不同的 TG（不是 fake-secretary-tg-arn）
set_resp "elbv2__describe_listeners__fake-alb-arn" \
  "fake-listener-arn	443	HTTPS	forward	different-tg-arn
fake-http-listener-arn	80	HTTP	redirect	"
set_resp "elbv2__describe_listeners__fake-http-listener-arn" \
  "redirect	443	HTTPS	HTTP_301"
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
# 用例 11：停止条件 / 80 监听器默认动作不是 301 到 HTTPS 443
# ================================================================
begin_case "停止条件 / 80 监听器默认动作不是 301 到 HTTPS 443"

set_resp "sts__get_caller_identity" "111111111111"
set_resp "cloudformation__describe_stacks__mysecretary-base.1" "CREATE_COMPLETE"
set_resp "cloudformation__describe_stacks__mysecretary-base.2" "mysecretary"
set_resp "cloudformation__describe_stacks__mysecretary-base.3" "fake-alert-topic-arn"
set_resp "cloudformation__describe_stacks__mysecretary-base.4" "fake-secretary-tg-arn"
set_resp "cloudformation__describe_stack_resource__HttpsListener" "fake-listener-arn"
set_resp "cloudformation__describe_stack_resource__AlbSecurityGroup" "fake-alb-sg-id"
set_resp "cloudformation__describe_stack_resource__LoadBalancer" "fake-alb-arn"
set_resp "elbv2__describe_load_balancers__fake-alb-arn.1" \
  "alb.example.com	ALBZONEID123	vpc-abc123	fake-alb-arn	mysecretary-alb"
set_resp "elbv2__describe_load_balancers__fake-alb-arn.2" "subnet-aaa111	subnet-bbb222"
set_resp "elbv2__describe_listeners__fake-alb-arn" \
  "fake-listener-arn	443	HTTPS	forward	fake-secretary-tg-arn
fake-http-listener-arn	80	HTTP	redirect	"
# 80 监听器是 302（不是 301）
set_resp "elbv2__describe_listeners__fake-http-listener-arn" \
  "redirect	443	HTTPS	HTTP_302"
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
begin_case "部署后默认动作的目标组变了时非0且含回退命令"

_setup_infra_responses "NONE" "yes" "" "no" "no"
# 覆盖：after 快照的 describe-listeners 返回不同的 TG
set_resp "elbv2__describe_listeners__fake-listener-arn.2" "CHANGED-tg-arn"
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
begin_case "部署后证书数不是预期值时非0且含回退命令"

_setup_infra_responses "NONE" "yes" "" "no" "no"
# 覆盖：after 快照的 certs 仍然是 2（没有 +1）
set_resp "elbv2__describe_listener_certificates__fake-listener-arn.2" "2"
_make_deploy_env "$_CASE_DIR"

rc=0
output="$(PATH="$(_run_path)" \
  FAKE_LOG="$_CASE_LOG" FAKE_RESPONSES="$_CASE_RESPONSES" \
  DEPLOY_REPO_ROOT="$REPO_ROOT" POLL_INTERVAL=0 \
  DEPLOY_ENV_FILE="${_CASE_DIR}/deploy.local.env" \
  bash "${DEPLOY_DIR}/infra.sh" 2>&1)" || rc=$?

assert_exit "$rc" 1
assert_contains "$output" "aws elbv2 delete-rule"
assert_contains "$output" "先删 curryxu-blog-app 栈，再删 curryxu-blog-ci 栈（如果有），最后删 curryxu-blog-base 栈"

end_case

# ================================================================
# 用例 17：部署后「我的秘书」目标组没有健康目标
# ================================================================
begin_case "部署后「我的秘书」目标组没有健康目标时非0"

_setup_infra_responses "NONE" "yes" "" "no" "no"
# 覆盖：没有健康目标
set_resp "elbv2__describe_target_health__fake-secretary-tg-arn" ""
_make_deploy_env "$_CASE_DIR"

rc=0
PATH="$(_run_path)" \
  FAKE_LOG="$_CASE_LOG" FAKE_RESPONSES="$_CASE_RESPONSES" \
  DEPLOY_REPO_ROOT="$REPO_ROOT" POLL_INTERVAL=0 \
  DEPLOY_ENV_FILE="${_CASE_DIR}/deploy.local.env" \
  bash "${DEPLOY_DIR}/infra.sh" >/dev/null 2>&1 || rc=$?

assert_exit "$rc" 1

end_case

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

  # base 栈依次：stack_status / stack_output ClusterName / AlbSubnetIds / WebRepositoryUri
  set_resp "cloudformation__describe_stacks__curryxu-blog-base.1" "CREATE_COMPLETE"
  set_resp "cloudformation__describe_stacks__curryxu-blog-base.2" "mysecretary"
  set_resp "cloudformation__describe_stacks__curryxu-blog-base.3" "subnet-aaa111,subnet-bbb222"
  set_resp "cloudformation__describe_stacks__curryxu-blog-base.4" \
    "111111111111.dkr.ecr.ap-southeast-1.amazonaws.com/curryxu-blog-web"

  set_resp "secretsmanager__describe_secret" \
    "arn:aws:secretsmanager:ap-southeast-1:111111111111:secret:curryxu-blog/auth-service-key-abc"

  if [ "$image_found" = "yes" ]; then
    set_resp "ecr__describe_images__curryxu-blog-web" ""
  else
    set_resp "ecr__describe_images__curryxu-blog-web" \
      "An error occurred (ImageNotFoundException) when calling the DescribeImages operation" "1"
    set_resp "ecr__get_login_password" "mypassword"
  fi

  # app 栈 prepare_stack → NONE
  set_resp "cloudformation__describe_stacks__curryxu-blog-app.1" \
    "Stack with id curryxu-blog-app does not exist" "1"

  if [ "$deploy_fails" = "yes" ]; then
    set_resp "cloudformation__deploy" "Error deploying stack" "1"
    # report_failed_rollout: stack_status(app) + ecs describe-services
    set_resp "cloudformation__describe_stacks__curryxu-blog-app.2" "UPDATE_ROLLBACK_COMPLETE"
    set_resp "ecs__describe_services__mysecretary.1" ""
    return 0
  fi
  set_resp "cloudformation__deploy" ""

  if [ "$wait_fails" = "yes" ]; then
    set_resp "ecs__wait__mysecretary" "" "1"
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
# $1: tag_exists (yes/no)
_setup_rollback_responses() {
  local tag_exists="${1:-yes}"
  local _tag="${2:-prev-sha1}"

  set_resp "sts__get_caller_identity" "111111111111"

  # app stack_status (ready)
  set_resp "cloudformation__describe_stacks__curryxu-blog-app.1" "CREATE_COMPLETE"
  # base stack_output WebRepositoryUri
  set_resp "cloudformation__describe_stacks__curryxu-blog-base.1" \
    "111111111111.dkr.ecr.ap-southeast-1.amazonaws.com/curryxu-blog-web"

  if [ "$tag_exists" = "yes" ]; then
    set_resp "ecr__describe_images__curryxu-blog-web" ""  # rc=0 = exists
    # stack_parameter × 9：ClusterName, SubnetIds, AuthServiceKeySecretArn, WebDesiredCount,
    # WebCpu, WebMemory, SiteOrigin, AuthApiBaseUrl, TrustedProxyHops
    set_resp "cloudformation__describe_stacks__curryxu-blog-app.2" "mysecretary"
    set_resp "cloudformation__describe_stacks__curryxu-blog-app.3" "subnet-aaa111,subnet-bbb222"
    set_resp "cloudformation__describe_stacks__curryxu-blog-app.4" \
      "arn:aws:secretsmanager:ap-southeast-1:111111111111:secret:curryxu-blog/auth-service-key-abc"
    set_resp "cloudformation__describe_stacks__curryxu-blog-app.5" "1"
    # 线上现值故意取与模板默认值不同的数，证明回滚沿用的是现有栈而不是模板
    set_resp "cloudformation__describe_stacks__curryxu-blog-app.6" "512"
    set_resp "cloudformation__describe_stacks__curryxu-blog-app.7" "1024"
    set_resp "cloudformation__describe_stacks__curryxu-blog-app.8" "https://blog.example.test"
    set_resp "cloudformation__describe_stacks__curryxu-blog-app.9" "https://auth.example.test/api"
    set_resp "cloudformation__describe_stacks__curryxu-blog-app.10" "2"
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
  set_resp "cloudformation__describe_stacks__mysecretary-base.2" "mysecretary"
  set_resp "cloudformation__describe_stacks__mysecretary-base.3" "fake-alert-topic-arn"
  set_resp "cloudformation__describe_stacks__mysecretary-base.4" "fake-secretary-tg-arn"

  set_resp "cloudformation__describe_stack_resource__HttpsListener" "fake-listener-arn"
  set_resp "cloudformation__describe_stack_resource__AlbSecurityGroup" "fake-alb-sg-id"
  set_resp "cloudformation__describe_stack_resource__LoadBalancer" "fake-alb-arn"

  set_resp "elbv2__describe_load_balancers__fake-alb-arn.1" \
    "alb.example.com	ALBZONEID123	vpc-abc123	fake-alb-arn	mysecretary-alb"
  set_resp "elbv2__describe_load_balancers__fake-alb-arn.2" "subnet-aaa111	subnet-bbb222"

  # listener_snapshot: describe-listeners, describe-listener-certificates, describe-rules
  set_resp "elbv2__describe_listeners__fake-listener-arn.1" "fake-secretary-tg-arn"
  set_resp "elbv2__describe_listener_certificates__fake-listener-arn.1" "2"
  set_resp "elbv2__describe_rules__fake-listener-arn.1" "3"

  # 「我的秘书」目标组健康目标数
  set_resp "elbv2__describe_target_health__fake-secretary-tg-arn" "healthy	fake-task-ip"
}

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
assert_called cloudformation deploy "AuthServiceKeySecretArn="
assert_called cloudformation deploy "WebDesiredCount=1"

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
PATH="$(_run_path)" \
  FAKE_LOG="$_CASE_LOG" FAKE_RESPONSES="$_CASE_RESPONSES" \
  DEPLOY_REPO_ROOT="$git_dir" POLL_INTERVAL=0 \
  DEPLOY_ENV_FILE="${_CASE_DIR}/deploy.local.env" \
  bash "${DEPLOY_DIR}/release.sh" >/dev/null 2>&1 || rc=$?

assert_exit "$rc" 1
# report_failed_rollout: 应调用 ecs describe-services
assert_called ecs describe-services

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
assert_not_called ecs wait

end_case

# ================================================================
# 用例 28b：发布时新版本通过健康检查才接收流量，失败时保持旧版本 / 新版本起不来时自动保持旧版本（主部署不是这次的任务定义）
# ================================================================
begin_case "发布时新版本通过健康检查才接收流量，失败时保持旧版本 / 新版本起不来时自动保持旧版本（主部署不是这次的任务定义）"

git_dir="${_CASE_DIR}/repo"
_make_git_repo "$git_dir"

set_resp "sts__get_caller_identity" "111111111111"
set_resp "cloudformation__describe_stacks__curryxu-blog-base.1" "CREATE_COMPLETE"
set_resp "cloudformation__describe_stacks__curryxu-blog-base.2" "mysecretary"
set_resp "cloudformation__describe_stacks__curryxu-blog-base.3" "subnet-aaa111,subnet-bbb222"
set_resp "cloudformation__describe_stacks__curryxu-blog-base.4" \
  "111111111111.dkr.ecr.ap-southeast-1.amazonaws.com/curryxu-blog-web"
set_resp "secretsmanager__describe_secret" \
  "arn:aws:secretsmanager:ap-southeast-1:111111111111:secret:curryxu-blog/auth-service-key-abc"
# 镜像已存在，跳过构建
set_resp "ecr__describe_images__curryxu-blog-web" ""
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
# 用例 29b：（支撑）release / 显式传入规格与访客地址参数（改模板默认值再发布能生效）
# aws cloudformation deploy 更新已有栈时会沿用栈里的旧值，所以必须显式传；
# 复制一份 deploy/ 并改副本里的 app.yaml 默认值，证明「改默认值再发布」真的生效。
# ================================================================
begin_case "（支撑）release / 显式传入规格与访客地址参数（改模板默认值再发布能生效）"

git_dir="${_CASE_DIR}/repo"
_make_git_repo "$git_dir"
_deploy_copy="${_CASE_DIR}/deploy-copy"
cp -R "$DEPLOY_DIR" "$_deploy_copy"
_set_template_default "${_deploy_copy}/cfn/app.yaml" WebMemory 1024
_set_template_default "${_deploy_copy}/cfn/app.yaml" TrustedProxyHops 2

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
assert_called cloudformation deploy "WebMemory=1024"
assert_called cloudformation deploy "SiteOrigin=https://blog.curryxu.com"
assert_called cloudformation deploy "AuthApiBaseUrl=https://mysecretary.curryxu.com/api"
assert_called cloudformation deploy "TrustedProxyHops=2"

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
set_resp "cloudformation__describe_stacks__curryxu-blog-base.1" "CREATE_COMPLETE"
set_resp "cloudformation__describe_stacks__curryxu-blog-base.2" "mysecretary"
set_resp "cloudformation__describe_stacks__curryxu-blog-base.3" "subnet-aaa111,subnet-bbb222"
set_resp "cloudformation__describe_stacks__curryxu-blog-base.4" \
  "111111111111.dkr.ecr.ap-southeast-1.amazonaws.com/curryxu-blog-web"
set_resp "secretsmanager__describe_secret" \
  "arn:aws:secretsmanager:ap-southeast-1:111111111111:secret:curryxu-blog/auth-service-key-abc"
set_resp "ecr__describe_images__curryxu-blog-web" \
  "An error occurred (ImageNotFoundException) when calling the DescribeImages operation" "1"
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
# 用例 31：可回滚到仓库中保留的任一版本 / 回滚到上一个版本
# ================================================================
begin_case "可回滚到仓库中保留的任一版本 / 回滚到上一个版本"

_setup_rollback_responses "yes" "prev-sha1"
_make_deploy_env "$_CASE_DIR"

rc=0
PATH="$(_run_path)" \
  FAKE_LOG="$_CASE_LOG" FAKE_RESPONSES="$_CASE_RESPONSES" \
  DEPLOY_REPO_ROOT="$REPO_ROOT" POLL_INTERVAL=0 \
  DEPLOY_ENV_FILE="${_CASE_DIR}/deploy.local.env" \
  bash "${DEPLOY_DIR}/rollback.sh" "prev-sha1" >/dev/null 2>&1 || rc=$?

assert_exit "$rc" 0
# 只有一次 cfn deploy，带正确 WebImageTag，没有 docker build
assert_called cloudformation deploy "WebImageTag=prev-sha1"
# 其余参数显式沿用现有栈的值（回滚只换镜像）
assert_called cloudformation deploy "WebCpu=512"
assert_called cloudformation deploy "WebMemory=1024"
assert_called cloudformation deploy "SiteOrigin=https://blog.example.test"
assert_called cloudformation deploy "AuthApiBaseUrl=https://auth.example.test/api"
assert_called cloudformation deploy "TrustedProxyHops=2"
assert_docker_not_called build
assert_docker_not_called push

end_case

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
begin_case "接入共用负载均衡不影响「我的秘书」/ status"

_setup_status_responses
_make_deploy_env "$_CASE_DIR"

rc=0
output="$(PATH="$(_run_path)" \
  FAKE_LOG="$_CASE_LOG" FAKE_RESPONSES="$_CASE_RESPONSES" \
  DEPLOY_REPO_ROOT="$REPO_ROOT" POLL_INTERVAL=0 \
  DEPLOY_ENV_FILE="${_CASE_DIR}/deploy.local.env" \
  bash "${DEPLOY_DIR}/status.sh" 2>&1)" || rc=$?

assert_exit "$rc" 0
assert_contains "$output" "default_tg="
assert_contains "$output" "certs="
assert_contains "$output" "rules="

end_case

# ================================================================
# 辅助：设置一套健康的 smoke 响应文件（fake curl 专用目录）
# _setup_smoke_responses <curl_dir> [healthz_status] [hsts_value] [account_location]
# ================================================================
_setup_smoke_responses() {
  local _cdir="$1"
  local _healthz_status="${2:-200}"
  local _hsts_val="${3:-max-age=31536000}"
  local _account_loc="${4:-https://blog.curryxu.com/login?next=%2Faccount}"
  mkdir -p "$_cdir"

  # 1. healthz（DNS 探测 + healthz 检查共用同一响应文件）
  printf '%s\nCache-Control: no-store\n' "$_healthz_status" \
    > "${_cdir}/https__blog_curryxu_com_healthz"

  # 2. home（/ → 200；hsts 检查也用这个响应）
  printf '200\nStrict-Transport-Security: %s\n' "$_hsts_val" \
    > "${_cdir}/https__blog_curryxu_com_"

  # 3. http-redirect（HTTP /login?next=%2Faccount → 301）
  # key 推导：% → _ , 2F 是字母数字保留，/ 在 account 前无实际斜线（%2F 是编码后的 /%）
  printf '301\nLocation: https://blog.curryxu.com/login?next=%%2Faccount\n' \
    > "${_cdir}/http__blog_curryxu_com_login_next__2Faccount"

  # 4. account-redirect（/account → 302）
  printf '302\nLocation: %s\n' "$_account_loc" \
    > "${_cdir}/https__blog_curryxu_com_account"

  # 5. login-page（/login → 200）
  printf '200\n' > "${_cdir}/https__blog_curryxu_com_login"

  # 6. register-page（/register → 200）
  printf '200\n' > "${_cdir}/https__blog_curryxu_com_register"
}

# ================================================================
# 用例 35：（支撑）deploy.sh all / 顺序是 infra → secrets → release → status → smoke
# ================================================================
begin_case "（支撑）deploy.sh all / 顺序是 infra → secrets → release → status → smoke"

git_dir="${_CASE_DIR}/repo"
_make_git_repo "$git_dir"
_sha35="$(git -C "$git_dir" rev-parse --short=8 HEAD)"

# --- infra.sh 响应（已有栈 = CREATE_COMPLETE）
_setup_infra_responses "CREATE_COMPLETE" "yes" "" "no" "no"

# --- secrets.sh 响应（已有密钥，值相同）
set_resp "secretsmanager__get_secret_value" "s3cr3t_v4lu3"
printf '%s\n' "s3cr3t_v4lu3" > "${_CASE_DIR}/auth-key.local"

# --- release.sh 额外响应（base 栈已有 4 次 describe-stacks，接下来用 .5~.8）
set_resp "cloudformation__describe_stacks__curryxu-blog-base.5" "CREATE_COMPLETE"
set_resp "cloudformation__describe_stacks__curryxu-blog-base.6" "mysecretary"
set_resp "cloudformation__describe_stacks__curryxu-blog-base.7" "subnet-aaa111,subnet-bbb222"
set_resp "cloudformation__describe_stacks__curryxu-blog-base.8" \
  "111111111111.dkr.ecr.ap-southeast-1.amazonaws.com/curryxu-blog-web"

set_resp "secretsmanager__describe_secret" \
  "arn:aws:secretsmanager:ap-southeast-1:111111111111:secret:curryxu-blog/auth-service-key-abc"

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
set_resp "cloudformation__describe_stacks__curryxu-blog-base.9" "CREATE_COMPLETE"
set_resp "cloudformation__describe_stacks__curryxu-blog-app.3" "CREATE_COMPLETE"
set_resp "cloudformation__describe_stacks__curryxu-blog-ci.1" \
  "Stack with id curryxu-blog-ci does not exist" "1"
set_resp "cloudformation__describe_stacks__curryxu-blog-app.4" "sha-abc123"
set_resp "ecs__describe_services__mysecretary.4" "1	1"

# lookup_shared_alb for status（mysecretary-base 还需要 4 次 describe-stacks，接 .5~.8）
# 以及 describe-load-balancers 的 .3、.4（infra.sh 用了 .1、.2）
set_resp "elbv2__describe_load_balancers__fake-alb-arn.3" \
  "alb.example.com	ALBZONEID123	vpc-abc123	fake-alb-arn	mysecretary-alb"
set_resp "elbv2__describe_load_balancers__fake-alb-arn.4" "subnet-aaa111	subnet-bbb222"
set_resp "cloudformation__describe_stacks__mysecretary-base.5" "CREATE_COMPLETE"
set_resp "cloudformation__describe_stacks__mysecretary-base.6" "mysecretary"
set_resp "cloudformation__describe_stacks__mysecretary-base.7" "fake-alert-topic-arn"
set_resp "cloudformation__describe_stacks__mysecretary-base.8" "fake-secretary-tg-arn"

set_resp "elbv2__describe_listeners__fake-listener-arn.3" "fake-secretary-tg-arn"
set_resp "elbv2__describe_listener_certificates__fake-listener-arn.3" "2"
set_resp "elbv2__describe_rules__fake-listener-arn.4" "3"
set_resp "elbv2__describe_target_health__fake-secretary-tg-arn" "healthy	fake-task-ip"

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
  AUTH_KEY_FILE="${_CASE_DIR}/auth-key.local" \
  bash "${DEPLOY_DIR}/deploy.sh" all >/dev/null 2>&1 || rc=$?

assert_exit "$rc" 0
# 顺序：infra（lookup_shared_alb）→ secrets（get-secret-value）→ release（ecr describe-images）→ release/status（ecs describe-services）
assert_line_order \
  "^aws cloudformation describe-stack-resource" \
  "^aws secretsmanager get-secret-value" \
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
# 用例 40：（支撑）account-redirect / Location 带 0.0.0.0 时判失败
# ================================================================
begin_case "（支撑）account-redirect / Location 带 0.0.0.0 时判失败"

_curl_dir40="${_CASE_DIR}/curl"
_setup_smoke_responses "$_curl_dir40" "200" "max-age=31536000" \
  "https://0.0.0.0/login?next=%2Faccount"

rc=0
output="$(PATH="$(_run_path)" \
  FAKE_LOG="$_CASE_LOG" FAKE_CURL_DIR="$_curl_dir40" \
  bash "${DEPLOY_DIR}/smoke.sh" 2>&1)" || rc=$?

if [ "$rc" -eq 0 ]; then
  _fail "0.0.0.0 时 smoke 应以非 0 退出，实际退出码 0"
fi
assert_contains "$output" "account-redirect"
assert_contains "$output" "0.0.0.0"

end_case

# ================================================================
# 用例 41：（支撑）account-redirect / Location 带端口时判失败
# ================================================================
begin_case "（支撑）account-redirect / Location 带端口时判失败"

_curl_dir41="${_CASE_DIR}/curl"
_setup_smoke_responses "$_curl_dir41" "200" "max-age=31536000" \
  "https://blog.curryxu.com:3000/login?next=%2Faccount"

rc=0
output="$(PATH="$(_run_path)" \
  FAKE_LOG="$_CASE_LOG" FAKE_CURL_DIR="$_curl_dir41" \
  bash "${DEPLOY_DIR}/smoke.sh" 2>&1)" || rc=$?

if [ "$rc" -eq 0 ]; then
  _fail "含端口时 smoke 应以非 0 退出，实际退出码 0"
fi
assert_contains "$output" "account-redirect"
assert_contains "$output" "端口"

end_case

# ================================================================
# 用例 42：（支撑）http-redirect / 非 301 时判失败
# ================================================================
begin_case "（支撑）http-redirect / 非 301 时判失败"

_curl_dir42="${_CASE_DIR}/curl"
_setup_smoke_responses "$_curl_dir42"
# 覆盖 http-redirect 响应为 302
printf '302\nLocation: https://blog.curryxu.com/login?next=%%2Faccount\n' \
  > "${_curl_dir42}/http__blog_curryxu_com_login_next__2Faccount"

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
printf '301\nLocation: %s\n' 'https://blog.curryxu.com:443/login?next=%2Faccount' \
  > "${_curl_dir42a}/http__blog_curryxu_com_login_next__2Faccount"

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
  'https://blog.curryxu.com:8443/login?next=%2Faccount' \
  'https://other.curryxu.com/login?next=%2Faccount' \
  'https://blog.curryxu.com/account' \
  'https://blog.curryxu.com/login?next=%2Fother' \
  'http://blog.curryxu.com:443/login?next=%2Faccount' \
  'https://blog.curryxu.com:443/account' \
  'https://blog.curryxu.com/login?next=%2Faccount:443' \
  ''; do
  printf '301\nLocation: %s\n' "$_loc42b" \
    > "${_curl_dir42b}/http__blog_curryxu_com_login_next__2Faccount"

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
set_resp "secretsmanager__get_secret_value" "s3cr3t_v4lu3"
printf '%s\n' "s3cr3t_v4lu3" > "${_CASE_DIR}/auth-key.local"
set_resp "cloudformation__describe_stacks__curryxu-blog-base.5" "CREATE_COMPLETE"
set_resp "cloudformation__describe_stacks__curryxu-blog-base.6" "mysecretary"
set_resp "cloudformation__describe_stacks__curryxu-blog-base.7" "subnet-aaa111,subnet-bbb222"
set_resp "cloudformation__describe_stacks__curryxu-blog-base.8" \
  "111111111111.dkr.ecr.ap-southeast-1.amazonaws.com/curryxu-blog-web"
set_resp "secretsmanager__describe_secret" \
  "arn:aws:secretsmanager:ap-southeast-1:111111111111:secret:curryxu-blog/auth-service-key-abc"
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
set_resp "cloudformation__describe_stacks__curryxu-blog-base.9" "CREATE_COMPLETE"
set_resp "cloudformation__describe_stacks__curryxu-blog-app.3" "CREATE_COMPLETE"
set_resp "cloudformation__describe_stacks__curryxu-blog-ci.1" \
  "Stack with id curryxu-blog-ci does not exist" "1"
set_resp "cloudformation__describe_stacks__curryxu-blog-app.4" "sha-abc123"
set_resp "ecs__describe_services__mysecretary.4" "1	1"
set_resp "elbv2__describe_load_balancers__fake-alb-arn.3" \
  "alb.example.com	ALBZONEID123	vpc-abc123	fake-alb-arn	mysecretary-alb"
set_resp "elbv2__describe_load_balancers__fake-alb-arn.4" "subnet-aaa111	subnet-bbb222"
set_resp "cloudformation__describe_stacks__mysecretary-base.5" "CREATE_COMPLETE"
set_resp "cloudformation__describe_stacks__mysecretary-base.6" "mysecretary"
set_resp "cloudformation__describe_stacks__mysecretary-base.7" "fake-alert-topic-arn"
set_resp "cloudformation__describe_stacks__mysecretary-base.8" "fake-secretary-tg-arn"
set_resp "elbv2__describe_listeners__fake-listener-arn.3" "fake-secretary-tg-arn"
set_resp "elbv2__describe_listener_certificates__fake-listener-arn.3" "2"
set_resp "elbv2__describe_rules__fake-listener-arn.4" "3"
set_resp "elbv2__describe_target_health__fake-secretary-tg-arn" "healthy	fake-task-ip"
_make_deploy_env "$_CASE_DIR"

rc=0
output="$(PATH="$(_run_path)" \
  FAKE_LOG="$_CASE_LOG" FAKE_RESPONSES="$_CASE_RESPONSES" \
  DEPLOY_REPO_ROOT="$git_dir44" POLL_INTERVAL=0 \
  DEPLOY_ENV_FILE="${_CASE_DIR}/deploy.local.env" \
  AUTH_KEY_FILE="${_CASE_DIR}/auth-key.local" \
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
set_resp "secretsmanager__get_secret_value" "s3cr3t_v4lu3"
printf '%s\n' "s3cr3t_v4lu3" > "${_CASE_DIR}/auth-key.local"
set_resp "cloudformation__describe_stacks__curryxu-blog-base.5" "CREATE_COMPLETE"
set_resp "cloudformation__describe_stacks__curryxu-blog-base.6" "mysecretary"
set_resp "cloudformation__describe_stacks__curryxu-blog-base.7" "subnet-aaa111,subnet-bbb222"
set_resp "cloudformation__describe_stacks__curryxu-blog-base.8" \
  "111111111111.dkr.ecr.ap-southeast-1.amazonaws.com/curryxu-blog-web"
set_resp "secretsmanager__describe_secret" \
  "arn:aws:secretsmanager:ap-southeast-1:111111111111:secret:curryxu-blog/auth-service-key-abc"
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
set_resp "cloudformation__describe_stacks__curryxu-blog-base.9" "CREATE_COMPLETE"
set_resp "cloudformation__describe_stacks__curryxu-blog-app.3" "CREATE_COMPLETE"
set_resp "cloudformation__describe_stacks__curryxu-blog-ci.1" \
  "Stack with id curryxu-blog-ci does not exist" "1"
set_resp "cloudformation__describe_stacks__curryxu-blog-app.4" "sha-abc123"
set_resp "ecs__describe_services__mysecretary.4" "1	1"
set_resp "elbv2__describe_load_balancers__fake-alb-arn.3" \
  "alb.example.com	ALBZONEID123	vpc-abc123	fake-alb-arn	mysecretary-alb"
set_resp "elbv2__describe_load_balancers__fake-alb-arn.4" "subnet-aaa111	subnet-bbb222"
set_resp "cloudformation__describe_stacks__mysecretary-base.5" "CREATE_COMPLETE"
set_resp "cloudformation__describe_stacks__mysecretary-base.6" "mysecretary"
set_resp "cloudformation__describe_stacks__mysecretary-base.7" "fake-alert-topic-arn"
set_resp "cloudformation__describe_stacks__mysecretary-base.8" "fake-secretary-tg-arn"
set_resp "elbv2__describe_listeners__fake-listener-arn.3" "fake-secretary-tg-arn"
set_resp "elbv2__describe_listener_certificates__fake-listener-arn.3" "2"
set_resp "elbv2__describe_rules__fake-listener-arn.4" "3"
set_resp "elbv2__describe_target_health__fake-secretary-tg-arn" "healthy	fake-task-ip"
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
  AUTH_KEY_FILE="${_CASE_DIR}/auth-key.local" \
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
printf '{"owner":{"id":363370841},"id":1234567890}' \
  > "${_gh_dir46}/repos__CurryXuXiaoGang__curryxu"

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
  "GitHubSubject=repo:CurryXuXiaoGang@363370841/curryxu@1234567890:environment:production"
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
  > "${_gh_dir47}/repos__CurryXuXiaoGang__curryxu"
printf '1' > "${_gh_dir47}/repos__CurryXuXiaoGang__curryxu.rc"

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
_valid49="all infra secrets release rollback restart status smoke ci-role"
grep -oE 'deploy/deploy\.sh [a-z][a-z0-9_-]*' "$_readme49" \
  | sed 's|deploy/deploy\.sh ||' | sort -u > "${_CASE_DIR}/readme_subcmds.txt" || true
while IFS= read -r _sc; do
  _ok49=0
  for _v49 in $_valid49; do [ "$_sc" = "$_v49" ] && _ok49=1 && break; done
  [ "$_ok49" -eq 1 ] || _fail "README 引用了不存在的 deploy.sh 子命令：${_sc}"
done < "${_CASE_DIR}/readme_subcmds.txt"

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
for _kw50 in "nc -w 10" "X-Forwarded-For" "rollback" "MemoryUtilization" "/health"; do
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

# W6：验收清单的账号流程与站点一致，并警告必须用专门的测试邮箱
for _kw52 in "验证码" "退出登录" "测试邮箱" "同时注销"; do
  grep -q "$_kw52" "$_accept52" || _fail "README 验收清单缺少：${_kw52}"
done
grep -q '点击链接' "$_accept52" && _fail "README 验收清单仍写「点击链接」（站点是填邮件里的验证码）"

# W7：首次部署的预期输出来自脚本真实输出；第 1 步写成具体步骤
grep -q '\[INFO\]' "$_first52" && _fail "README 首次部署仍写脚本不会输出的 [INFO]"
for _kw52 in "secrets.local.yaml" "trusted_client_ip_keys" "受信访客 IP 通道"; do
  grep -q "$_kw52" "$_first52" || _fail "README 首次部署第 1 步缺少：${_kw52}"
done
for _pair52 in "infra.sh:部署完成" "secrets.sh:已创建" "release.sh:发布完成" "status.sh:服务任务数：运行"; do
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

# N2：限流归属一步只证明限流按来源地址在第 11 次触发；「伪造转发头不改变归属」由离线测试证明，不能记成上线后已验证
_rate52="${_CASE_DIR}/rate_limit.txt"
_readme_section "$_readme52" "### 访客 IP 通道与限流归属" > "$_rate52"
for _kw52 in "离线" "client-ip.test.ts" "rate-limit-headers.spec.ts" "受信访客 IP 通道"; do
  grep -qF -- "$_kw52" "$_rate52" || _fail "README「访客 IP 通道与限流归属」缺少：${_kw52}"
done
for _f52 in "apps/web/src/lib/security/client-ip.test.ts" "apps/web/e2e/rate-limit-headers.spec.ts"; do
  [ -f "${REPO_ROOT}/${_f52}" ] || _fail "README 引用的离线测试 ${_f52} 不存在"
done

end_case

# ================================================================
# 结果汇总
# ================================================================
printf '\n--- 测试结果：通过 %d / 失败 %d ---\n' "$_PASS" "$_FAIL"
if [ "$_FAIL" -gt 0 ]; then
  exit 1
fi
exit 0
