#!/usr/bin/env bash
# 只读：打印三个栈的状态、当前镜像标签、任务运行/期望数、
# 监听器快照（默认 TG、证书数、规则数）、目标组健康目标数、访问地址、/healthz 状态码。
set -euo pipefail
# shellcheck source=lib/common.sh
. "$(dirname "$0")/lib/common.sh"

main() {
  load_config
  preflight

  # 三个栈状态
  local base_status app_status ci_status
  base_status="$(stack_status "$BASE_STACK")"
  app_status="$(stack_status "$APP_STACK")"
  ci_status="$(stack_status "$CI_STACK")"

  echo
  echo "====== curryxu-blog 部署状态 ======"
  printf '基础栈 %-30s：%s\n' "$BASE_STACK" "$base_status"
  printf '应用栈 %-30s：%s\n' "$APP_STACK"  "$app_status"
  printf 'CI 栈  %-30s：%s\n' "$CI_STACK"   "$ci_status"

  # 当前镜像标签与任务数
  if is_stack_ready "$app_status"; then
    local img_tag
    img_tag="$(stack_parameter "$APP_STACK" WebImageTag)"
    printf '当前镜像标签：%s\n' "$img_tag"

    local counts
    counts="$(aws ecs describe-services \
      --cluster "$CLUSTER_NAME" --services "$WEB_SERVICE_NAME" \
      --query 'services[0].[runningCount,desiredCount]' --output text 2>/dev/null || true)"
    if [ -n "$counts" ]; then
      printf '服务任务数：运行 %s / 期望 %s\n' \
        "$(printf '%s' "$counts" | awk '{print $1}')" \
        "$(printf '%s' "$counts" | awk '{print $2}')"
    fi
  fi

  # 监听器快照与「我的秘书」目标组健康
  if is_stack_ready "$base_status"; then
    lookup_shared_alb

    local snap
    snap="$(listener_snapshot)"
    printf '监听器快照：%s\n' "$snap"

    local healthy_count
    healthy_count="$(aws elbv2 describe-target-health \
      --target-group-arn "$SECRETARY_TG_ARN" \
      --query 'TargetHealthDescriptions[?TargetHealth.State==`healthy`] | length(@)' \
      --output text 2>/dev/null || printf '0')"
    printf '「我的秘书」目标组健康目标数：%s\n' "$healthy_count"
  fi

  # 访问地址
  printf '访问地址：https://%s\n' "$DOMAIN_NAME"

  # GET /healthz（tolerate curl failure）
  if is_stack_ready "$base_status" && is_stack_ready "$app_status"; then
    local code
    code="$(curl -s -m 10 -o /dev/null -w '%{http_code}' \
      "https://${DOMAIN_NAME}/healthz" 2>/dev/null || printf 'curl-failed')"
    printf 'GET /healthz：%s\n' "${code:-无响应}"
  fi

  echo "=================================="
}

main "$@"
