#!/usr/bin/env bash
# 回滚到指定版本（必须已存在于 ECR 仓库中，D16）。
# 站点与后端同一标签；目标版本没有后端镜像（接入后端之前的版本）时只运行站点。不跑迁移、不降库（D15）。
# 其余参数（集群、子网、期望任务数、规格）从现有栈读取并显式传入，
# 不需要重新指定；回滚只换镜像，不会把线上规格改回模板里的值。
# 后端用的值（仓库地址、日志组、数据库地址、密钥 ARN、图片桶名、任务角色）不沿用现有栈，取自 base 栈输出；
# 只运行站点时图片桶名与任务角色传空。
# 功能开关 AuthorProfilesEnabled、OpenWritingEnabled 不传，沿用现有栈：还没有这个参数的栈传现值会读到空。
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

  # 后端镜像（D15）。ApiImageTag 必须总是显式传：不传的话栈会沿用现值，空值表示只运行站点
  local api_repo_uri api_tag="" api_params
  api_repo_uri="$(stack_output "$BASE_STACK" ApiRepositoryUri)"
  case "$api_repo_uri" in
    "" | None) ;;
    *)
      if image_exists "${api_repo_uri##*/}" "$tag"; then api_tag="$tag"; fi
      ;;
  esac
  api_params=("ApiImageTag=${api_tag}")
  if [ -n "$api_tag" ]; then
    local api_log_group db_host db_secret_arn media_bucket task_role_arn
    api_log_group="$(stack_output "$BASE_STACK" ApiLogGroupName)"
    db_host="$(stack_output "$BASE_STACK" DbHost)"
    db_secret_arn="$(stack_output "$BASE_STACK" DbSecretArn)"
    media_bucket="$(stack_output "$BASE_STACK" MediaBucketName)"
    task_role_arn="$(stack_output "$BASE_STACK" TaskRoleArn)"
    local output_name
    for output_name in \
      "ApiLogGroupName=${api_log_group}" "DbHost=${db_host}" "DbSecretArn=${db_secret_arn}" \
      "MediaBucketName=${media_bucket}" "TaskRoleArn=${task_role_arn}"; do
      case "${output_name#*=}" in
        "" | None)
          die "基础栈 ${BASE_STACK} 没有输出 ${output_name%%=*}。请管理员先部署基础设施：运行 deploy/deploy.sh infra，然后重新回滚。"
          ;;
      esac
    done
    api_params+=(
      "ApiRepositoryUri=${api_repo_uri}"
      "ApiLogGroupName=${api_log_group}"
      "DbHost=${db_host}"
      "DbSecretArn=${db_secret_arn}"
      "MediaBucketName=${media_bucket}"
      "TaskRoleArn=${task_role_arn}"
    )
  else
    # 不传的话栈会沿用旧值；只运行站点时不需要任务角色
    api_params+=("MediaBucketName=" "TaskRoleArn=")
    warn "这个版本没有后端：没有找到标签 ${tag} 的后端镜像，回滚后只运行站点。"
  fi

  # 与后端的其他值一样取自 base 栈；总是显式传（可以为空）
  local author_arn
  author_arn="$(author_parameter_arn)"

  # 从现有栈读其余参数（D16：其余参数沿用现值）
  local cluster_name subnet_ids desired web_cpu web_memory
  cluster_name="$(stack_parameter "$APP_STACK" ClusterName)"
  subnet_ids="$(stack_parameter "$APP_STACK" SubnetIds)"
  desired="${WEB_DESIRED_COUNT:-$(stack_parameter "$APP_STACK" WebDesiredCount)}"
  web_cpu="$(stack_parameter "$APP_STACK" WebCpu)"
  web_memory="$(stack_parameter "$APP_STACK" WebMemory)"

  log "回滚到镜像标签 ${tag}（其余参数沿用现有栈，显式传入；只换镜像）"
  if ! cfn_deploy "$APP_STACK" "$DEPLOY_DIR/cfn/app.yaml" \
    "ClusterName=${cluster_name}" \
    "SubnetIds=${subnet_ids}" \
    "WebImageTag=${tag}" \
    "WebDesiredCount=${desired}" \
    "WebCpu=${web_cpu}" \
    "WebMemory=${web_memory}" \
    "${api_params[@]}" \
    "AuthorParameterArn=${author_arn}"; then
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
