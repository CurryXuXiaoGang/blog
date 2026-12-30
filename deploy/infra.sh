#!/usr/bin/env bash
# 部署 curryxu-blog-base 栈（有状态、很少变动）。
# 接入共用 ALB（mysecretary-alb）：在部署前后各拍一次监听器快照，
# 确认默认动作与博客以外的规则完全没变、博客规则存在、已有证书都还在（首次部署只多 1 张）。
# 可重复运行：没有变化就什么都不改并以 0 退出。
set -euo pipefail
# shellcheck source=lib/common.sh
. "$(dirname "$0")/lib/common.sh"

# 作者账号编号写进 SSM（只在参数还不存在时提示输入）。成功后置 AUTHOR_PARAMETER_EXISTS=true|false。
# 编号不打印、不进任何命令的参数（printf 是 shell 内置命令），只经标准输入交给 aws。
ensure_author_parameter() {
  local out rc=0 value=""
  out="$(aws ssm get-parameter --name "$AUTHOR_PARAMETER_NAME" \
    --query Parameter.Name --output text 2>&1)" || rc=$?
  if [ "$rc" -eq 0 ]; then
    AUTHOR_PARAMETER_EXISTS=true
    return 0
  fi
  case "$out" in
    *ParameterNotFound*) ;;
    *) die "查询参数 ${AUTHOR_PARAMETER_NAME} 失败：${out}" ;;
  esac

  cat >&2 <<EOF
作者账号编号还没有写入（SSM 参数 ${AUTHOR_PARAMETER_NAME}）。查法：
  1. 浏览器打开 https://curryxu.com/login 登录。
  2. 在同一浏览器的地址栏直接输入 https://curryxu.com/api/auth/session 回车（从别的网站点链接过去会得到 anonymous）。
  3. 页面显示的 JSON 里 status 是 active，user.id 就是编号。内容含邮箱，不要截图外传。
EOF
  printf '请输入编号（只有数字，输入时不显示；直接回车跳过）：' >&2
  # 读到 EOF 时 read 返回非 0：什么都没读到就按跳过处理；数字后面没有换行时内容已读进 value，照常写入
  read -r -s value || true
  printf '\n' >&2

  if [ -z "$value" ]; then
    warn "没有写入作者账号编号：写作接口会拒绝所有请求，公开页面不受影响。"
    warn "以后要写入：重新运行 deploy/deploy.sh infra，再重跑一次发布（deploy 工作流）。"
    AUTHOR_PARAMETER_EXISTS=false
    return 0
  fi
  case "$value" in
    *[!0123456789]*) rc=1 ;;
    *) rc=0 ;;
  esac
  if [ "$rc" -ne 0 ] || [ "${#value}" -gt 20 ]; then
    die "作者账号编号只能是 1 到 20 位数字。没有写入参数，也没有部署；请重新运行 deploy/deploy.sh infra。"
  fi

  # 不带 --overwrite：已有的值不覆盖。错误信息里如果带着编号，遮掉再打印
  out="$(printf '%s' "$value" | aws ssm put-parameter \
    --name "$AUTHOR_PARAMETER_NAME" \
    --type SecureString \
    --value file:///dev/stdin \
    --tags "Key=Project,Value=${PROJECT_NAME}" 2>&1)" ||
    die "写入参数 ${AUTHOR_PARAMETER_NAME} 失败，没有部署：${out//$value/***}"
  aws ssm get-parameter --name "$AUTHOR_PARAMETER_NAME" \
    --query Parameter.Name --output text >/dev/null ||
    die "写入后查不到参数 ${AUTHOR_PARAMETER_NAME}，没有部署。"
  log "作者账号编号已写入 ${AUTHOR_PARAMETER_NAME}"
  AUTHOR_PARAMETER_EXISTS=true
}

