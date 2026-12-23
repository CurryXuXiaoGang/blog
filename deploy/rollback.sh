#!/usr/bin/env bash
# 回滚到指定版本（必须已存在于 ECR 仓库中，D16）。
# 其余参数（集群、子网、密钥 ARN、期望任务数、规格、站点与认证地址、代理跳数）从现有栈读取并显式传入，
# 不需要重新指定；回滚只换镜像，不会把线上规格改回模板里的值。
# 用法：deploy/rollback.sh <标签>
set -euo pipefail
# shellcheck source=lib/common.sh
. "$(dirname "$0")/lib/common.sh"

main() {
  local tag="${1:-}"
  [ -n "$tag" ] || die "用法：deploy/rollback.sh <标签>"

  load_config
  preflight

  # 确认 app 栈就绪
  local app_status
  app_status="$(stack_status "$APP_STACK")"
  is_stack_ready "$app_status" ||
    die "应用栈 ${APP_STACK} 的状态是 ${app_status}。请先运行 deploy/release.sh。"

  # 获取 ECR 仓库名（从 base 栈输出 URI 中提取）
  local repo_uri ecr_repo_name
  repo_uri="$(stack_output "$BASE_STACK" WebRepositoryUri)"
  ecr_repo_name="${repo_uri##*/}"

  # 检查目标镜像是否存在（D16：不在就非 0 退出，不改线上）
  log "检查镜像 ${repo_uri}:${tag} 是否在仓库里"
  if ! image_exists "$ecr_repo_name" "$tag"; then
    die "镜像标签 ${tag} 在仓库 ${ecr_repo_name} 里不存在。
可用标签：aws ecr describe-images --repository-name ${ecr_repo_name} --query 'imageDetails[].imageTags[]' --output text"
  fi

  # 从现有栈读其余参数（D16：其余参数沿用现值）
  local cluster_name subnet_ids secret_arn desired
  local web_cpu web_memory site_origin auth_api_base_url trusted_proxy_hops
  cluster_name="$(stack_parameter "$APP_STACK" ClusterName)"
  subnet_ids="$(stack_parameter "$APP_STACK" SubnetIds)"
  secret_arn="$(stack_parameter "$APP_STACK" AuthServiceKeySecretArn)"
  desired="${WEB_DESIRED_COUNT:-$(stack_parameter "$APP_STACK" WebDesiredCount)}"
  web_cpu="$(stack_parameter "$APP_STACK" WebCpu)"
  web_memory="$(stack_parameter "$APP_STACK" WebMemory)"
  site_origin="$(stack_parameter "$APP_STACK" SiteOrigin)"
  auth_api_base_url="$(stack_parameter "$APP_STACK" AuthApiBaseUrl)"
  trusted_proxy_hops="$(stack_parameter "$APP_STACK" TrustedProxyHops)"

  log "回滚到镜像标签 ${tag}（其余参数沿用现有栈，显式传入；只换镜像）"
  if ! cfn_deploy "$APP_STACK" "$DEPLOY_DIR/cfn/app.yaml" \
    "ClusterName=${cluster_name}" \
    "SubnetIds=${subnet_ids}" \
    "WebImageTag=${tag}" \
    "AuthServiceKeySecretArn=${secret_arn}" \
    "WebDesiredCount=${desired}" \
    "WebCpu=${web_cpu}" \
    "WebMemory=${web_memory}" \
    "SiteOrigin=${site_origin}" \
    "AuthApiBaseUrl=${auth_api_base_url}" \
    "TrustedProxyHops=${trusted_proxy_hops}"; then
    report_failed_rollout
    die "回滚失败（镜像 ${tag}）。"
  fi

  aws ecs wait services-stable \
    --cluster "$CLUSTER_NAME" --services "$WEB_SERVICE_NAME" ||
    {
      report_failed_rollout
      die "回滚后服务没有在预期时间内稳定。"
    }

  log "回滚完成：镜像 ${tag}"
}

main "$@"
