#!/usr/bin/env bash
# 构建 linux/arm64 镜像（标签 = git 提交，工作区有改动时带 dirty 标记），
# 标签不在仓库里才推送，部署 app 栈并等服务稳定。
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

  # 规格与访客地址参数取模板的 Default 并显式传入：更新已有栈时 aws cloudformation deploy
  # 会沿用栈里没传的参数的旧值，不显式传的话，改 app.yaml 的默认值再发布不会生效。
  local web_cpu web_memory site_origin auth_api_base_url trusted_proxy_hops default_desired
  web_cpu="$(app_default WebCpu)"
  web_memory="$(app_default WebMemory)"
  site_origin="$(app_default SiteOrigin)"
  auth_api_base_url="$(app_default AuthApiBaseUrl)"
  trusted_proxy_hops="$(app_default TrustedProxyHops)"
  default_desired="$(app_default WebDesiredCount)"

  # 确认基础栈就绪
  local base_status
  base_status="$(stack_status "$BASE_STACK")"
  is_stack_ready "$base_status" ||
    die "基础栈 ${BASE_STACK} 的状态是 ${base_status}。请先运行 deploy/infra.sh。"

  # 读取密钥 ARN（确认 secrets.sh 已运行）
  local secret_arn
  secret_arn="$(aws secretsmanager describe-secret \
    --secret-id "$SECRET_NAME" \
    --query ARN --output text 2>/dev/null)" ||
    die "找不到密钥 ${SECRET_NAME}。请先运行 deploy/secrets.sh。"

  # 读取 base 栈输出：集群名、子网、镜像仓库 URI
  local cluster_name subnet_ids repo_uri
  cluster_name="$(stack_output "$BASE_STACK" ClusterName)"
  subnet_ids="$(stack_output "$BASE_STACK" AlbSubnetIds)"
  repo_uri="$(stack_output "$BASE_STACK" WebRepositoryUri)"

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

  # 构建并推送镜像（标签已存在就跳过，D9）
  push_image_if_needed "$REPO_ROOT/apps/web" "$repo_uri" "$tag"

  # 部署 app 栈
  prepare_stack "$APP_STACK"
  local desired="${WEB_DESIRED_COUNT:-$default_desired}"
  log "部署栈 ${APP_STACK}（镜像 ${tag}，期望任务数 ${desired}，${web_cpu} CPU 单位 / ${web_memory} MiB）"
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