main() {
  load_config
  preflight

  [ -n "$BUDGET_EMAIL" ] ||
    die "deploy.local.env 里缺少 BUDGET_EMAIL（预算告警的收件邮箱）。参考 deploy.example.env。"

  # ----------------------------------------------------------------
  # 1. 只读查询「我的秘书」栈与共用 ALB
  # ----------------------------------------------------------------
  lookup_shared_alb

  # 后端用的共用数据库值：只有本脚本读（status.sh 不需要，所以不放进 lookup_shared_alb）
  local db_endpoint db_secret_arn db_sg_id
  db_endpoint="$(shared_output DbEndpoint)"
  db_secret_arn="$(shared_output BlogDbSecretArn)"
  db_sg_id="$(shared_output DbSecurityGroupId)"

  # ----------------------------------------------------------------
  # 2. 核查 80 监听器跳转到 HTTPS
  #    443 默认动作指向哪里不限，由部署前后的快照对比保证博客不改它
  # ----------------------------------------------------------------
  log "核查共用 ALB 监听器配置"

  # 取所有监听器（443 和 80）
  local listeners_raw
  listeners_raw="$(aws elbv2 describe-listeners \
    --load-balancer-arn "$ALB_ARN" \
    --query 'Listeners[].[ListenerArn,Port]' \
    --output text)"

  # 找 80 监听器并核查它是 HTTP_301 重定向到 HTTPS 443
  local http_listener_arn
  http_listener_arn="$(printf '%s\n' "$listeners_raw" | awk '$2 == "80" {print $1}' | head -1)"
  [ -n "$http_listener_arn" ] ||
    die "共用 ALB 上找不到端口 80 的监听器（请确认「我的秘书」的 base 栈已部署）。"

  local http_action_raw
  http_action_raw="$(aws elbv2 describe-listeners \
    --listener-arn "$http_listener_arn" \
    --query 'Listeners[0].DefaultActions[0].[Type,RedirectConfig.Port,RedirectConfig.Protocol,RedirectConfig.StatusCode]' \
    --output text)"

  local http_type http_port http_proto http_status
  http_type="$(printf '%s' "$http_action_raw"   | awk '{print $1}')"
  http_port="$(printf '%s' "$http_action_raw"   | awk '{print $2}')"
  http_proto="$(printf '%s' "$http_action_raw"  | awk '{print $3}')"
  http_status="$(printf '%s' "$http_action_raw" | awk '{print $4}')"

  if [ "$http_type" != "redirect" ] || [ "$http_port" != "443" ] || \
     [ "$http_proto" != "HTTPS" ] || [ "$http_status" != "HTTP_301" ]; then
    die "80 监听器的默认动作不是 HTTP_301 重定向到 HTTPS 443（实际：type=${http_type} port=${http_port} proto=${http_proto} status=${http_status}）。请检查共用 ALB 的 80 监听器配置。"
  fi

  # ----------------------------------------------------------------
  # 3. 核查监听器规则：优先级无冲突，无重名 host-header 规则
  # ----------------------------------------------------------------
  local existing_rules
  existing_rules="$(aws elbv2 describe-rules \
    --listener-arn "$LISTENER_ARN" \
    --query 'Rules[].[Priority,Conditions[0].Field,Conditions[0].Values[0]]' \
    --output text)"

  # 确定要使用的优先级（已有栈则沿用，否则用默认 100）。
  # 没有给它配置项：设计里它只是「确认无冲突后传入」的参数；冲突是不该出现的异常状态
  # （监听器上现有「我的秘书」的规则 110、111，不占 100），应该停下来查清占用者，而不是靠一个从没被用过的开关绕开。
  local blog_status
  blog_status="$(stack_status "$BASE_STACK")"

  local priority
  if is_stack_ready "$blog_status"; then
    # 已有栈：沿用现有优先级
    priority="$(stack_parameter "$BASE_STACK" ListenerRulePriority)"
    log "复用栈 ${BASE_STACK} 现有优先级 ${priority}"
  else
    priority="100"
  fi

  # 检查优先级冲突（排除默认规则 65535）
  if printf '%s\n' "$existing_rules" | awk -v p="$priority" '$1 == p {found=1} END {exit !found}' 2>/dev/null; then
    if ! is_stack_ready "$blog_status"; then
      die "优先级 ${priority} 已被共用监听器上的另一条规则占用。先查清是谁加的：
  aws elbv2 describe-rules --listener-arn ${LISTENER_ARN} --query 'Rules[].[Priority,RuleArn,Actions[0].TargetGroupArn]'
确认它与博客无关后，由 owner 决定新的优先级，并改 deploy/infra.sh 里新栈的默认值（目前是 ${priority}）；脚本没有为它提供配置项。"
    fi
  fi

  # 检查是否已有 host-header 匹配 blog.curryxu.com 的规则（非博客自己的）
  # 用 grep -F 做固定字符串匹配，避免域名中的点被当作正则通配符
  if printf '%s\n' "$existing_rules" | grep "host-header" | grep -qF "${DOMAIN_NAME}"; then
    if ! is_stack_ready "$blog_status"; then
      die "监听器上已有匹配 ${DOMAIN_NAME} 的主机名规则，但博客栈 ${BASE_STACK} 不存在。请先清理该规则。"
    fi
  fi

  # ----------------------------------------------------------------
  # 4. 查托管区与 DNS 记录冲突
  # ----------------------------------------------------------------
  local zone_line zone_id zone_name
  zone_line="$(aws route53 list-hosted-zones-by-name \
    --dns-name "$HOSTED_ZONE_NAME" --max-items 1 \
    --query 'HostedZones[0].[Id,Name]' --output text)"
  zone_id="$(printf '%s' "$zone_line"   | awk '{print $1}')"
  zone_name="$(printf '%s' "$zone_line" | awk '{print $2}')"
  [ "$zone_name" = "${HOSTED_ZONE_NAME}." ] ||
    die "在 Route 53 里找不到域名 ${HOSTED_ZONE_NAME} 的托管区。请先确认域名已注册、托管区已创建。"
  zone_id="${zone_id##*/}"

  # 检查 blog.curryxu.com 是否已有 DNS 记录（仅在博客栈不存在时才是问题）
  if ! is_stack_ready "$blog_status"; then
    local existing_records
    existing_records="$(aws route53 list-resource-record-sets \
      --hosted-zone-id "$zone_id" \
      --query "ResourceRecordSets[?Name=='${DOMAIN_NAME}.'].[Name]" \
      --output text)"
    if [ -n "$existing_records" ] && [ "$existing_records" != "None" ]; then
      die "托管区里已有 ${DOMAIN_NAME} 的 DNS 记录，但博客栈不存在。请先删除该记录或确认是否是残留数据。"
    fi
  fi

  # ----------------------------------------------------------------
  # 5. 成本分配标签检查
  # ----------------------------------------------------------------
  local tag_active create_budget
  tag_active="$(aws ce list-cost-allocation-tags \
    --status Active --tag-keys Project \
    --query 'CostAllocationTags[?TagKey==`Project`].Status | [0]' \
    --output text)"

  if [ -z "$tag_active" ] || [ "$tag_active" = "None" ] || [ "$tag_active" != "Active" ]; then
    warn "成本分配标签 Project 尚未激活。"
    warn "请到「账单与成本管理 → 成本分配标签」激活用户定义标签 Project，"
    warn "激活后重新运行本脚本即可建立预算（本次以 CreateBudget=false 部署其余资源）。"
    create_budget="false"
  else
    create_budget="true"
  fi

  # ----------------------------------------------------------------
  # 作者账号参数：只读检查都过了才提示输入；放在部署前快照之前
  # ----------------------------------------------------------------
  ensure_author_parameter

  # ----------------------------------------------------------------
  # 6. 整理栈状态，部署
  # ----------------------------------------------------------------
  prepare_stack "$BASE_STACK"

  # 博客自己的规则不参与对比：部署可能替换它（ARN 会变），所以新旧 ARN 都要记下
  local old_rule_arn=""
  if is_stack_ready "$blog_status"; then
    old_rule_arn="$(stack_output "$BASE_STACK" ListenerRuleArn)"
    require_value "$old_rule_arn" "栈 ${BASE_STACK} 的输出 ListenerRuleArn"
  fi

  log "拍摄部署前的监听器快照"
  local snap_before
  snap_before="$(listener_snapshot)" || die "拍不到部署前的监听器快照，没有部署。"

  if [ -n "$AGENT_UPLOADER_USER" ]; then
    log "机器人投递：开给 IAM 用户 ${AGENT_UPLOADER_USER}"
  else
    log "机器人投递：没有设置 AGENT_UPLOADER_USER，这次不开；原来开着的会关掉"
  fi
  log "部署栈 ${BASE_STACK}（首次约 5–10 分钟，之后没有变化就是几秒）"
  cfn_deploy "$BASE_STACK" "$DEPLOY_DIR/cfn/base.yaml" \
    "ProjectName=${PROJECT_NAME}" \
    "DomainName=${DOMAIN_NAME}" \
    "HostedZoneId=${zone_id}" \
    "VpcId=${VPC_ID}" \
    "AlbListenerArn=${LISTENER_ARN}" \
    "AlbDnsName=${ALB_DNS}" \
    "AlbCanonicalHostedZoneId=${ALB_ZONE_ID}" \
    "AlbSecurityGroupId=${ALB_SG_ID}" \
    "AlbSubnetIds=${ALB_SUBNETS}" \
    "AlbFullName=${ALB_FULL_NAME}" \
    "ListenerRulePriority=${priority}" \
    "ClusterName=${SECRETARY_CLUSTER}" \
    "AlertTopicArn=${SECRETARY_ALERT_TOPIC}" \
    "BudgetEmail=${BUDGET_EMAIL}" \
    "BudgetLimitUsd=${BUDGET_LIMIT_USD}" \
    "CreateBudget=${create_budget}" \
    "DbEndpoint=${db_endpoint}" \
    "BlogDbSecretArn=${db_secret_arn}" \
    "DbSecurityGroupId=${db_sg_id}" \
    "AuthorParameterExists=${AUTHOR_PARAMETER_EXISTS}" \
    "AgentUploaderUser=${AGENT_UPLOADER_USER}"

  # ----------------------------------------------------------------
  # 7. 部署后快照对比（默认动作、已有规则与证书不变，博客规则存在）
  #    快照里有规则条件（含回源密钥）：只比较，任何日志都不打印它
  # ----------------------------------------------------------------
  local listener_rule_arn
  listener_rule_arn="$(stack_output "$BASE_STACK" ListenerRuleArn)" || listener_rule_arn=""
  # 读不到就没法核对：不能当成「规则缺失」，更不能据此建议删栈
  case "$listener_rule_arn" in
    "" | None)
      die "读不到栈 ${BASE_STACK} 的输出 ListenerRuleArn，部署后的监听器核对没法做。请重新运行 deploy/deploy.sh infra。重跑以那时的状态为基准，本次部署前后有没有变化要另外人工核对。"
      ;;
  esac

  # 生成回退提示（用于异常时打印）
  local blog_rule_missing=""
  _rollback_hint() {
    warn "博客基础栈已部署，但监听器状态异常。如需回退："
    warn "  秒级回退（只删博客规则）："
    if [ -n "$blog_rule_missing" ]; then
      warn "    博客规则现在不在监听器上，没有可删的。"
    else
      warn "    aws elbv2 delete-rule --rule-arn ${listener_rule_arn}"
    fi
    warn "  完整回退：先删 curryxu-blog-app 栈，再删 curryxu-blog-ci 栈（如果有），最后删 curryxu-blog-base 栈（见 deploy/README.md「删除顺序」）"
  }

  log "拍摄部署后的监听器快照"
  local snap_after
  snap_after="$(listener_snapshot)" || {
    _rollback_hint
    die "部署后拍不到监听器快照，无法确认默认动作与已有规则没变。"
  }

  if ! printf '%s\n' "$snap_after" |
    awk -F'\t' -v new="$listener_rule_arn" '$1 == new {found = 1} END {exit !found}'; then
    blog_rule_missing=1
  fi

  # 快照里的证书行 / 去掉证书和博客规则后的其余部分；都排序，不依赖 API 返回顺序
  _certs_of() { printf '%s\n' "$1" | awk -F'\t' '$1 == "cert"' | sort; }
  _without_blog() {
    printf '%s\n' "$1" | awk -F'\t' -v old="$old_rule_arn" -v new="$listener_rule_arn" \
      '$1 != "cert" && !(old != "" && $1 == old) && $1 != new' | sort
  }

  local rest_before rest_after
  rest_before="$(_without_blog "$snap_before")"
  rest_after="$(_without_blog "$snap_after")"
  if [ "$rest_before" != "$rest_after" ]; then
    _rollback_hint
    die "部署后 443 监听器的默认动作或已有规则与部署前不同，请检查并回退。"
  fi

  if [ -n "$blog_rule_missing" ]; then
    warn "监听器上没有博客规则。如果它是被人手工删掉的，重跑 infra 不会补回来（模板没变，CloudFormation 不会动它）。"
    warn "  恢复办法：按 deploy/README.md「删除顺序」删掉 app、ci、base 栈，再运行 deploy/deploy.sh all 重建（用 CI 发布的话再运行 deploy/deploy.sh ci-role）。"
    warn "  注意：重建期间博客下线，ECR 里的旧镜像随 base 栈一起删除。"
    die "部署后监听器上找不到博客的规则。"
  fi

  # 证书：部署前的每一张都还在；首次部署正好多一张，重复运行不多
  local certs_before certs_after removed added expected_added=1
  certs_before="$(_certs_of "$snap_before")"
  certs_after="$(_certs_of "$snap_after")"
  removed="$(comm -23 <(printf '%s\n' "$certs_before") <(printf '%s\n' "$certs_after") | awk 'NF {n++} END {print n + 0}')"
  added="$(comm -13 <(printf '%s\n' "$certs_before") <(printf '%s\n' "$certs_after") | awk 'NF {n++} END {print n + 0}')"
  if is_stack_ready "$blog_status"; then
    expected_added=0
  fi
  if [ "$removed" != "0" ] || [ "$added" != "$expected_added" ]; then
    _rollback_hint
    die "部署后监听器的证书不符预期：少了或变了 ${removed} 张，多了 ${added} 张（应多 ${expected_added} 张）。"
  fi

  log "栈 ${BASE_STACK} 部署完成。监听器快照正常（默认动作与已有规则未变，已有证书都在，新增 ${added} 张）。"
}

main "$@"
