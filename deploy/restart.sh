#!/usr/bin/env bash
# 滚动重启服务（不换镜像）。
# 新任务通过健康检查后才替换旧任务；新任务起不来会自动回滚，脚本以非 0 退出。
set -euo pipefail
# shellcheck source=lib/common.sh
. "$(dirname "$0")/lib/common.sh"

main() {
  load_config
  preflight

  # 确认 app 栈就绪
  local app_status
  app_status="$(stack_status "$APP_STACK")"
  is_stack_ready "$app_status" ||
    die "应用栈 ${APP_STACK} 的状态是 ${app_status}。请先运行 deploy/release.sh。"

  # 记录重启前的主部署 ID，用于后面判断是否被回滚
  local before
  before="$(primary_deployment_id)"
  log "滚动重启服务 ${WEB_SERVICE_NAME}（当前部署 ${before}）"

  aws ecs update-service \
    --cluster "$CLUSTER_NAME" --service "$WEB_SERVICE_NAME" \
    --force-new-deployment >/dev/null

  aws ecs wait services-stable \
    --cluster "$CLUSTER_NAME" --services "$WEB_SERVICE_NAME" ||
    {
      report_failed_rollout
      die "服务没有在预期时间内稳定。"
    }

  local after
  after="$(primary_deployment_id)"
  if [ "$after" = "$before" ]; then
    report_failed_rollout
    die "重启失败：服务回到了重启之前的部署（新任务没能通过健康检查，已自动回滚）。"
  fi

  local task_definition
  task_definition="$(aws ecs describe-services \
    --cluster "$CLUSTER_NAME" --services "$WEB_SERVICE_NAME" \
    --query 'services[0].taskDefinition' --output text)"
  service_on_release "$task_definition" ||
    die "重启后服务的部署状态不对，请运行 deploy/status.sh 查看。"

  log "重启完成：新部署 ${after}，$(aws ecs describe-services \
    --cluster "$CLUSTER_NAME" --services "$WEB_SERVICE_NAME" \
    --query 'services[0].[runningCount,desiredCount]' --output text \
    | awk '{print "运行 " $1 " / 期望 " $2}') 个任务"
}

main "$@"
