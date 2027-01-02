#!/usr/bin/env bash
# 构建站点与后端的 linux/arm64 镜像（同一标签 = git 提交，工作区有改动时带 dirty 标记），
# 标签不在仓库里才推送；两个镜像都就绪后才动栈：先迁移数据库，成功后部署 app 栈并等服务稳定。
# 发布失败或被回滚时以非 0 退出。冒烟由调用方运行（D9）。
# 用法：deploy/release.sh [--tag <标签>]
set -euo pipefail
# shellcheck source=lib/common.sh
. "$(dirname "$0")/lib/common.sh"

# 读 app.yaml 里某个参数的 Default；读不到就停止（不能把空值传给栈）。
app_default() {
  local value
  value="$(template_param_default "$DEPLOY_DIR/cfn/app.yaml" "$1")"
  [ -n "$value" ] || die "读不到 deploy/cfn/app.yaml 里参数 $1 的 Default，无法显式传给 app 栈。"
  printf '%s\n' "$value"
}

main() {
  load_config
  preflight --docker

  # 规格、期望任务数与功能开关取模板的 Default 并显式传入：更新已有栈时 aws cloudformation deploy
  # 会沿用栈里没传的参数的旧值，不显式传的话，改 app.yaml 的默认值再发布不会生效。
  local web_cpu web_memory default_desired author_profiles open_writing
  web_cpu="$(app_default WebCpu)"
  web_memory="$(app_default WebMemory)"
  default_desired="$(app_default WebDesiredCount)"
  author_profiles="$(app_default AuthorProfilesEnabled)"
  open_writing="$(app_default OpenWritingEnabled)"

  # 确认基础栈就绪
  local base_status
  base_status="$(stack_status "$BASE_STACK")"
  is_stack_ready "$base_status" ||
    die "基础栈 ${BASE_STACK} 的状态是 ${base_status}。请先运行 deploy/infra.sh。"

  # 读取 base 栈输出：集群名、子网、镜像仓库 URI
  local cluster_name subnet_ids repo_uri
  cluster_name="$(stack_output "$BASE_STACK" ClusterName)"
  subnet_ids="$(stack_output "$BASE_STACK" AlbSubnetIds)"
  repo_uri="$(stack_output "$BASE_STACK" WebRepositoryUri)"
  local execution_role_arn task_security_group
  execution_role_arn="$(stack_output "$BASE_STACK" ExecutionRoleArn)"
  task_security_group="$(stack_output "$BASE_STACK" WebTaskSecurityGroupId)"

  # 后端用的六个输出：缺任一项说明基础设施还是旧版本，在任何写操作前停下（D14）
  local api_repo_uri api_log_group db_host db_secret_arn media_bucket task_role_arn output_name output_value
  api_repo_uri="$(stack_output "$BASE_STACK" ApiRepositoryUri)"
  api_log_group="$(stack_output "$BASE_STACK" ApiLogGroupName)"
  db_host="$(stack_output "$BASE_STACK" DbHost)"
  db_secret_arn="$(stack_output "$BASE_STACK" DbSecretArn)"
  media_bucket="$(stack_output "$BASE_STACK" MediaBucketName)"
  task_role_arn="$(stack_output "$BASE_STACK" TaskRoleArn)"
  for output_name in \
    "ApiRepositoryUri=${api_repo_uri}" "ApiLogGroupName=${api_log_group}" \
    "DbHost=${db_host}" "DbSecretArn=${db_secret_arn}" \
    "MediaBucketName=${media_bucket}" "TaskRoleArn=${task_role_arn}"; do
    output_value="${output_name#*=}"
    case "$output_value" in
      "" | None)
        die "基础栈 ${BASE_STACK} 没有输出 ${output_name%%=*}。请管理员先部署基础设施：依次运行 deploy/deploy.sh infra 与 deploy/deploy.sh ci-role，然后重新发布。"
        ;;
    esac
  done

  # 作者账号参数的 ARN，可以为空（没写入参数时发布照常进行）
  local author_arn
  author_arn="$(author_parameter_arn)"

  # 确定镜像标签
  local tag
  if [ "${1:-}" = "--tag" ] && [ -n "${2:-}" ]; then
    tag="$2"
  else
    tag="$(compute_image_tag)"
  fi
  log "镜像标签：${tag}"
  case "$tag" in
    *-dirty-*) warn "工作区有未提交的改动，镜像标签带 dirty 标记；这个版本无法对应到某一次干净的提交。" ;;
  esac

  # 只跑了 infra、没跑 ci-role 时 CI 角色查不了后端仓库：在构建任何镜像之前就停下
  image_exists "${api_repo_uri##*/}" "$tag" \
    "CI 角色还没有后端仓库的权限，请管理员运行 deploy/deploy.sh ci-role 后重新发布。线上没有任何变化。" || true

  # 构建并推送镜像（标签已存在就跳过，D9）
  # 两个镜像都推送完才动任何栈（D12）
  push_image_if_needed "$REPO_ROOT/apps/web" "$repo_uri" "$tag"
  push_image_if_needed "$REPO_ROOT/apps/api" "$api_repo_uri" "$tag"

  # 先迁移数据库，成功后才更新应用（D10）
  prepare_stack "$MIGRATE_STACK"
  log "部署栈 ${MIGRATE_STACK}（镜像 ${tag}）"
  cfn_deploy "$MIGRATE_STACK" "$DEPLOY_DIR/cfn/migrate.yaml" \
    "RepositoryUri=${api_repo_uri}" \
    "ImageTag=${tag}" \
    "ExecutionRoleArn=${execution_role_arn}" \
    "LogGroupName=${api_log_group}" \
    "DbHost=${db_host}" \
    "DbSecretArn=${db_secret_arn}" ||
    die "迁移栈 ${MIGRATE_STACK} 部署失败，应用没有更新。"
  local migrate_task_definition
  migrate_task_definition="$(stack_output "$MIGRATE_STACK" TaskDefinitionArn)"
  require_value "$migrate_task_definition" "栈 ${MIGRATE_STACK} 的输出 TaskDefinitionArn"
  # 与应用服务一样只用前两个子网（app.yaml）
  run_migration "$migrate_task_definition" \
    "$(printf '%s' "$subnet_ids" | cut -d, -f1,2)" "$task_security_group"

  # 部署 app 栈
  prepare_stack "$APP_STACK"
  local desired="${WEB_DESIRED_COUNT:-$default_desired}"
  log "部署栈 ${APP_STACK}（镜像 ${tag}，期望任务数 ${desired}，${web_cpu} CPU 单位 / ${web_memory} MiB）"
  if ! cfn_deploy "$APP_STACK" "$DEPLOY_DIR/cfn/app.yaml" \
    "ClusterName=${cluster_name}" \
    "SubnetIds=${subnet_ids}" \
    "WebImageTag=${tag}" \
    "WebDesiredCount=${desired}" \
    "WebCpu=${web_cpu}" \
    "WebMemory=${web_memory}" \
    "ApiImageTag=${tag}" \
    "ApiRepositoryUri=${api_repo_uri}" \
    "ApiLogGroupName=${api_log_group}" \
    "DbHost=${db_host}" \
    "DbSecretArn=${db_secret_arn}" \
    "MediaBucketName=${media_bucket}" \
    "TaskRoleArn=${task_role_arn}" \
    "AuthorParameterArn=${author_arn}" \
    "AuthorProfilesEnabled=${author_profiles}" \
    "OpenWritingEnabled=${open_writing}"; then
    report_failed_rollout
    die "发布失败（镜像 ${tag}）。"
  fi

  # 等服务稳定（D9）
  aws ecs wait services-stable \
    --cluster "$CLUSTER_NAME" --services "$WEB_SERVICE_NAME" ||
    {
      report_failed_rollout
      die "服务没有在预期时间内稳定。"
    }

  # 确认主部署使用这次的任务定义（D9：断路器回滚时 service_on_release 返回 false）
  local task_definition
  task_definition="$(stack_output "$APP_STACK" WebTaskDefinitionArn)"

  local settle_limit="${RELEASE_SETTLE_SECONDS:-300}"
  local settle_step="${RELEASE_SETTLE_INTERVAL:-10}"
  local waited=0
  while ! service_on_release "$task_definition" \
    && service_rollout_in_progress "$task_definition" \
    && [ "$waited" -lt "$settle_limit" ]; do
    sleep "$settle_step"
    waited=$((waited + settle_step))
  done

  if ! service_on_release "$task_definition"; then
    report_failed_rollout
    die "服务没有运行在这次发布的版本上（可能已被断路器回滚）。"
  fi

  log "发布完成：镜像 ${tag}，$(aws ecs describe-services \
    --cluster "$CLUSTER_NAME" --services "$WEB_SERVICE_NAME" \
    --query 'services[0].[runningCount,desiredCount]' --output text \
    | awk '{print "运行 " $1 " / 期望 " $2}') 个任务"
}

main "$@"
