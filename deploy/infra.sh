#!/usr/bin/env bash
# 部署 curryxu-blog-base 栈（有状态、很少变动）。
# 接入共用 ALB（mysecretary-alb）：在部署前后各拍一次监听器快照，
# 确认默认动作不变、只新增 1 条规则和 1 张证书。
# 可重复运行：没有变化就什么都不改并以 0 退出。
set -euo pipefail
# shellcheck source=lib/common.sh
. "$(dirname "$0")/lib/common.sh"

main() {
  load_config
  preflight

  [ -n "$BUDGET_EMAIL" ] ||
    die "deploy.local.env 里缺少 BUDGET_EMAIL（预算告警的收件邮箱）。参考 deploy.example.env。"

  # ----------------------------------------------------------------
  # 1. 只读查询「我的秘书」栈与共用 ALB
  # ----------------------------------------------------------------
  lookup_shared_alb

  # ----------------------------------------------------------------
  # 2. 核查 443 监听器默认动作不会被博客改变
  # ----------------------------------------------------------------
  log "核查共用 ALB 监听器配置"

  # 取所有监听器（443 和 80）
  local listeners_raw
  listeners_raw="$(aws elbv2 describe-listeners \
    --load-balancer-arn "$ALB_ARN" \
    --query 'Listeners[].[ListenerArn,Port,Protocol,DefaultActions[0].Type,DefaultActions[0].TargetGroupArn]' \
    --output text)"

  # 找 443 监听器的默认动作目标组
  local listener_443_tg
  listener_443_tg="$(printf '%s\n' "$listeners_raw" | awk '$2 == "443" {print $5}' | head -1)"

  # 验证 443 默认动作指向「我的秘书」目标组（不能因为博客接入而改变）
  if [ "$listener_443_tg" != "$SECRETARY_TG_ARN" ]; then
    die "443 监听器的默认动作目标组（${listener_443_tg}）与「我的秘书」的 TargetGroupArn（${SECRETARY_TG_ARN}）不一致。请检查共用 ALB 的配置。"
  fi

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
  # （秘书现在没有任何监听器规则），应该停下来查清占用者，而不是靠一个从没被用过的开关绕开。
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
  aws elbv2 describe-rules --listener-arn ${LISTENER_ARN}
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
  # 6. 整理栈状态，部署
  # ----------------------------------------------------------------
  prepare_stack "$BASE_STACK"

  log "拍摄部署前的监听器快照"
  local snap_before
  snap_before="$(listener_snapshot)"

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
    "CreateBudget=${create_budget}"

  # ----------------------------------------------------------------
  # 7. 部署后快照对比（确认默认动作未变，仅多 1 条规则和 1 张证书）
  # ----------------------------------------------------------------
  log "拍摄部署后的监听器快照"
  local snap_after
  snap_after="$(listener_snapshot)"

  # 解析快照字段
  local before_tg before_certs before_rules after_tg after_certs after_rules
  before_tg="$(printf '%s' "$snap_before"    | sed 's/default_tg=\([^ ]*\).*/\1/')"
  before_certs="$(printf '%s' "$snap_before" | sed 's/.*certs=\([^ ]*\).*/\1/')"
  before_rules="$(printf '%s' "$snap_before" | sed 's/.*rules=\([0-9]*\).*/\1/')"
  after_tg="$(printf '%s' "$snap_after"      | sed 's/default_tg=\([^ ]*\).*/\1/')"
  after_certs="$(printf '%s' "$snap_after"   | sed 's/.*certs=\([^ ]*\).*/\1/')"
  after_rules="$(printf '%s' "$snap_after"   | sed 's/.*rules=\([0-9]*\).*/\1/')"

  local listener_rule_arn
  listener_rule_arn="$(stack_output "$BASE_STACK" ListenerRuleArn)" || listener_rule_arn=""

  # 生成回退提示（用于异常时打印）
  _rollback_hint() {
    warn "博客基础栈已部署，但监听器状态异常。如需回退："
    warn "  秒级回退（只删博客规则）："
    if [ -n "$listener_rule_arn" ] && [ "$listener_rule_arn" != "None" ]; then
      warn "    aws elbv2 delete-rule --rule-arn ${listener_rule_arn}"
    else
      warn "    aws elbv2 delete-rule --rule-arn <ListenerRuleArn（查 ${BASE_STACK} 栈输出）>"
    fi
    warn "  完整回退：先删 curryxu-blog-app 栈，再删 curryxu-blog-ci 栈（如果有），最后删 curryxu-blog-base 栈（见 deploy/README.md「删除顺序」）"
  }

  # 检查默认动作目标组未变
  if [ "$before_tg" != "$after_tg" ]; then
    _rollback_hint
    die "部署后 443 监听器的默认动作目标组从 ${before_tg} 变为 ${after_tg}，请检查并回退。"
  fi

  # 计算预期的增量（首次部署 +1；重复运行不变）
  local expected_certs expected_rules
  if is_stack_ready "$blog_status"; then
    # 重复运行：数量不变
    expected_certs="$before_certs"
    expected_rules="$before_rules"
  else
    # 首次部署：+1 证书、+1 规则
    expected_certs=$((before_certs + 1))
    expected_rules=$((before_rules + 1))
  fi

  if [ "$after_certs" != "$expected_certs" ] || [ "$after_rules" != "$expected_rules" ]; then
    _rollback_hint
    die "部署后快照不符预期：证书 ${before_certs}→${after_certs}（期望 ${expected_certs}），规则 ${before_rules}→${after_rules}（期望 ${expected_rules}）。"
  fi

  # ----------------------------------------------------------------
  # 8. 核查「我的秘书」目标组仍有健康目标
  # ----------------------------------------------------------------
  local healthy_count
  healthy_count="$(aws elbv2 describe-target-health \
    --target-group-arn "$SECRETARY_TG_ARN" \
    --query 'TargetHealthDescriptions[?TargetHealth.State==`healthy`] | length(@)' \
    --output text)"

  if [ -z "$healthy_count" ] || [ "$healthy_count" = "0" ] || [ "$healthy_count" = "None" ]; then
    _rollback_hint
    die "部署后「我的秘书」目标组（${SECRETARY_TG_ARN}）没有健康目标！请立即检查「我的秘书」服务是否正常。"
  fi

  log "栈 ${BASE_STACK} 部署完成。监听器快照正常（前：${snap_before}，后：${snap_after}）。"
  log "「我的秘书」目标组健康目标数：${healthy_count}"
}

main "$@"
