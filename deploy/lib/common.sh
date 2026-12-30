#!/usr/bin/env bash
# 所有部署脚本共用的函数，由其他脚本 source，不单独运行。
# 兼容 macOS 自带的 bash 3.2：不用关联数组、mapfile、${var,,}。

if [ -n "${_DEPLOY_COMMON_LOADED:-}" ]; then return 0; fi
_DEPLOY_COMMON_LOADED=1

DEPLOY_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
# shellcheck disable=SC2034  # 由调用方（infra.sh 等）使用
REPO_ROOT="${DEPLOY_REPO_ROOT:-$(cd "$DEPLOY_DIR/.." && pwd)}"

log()  { printf '[%s] %s\n'  "$(date +%H:%M:%S)" "$*"; }
warn() { printf '[警告] %s\n' "$*" >&2; }
die()  { printf '[错误] %s\n' "$*" >&2; exit 1; }

# ---------------------------------------------------------------- 配置

# shellcheck disable=SC2034
load_config() {
  local env_file="${DEPLOY_ENV_FILE:-$DEPLOY_DIR/deploy.local.env}"
  if [ -f "$env_file" ]; then
    # shellcheck disable=SC1090
    . "$env_file"
  fi

  # 固定值（Fixed Names，所有任务共用）
  : "${AWS_REGION:=ap-southeast-1}"
  : "${PROJECT_NAME:=curryxu-blog}"
  : "${DOMAIN_NAME:=blog.curryxu.com}"
  : "${HOSTED_ZONE_NAME:=curryxu.com}"
  : "${BUDGET_EMAIL:=}"
  : "${BUDGET_LIMIT_USD:=20}"
  : "${EXPECTED_ACCOUNT_ID:=}"
  : "${SKIP_SMOKE:=}"
  : "${AGENT_UPLOADER_USER:=}"

  BASE_STACK="curryxu-blog-base"
  APP_STACK="curryxu-blog-app"
  CI_STACK="curryxu-blog-ci"
  MIGRATE_STACK="curryxu-blog-migrate"
  SECRETARY_STACK="mysecretary-base"
  LOG_GROUP="/ecs/curryxu-blog/web"
  API_LOG_GROUP="/ecs/curryxu-blog/api"
  CLUSTER_NAME="mysecretary"
  WEB_SERVICE_NAME="curryxu-blog-web"
  ECR_REPO_NAME="curryxu-blog-web"
  # 作者账号编号（SSM SecureString）。名字与 cfn/base.yaml 里的 ARN 一致
  AUTHOR_PARAMETER_NAME="/curryxu-blog/author-account-id"

  export AWS_REGION AWS_DEFAULT_REGION="$AWS_REGION" AWS_PAGER=""
}

# ---------------------------------------------------------------- 前置检查

# 用法：preflight [--docker]
preflight() {
  local need_docker=0
  if [ "${1:-}" = "--docker" ]; then need_docker=1; fi

  command -v aws >/dev/null 2>&1 ||
    die "找不到 aws 命令。请安装 AWS CLI v2：https://docs.aws.amazon.com/cli/latest/userguide/getting-started-install.html"

  local version
  version="$(aws --version 2>&1 | head -n 1)"
  case "$version" in
    aws-cli/[2-9].* | aws-cli/[1-9][0-9].*) ;;
    *) die "AWS CLI 版本太旧（${version:-未知}）。请安装 AWS CLI v2 后重试。" ;;
  esac

  if [ "$need_docker" = 1 ]; then
    command -v docker >/dev/null 2>&1 || die "找不到 docker 命令。请先安装并启动 Docker Desktop。"
    docker info >/dev/null 2>&1 || die "Docker 没有在运行。请先启动 Docker Desktop，等它就绪后重新运行。"
  fi

  [ "$AWS_REGION" = "ap-southeast-1" ] ||
    die "区域必须是 ap-southeast-1（现在是 ${AWS_REGION}）。请检查 deploy.local.env 里的 AWS_REGION 和环境变量。"

  ACCOUNT_ID="$(aws sts get-caller-identity --query Account --output text 2>/dev/null)" ||
    die "AWS 凭证无效或已过期。请运行 aws configure（或 aws sso login）后重试。"
  [ -n "$ACCOUNT_ID" ] || die "拿不到 AWS 账号 ID，请检查凭证。"
  if [ -n "$EXPECTED_ACCOUNT_ID" ] && [ "$ACCOUNT_ID" != "$EXPECTED_ACCOUNT_ID" ]; then
    die "当前凭证属于账号 ${ACCOUNT_ID}，但 deploy.local.env 里期望的是 ${EXPECTED_ACCOUNT_ID}。"
  fi
  log "AWS 账号 ${ACCOUNT_ID}，区域 ${AWS_REGION}"
}

# ---------------------------------------------------------------- 栈查询

# 打印栈状态；栈不存在时打印 NONE。
stack_status() {
  local out rc=0
  out="$(aws cloudformation describe-stacks \
    --stack-name "$1" \
    --query 'Stacks[0].StackStatus' --output text 2>&1)" || rc=$?
  if [ "$rc" -eq 0 ]; then
    printf '%s\n' "$out"
    return 0
  fi
  case "$out" in
    *"does not exist"*) echo NONE ;;
    *) die "查询栈 $1 失败：${out}" ;;
  esac
}

stack_output() {
  aws cloudformation describe-stacks --stack-name "$1" \
    --query "Stacks[0].Outputs[?OutputKey=='$2'].OutputValue | [0]" --output text
}

stack_parameter() {
  aws cloudformation describe-stacks --stack-name "$1" \
    --query "Stacks[0].Parameters[?ParameterKey=='$2'].ParameterValue | [0]" --output text
}

# 打印 base 栈输出 AuthorParameterArn；没有这个输出（CLI 打印 None）时打印空行。
# 读失败必须停下：当成空串传给应用栈会把线上的作者配置去掉。
author_parameter_arn() {
  local value
  value="$(stack_output "$BASE_STACK" AuthorParameterArn)" ||
    die "读不到栈 ${BASE_STACK} 的输出 AuthorParameterArn，应用栈没有改动。"
  case "$value" in None) value="" ;; esac
  printf '%s\n' "$value"
}

# 读模板 Parameters 里某个参数的 Default（去掉引号）；读不到就什么都不打印。
# 用法：template_param_default <模板文件> <参数名>
# aws cloudformation deploy 更新已有栈时，没有传的参数会沿用栈里的旧值，模板里改了 Default 不会生效，
# 所以 release.sh 用它把模板的 Default 显式传进去。
template_param_default() {
  awk -v name="$2" '
    /^Parameters:/ { in_params = 1; next }
    /^[^ #]/       { in_params = 0 }
    in_params && $0 == "  " name ":" { found = 1; next }
    in_params && found && /^  [^ ]/   { exit }
    in_params && found && /^    Default:/ {
      sub(/^    Default:[ ]*/, "")
      gsub(/["\047]/, "")
      print
      exit
    }
  ' "$1"
}

is_stack_ready() {
  case "$1" in
    CREATE_COMPLETE | UPDATE_COMPLETE | UPDATE_ROLLBACK_COMPLETE | IMPORT_COMPLETE) return 0 ;;
    *) return 1 ;;
  esac
}

# 等到栈不再处于 *_IN_PROGRESS，返回最终状态
wait_stack_settled() {
  local name="$1" status waited=0
  local interval="${POLL_INTERVAL:-15}" max="${STACK_WAIT_MAX:-3600}"
  while :; do
    status="$(stack_status "$name")"
    case "$status" in
      *_IN_PROGRESS)
        [ "$waited" -lt "$max" ] ||
          die "等待栈 ${name} 结束超过 ${max} 秒（状态 ${status}），请到 CloudFormation 控制台查看。"
        log "栈 ${name} 状态 ${status}，等待…" >&2
        sleep "$interval"
        waited=$((waited + interval))
        ;;
      *)
        printf '%s\n' "$status"
        return 0
        ;;
    esac
  done
}

# 部署前整理栈到可 deploy 状态
prepare_stack() {
  local name="$1" status
  status="$(wait_stack_settled "$name")"
  case "$status" in
    NONE | CREATE_COMPLETE | UPDATE_COMPLETE | UPDATE_ROLLBACK_COMPLETE | \
    IMPORT_COMPLETE | IMPORT_ROLLBACK_COMPLETE) ;;
    ROLLBACK_COMPLETE | CREATE_FAILED)
      warn "栈 ${name} 处于 ${status}（上一次创建失败），先删除再重建。"
      aws cloudformation delete-stack --stack-name "$name"
      aws cloudformation wait stack-delete-complete --stack-name "$name"
      ;;
    DELETE_FAILED)
      die "栈 ${name} 处于 DELETE_FAILED，无法自动处理。请到 CloudFormation 控制台查看原因，手动删除后重试。"
      ;;
    UPDATE_ROLLBACK_FAILED)
      die "栈 ${name} 处于 UPDATE_ROLLBACK_FAILED，无法自动处理。请到 CloudFormation 控制台执行「继续回滚」或手动干预后重试。"
      ;;
    *)
      die "栈 ${name} 处于 ${status}，脚本不会自动处理。请到 CloudFormation 控制台查看原因后重新运行。"
      ;;
  esac
}

# 用法：cfn_deploy 栈名 模板文件 Key=Value ...
cfn_deploy() {
  local stack="$1" template="$2"
  shift 2
  aws cloudformation deploy \
    --stack-name "$stack" \
    --template-file "$template" \
    --capabilities CAPABILITY_IAM \
    --no-fail-on-empty-changeset \
    --tags "Project=${PROJECT_NAME}" \
    --parameter-overrides "$@"
}

# CAPABILITY_NAMED_IAM 版本（CI 角色栈用；不复制 cfn_deploy，只换 --capabilities）
cfn_deploy_named_iam() {
  local stack="$1" template="$2"
  shift 2
  aws cloudformation deploy \
    --stack-name "$stack" \
    --template-file "$template" \
    --capabilities CAPABILITY_NAMED_IAM \
    --no-fail-on-empty-changeset \
    --tags "Project=${PROJECT_NAME}" \
    --parameter-overrides "$@"
}

# ---------------------------------------------------------------- 共用 ALB 只读查询

# require_value <值> <说明>：值为空或 None（CLI 对查不到的字段的写法）时停止。
require_value() {
  case "$1" in
    "" | None) die "读不到$2。" ;;
  esac
}

# shared_output <输出名>：读共用栈的输出，缺失时停止。
shared_output() {
  local value
  value="$(stack_output "$SECRETARY_STACK" "$1")"
  require_value "$value" "共用栈 ${SECRETARY_STACK} 的输出 $1"
  printf '%s\n' "$value"
}

# 读取「我的秘书」栈的监听器、ALB 信息，设置以下变量供 infra.sh 使用：
#   ALB_ARN LISTENER_ARN ALB_SG_ID ALB_DNS ALB_ZONE_ID VPC_ID
#   ALB_SUBNETS ALB_FULL_NAME SECRETARY_CLUSTER SECRETARY_ALERT_TOPIC
# 共用值按共用栈的输出名读；任一值读不到就停止。
# 对「我的秘书」的栈与 ELB 只做 describe-* 只读操作。
# shellcheck disable=SC2034  # 这里设置的变量由调用方（infra.sh）使用
lookup_shared_alb() {
  local sec_status
  sec_status="$(stack_status "$SECRETARY_STACK")"
  is_stack_ready "$sec_status" ||
    die "「我的秘书」栈 ${SECRETARY_STACK} 状态 ${sec_status}（不是就绪状态），请先确认它部署完毕再运行。"

  log "读取 ${SECRETARY_STACK} 栈的监听器与 ALB 信息"

  LISTENER_ARN="$(shared_output HttpsListenerArn)"
  ALB_SG_ID="$(shared_output AlbSecurityGroupId)"
  SECRETARY_CLUSTER="$(shared_output ClusterName)"
  SECRETARY_ALERT_TOPIC="$(shared_output AlertTopicArn)"

  ALB_ARN="$(aws elbv2 describe-listeners \
    --listener-arns "$LISTENER_ARN" \
    --query 'Listeners[0].LoadBalancerArn' --output text)"
  require_value "$ALB_ARN" "监听器 ${LISTENER_ARN} 所属的负载均衡 ARN"

  # ALB 属性：DNS 名、托管区 ID、VPC ID、子网、全名
  local alb_line alb_arn_check
  alb_line="$(aws elbv2 describe-load-balancers \
    --load-balancer-arns "$ALB_ARN" \
    --query 'LoadBalancers[0].[DNSName,CanonicalHostedZoneId,VpcId,LoadBalancerArn,LoadBalancerName]' \
    --output text)"

  ALB_DNS="$(printf '%s' "$alb_line"      | awk '{print $1}')"
  ALB_ZONE_ID="$(printf '%s' "$alb_line"  | awk '{print $2}')"
  VPC_ID="$(printf '%s' "$alb_line"       | awk '{print $3}')"
  alb_arn_check="$(printf '%s' "$alb_line" | awk '{print $4}')"

  # ALB 全名格式：app/<名称>/<id>，从 ARN 中提取
  # ARN 形如 arn:aws:elasticloadbalancing:...:loadbalancer/app/name/id
  ALB_FULL_NAME="$(printf '%s' "$alb_arn_check" | sed 's|.*:loadbalancer/||')"

  # 子网：列出 ALB 所在的 AZ 子网，排序后以逗号分隔
  ALB_SUBNETS="$(aws elbv2 describe-load-balancers \
    --load-balancer-arns "$ALB_ARN" \
    --query 'sort(LoadBalancers[0].AvailabilityZones[].SubnetId)' \
    --output text | tr '\t' ',')"

  local name
  for name in ALB_DNS ALB_ZONE_ID VPC_ID ALB_FULL_NAME ALB_SUBNETS; do
    require_value "${!name}" "负载均衡 ${ALB_ARN} 的属性 ${name}"
  done
}

# ---------------------------------------------------------------- 镜像标签

# 只覆盖进入镜像的路径（apps/web、apps/api）：其他路径（docs/、deploy/ 等）的改动
# 不会让标签带 dirty 后缀，确保不相关的修改不触发重新构建。
_IMAGE_INPUT_DIR=(apps/web apps/api)

# 干净的工作区：git 短 SHA。工作区有改动且涉及 _IMAGE_INPUT_DIR：<sha>-dirty-<哈希>；
# 仅非镜像路径有改动：仍返回 <sha>（与哈希为空等价）。
compute_image_tag() {
  local sha status hash empty_hash
  sha="$(git -C "$REPO_ROOT" rev-parse --short=8 HEAD 2>/dev/null)" ||
    die "当前目录不是 git 仓库或还没有任何提交，没法给镜像打标签。"
  status="$(git -C "$REPO_ROOT" status --porcelain)"
  if [ -z "$status" ]; then
    printf '%s\n' "$sha"
    return 0
  fi
  hash="$(
    {
      git -C "$REPO_ROOT" status --porcelain -- "${_IMAGE_INPUT_DIR[@]}"
      git -C "$REPO_ROOT" diff HEAD -- "${_IMAGE_INPUT_DIR[@]}"
      git -C "$REPO_ROOT" ls-files -o --exclude-standard -z -- "${_IMAGE_INPUT_DIR[@]}" \
        | (cd "$REPO_ROOT" && xargs -0 cat 2>/dev/null) || true
    } | shasum -a 256 | cut -c1-8
  )"
  empty_hash="$(printf '' | shasum -a 256 | cut -c1-8)"
  if [ "$hash" = "$empty_hash" ]; then
    # 改动不在镜像路径里，标签不变
    printf '%s\n' "$sha"
    return 0
  fi
  printf '%s-dirty-%s\n' "$sha" "$hash"
}

# ---------------------------------------------------------------- ECR 镜像检查与推送

# image_exists <仓库名> <标签> [权限被拒时附加的提示]
# 镜像存在返回 0；ImageNotFoundException 返回 1；其它错误停止。
image_exists() {
  local repo_name="$1" tag="$2" denied_hint="${3:-}" out rc=0
  out="$(aws ecr describe-images \
    --repository-name "$repo_name" \
    --image-ids "imageTag=${tag}" 2>&1)" || rc=$?
  if [ "$rc" -eq 0 ]; then return 0; fi
  case "$out" in
    *ImageNotFoundException*) return 1 ;;
    *AccessDenied*) die "查询镜像仓库 ${repo_name} 失败：${out}${denied_hint:+ ${denied_hint}}" ;;
    *) die "查询镜像仓库 ${repo_name} 失败：${out}" ;;
  esac
}

# push_image_if_needed <镜像目录> <仓库 URI> <标签>
# 标签已在仓库就跳过构建；否则 docker build --platform linux/arm64 再 push。
push_image_if_needed() {
  local image_dir="$1" repo_uri="$2" tag="$3"
  local ecr_repo_name
  ecr_repo_name="${repo_uri##*/}"
  if image_exists "$ecr_repo_name" "$tag"; then
    log "镜像 ${repo_uri}:${tag} 已在仓库里，跳过构建和推送"
    return 0
  fi
  log "构建镜像 ${repo_uri}:${tag}（linux/arm64）"
  aws ecr get-login-password | \
    docker login --username AWS --password-stdin "${repo_uri%%/*}" >/dev/null
  docker build --platform linux/arm64 \
    -f "${image_dir}/Dockerfile" \
    -t "${repo_uri}:${tag}" \
    "$image_dir"
  log "推送镜像"
  docker push "${repo_uri}:${tag}"
}

# ---------------------------------------------------------------- 数据库迁移

# run_migration <任务定义 ARN> <子网 CSV> <安全组 ID>
# 起一次性迁移任务并等它停止；只有容器退出码是 0 才返回，其余情况一律停止（D10）。
# 等待超时也不停任务，只报任务 ID（D11）。
run_migration() {
  local task_definition="$1" subnets="$2" security_group="$3"
  local tab result task_arn task_id exit_code reason
  local logs_hint="aws logs tail ${API_LOG_GROUP} --since 30m"
  tab="$(printf '\t')"

  log "运行数据库迁移任务"
  result="$(aws ecs run-task \
    --cluster "$CLUSTER_NAME" \
    --task-definition "$task_definition" \
    --launch-type FARGATE \
    --propagate-tags TASK_DEFINITION \
    --network-configuration "awsvpcConfiguration={subnets=[${subnets}],securityGroups=[${security_group}],assignPublicIp=ENABLED}" \
    --query '[tasks[0].taskArn, failures[0].reason]' --output text)" ||
    die "启动迁移任务失败，应用没有更新。"
  task_arn="${result%%"$tab"*}"
  reason="${result#*"$tab"}"
  case "$task_arn" in
    "" | None) die "迁移任务没能启动：${reason}。应用没有更新。" ;;
  esac
  task_id="${task_arn##*/}"
  log "迁移任务 ID：${task_id}，等它停止…"

  aws ecs wait tasks-stopped --cluster "$CLUSTER_NAME" --tasks "$task_arn" ||
    die "等待迁移任务停止失败或超时，任务 ID：${task_id}（脚本不停止任务）。任务可能还在运行，确认它已经停止再重跑。应用没有更新。查日志：${logs_hint}"

  result="$(aws ecs describe-tasks \
    --cluster "$CLUSTER_NAME" --tasks "$task_arn" \
    --query '[tasks[0].containers[0].exitCode, tasks[0].stoppedReason]' --output text)" ||
    die "读不到迁移任务的结果，任务 ID：${task_id}。应用没有更新。查日志：${logs_hint}"
  exit_code="${result%%"$tab"*}"
  reason="${result#*"$tab"}"
  case "$exit_code" in
    0) log "数据库迁移成功" ;;
    "" | None) die "迁移任务没有退出码，stoppedReason：${reason}。任务 ID：${task_id}，应用没有更新。查日志：${logs_hint}" ;;
    *) die "数据库迁移失败，退出码 ${exit_code}。任务 ID：${task_id}，应用没有更新。查日志：${logs_hint}" ;;
  esac
}

# ---------------------------------------------------------------- 发布结果检查

# report_failed_rollout：打印栈状态与 ECS 最近 5 条事件，提示查日志
report_failed_rollout() {
  local status
  status="$(stack_status "$APP_STACK")"
  warn "栈 ${APP_STACK} 现在的状态：${status}"
  case "$status" in
    UPDATE_ROLLBACK_COMPLETE | UPDATE_ROLLBACK_IN_PROGRESS)
      warn "新版本没能通过健康检查，已自动回滚到上一版本，上一版本一直在提供服务。"
      ;;
    ROLLBACK_COMPLETE | ROLLBACK_IN_PROGRESS)
      warn "首次创建失败，没有上一版本可回退。下次运行会先清理这个栈再重建。"
      ;;
  esac
  warn "ECS 最近的事件："
  aws ecs describe-services \
    --cluster "$CLUSTER_NAME" --services "$WEB_SERVICE_NAME" \
    --query 'services[0].events[:5].[message]' --output text >&2 || true
  warn "容器日志：aws logs tail ${LOG_GROUP} --since 30m"
  warn "后端容器日志：aws logs tail ${API_LOG_GROUP} --since 30m"
}

# service_on_release <任务定义 ARN>
# 服务只有一个主部署且已完成，且用的是这次发布的任务定义。
service_on_release() {
  local expected_td="$1" deployments
  deployments="$(aws ecs describe-services \
    --cluster "$CLUSTER_NAME" \
    --services "$WEB_SERVICE_NAME" \
    --query 'services[0].deployments[].[status,rolloutState,taskDefinition]' \
    --output text)"
  [ "$(printf '%s\n' "$deployments" | grep -c .)" = "1" ] || return 1
  printf '%s' "$deployments" | \
    grep -q "^PRIMARY[[:space:]]COMPLETED[[:space:]]${expected_td}\$"
}

# service_rollout_in_progress <任务定义 ARN>
# 主部署还在进行中（IN_PROGRESS）。
service_rollout_in_progress() {
  local expected_td="$1" deployments
  deployments="$(aws ecs describe-services \
    --cluster "$CLUSTER_NAME" \
    --services "$WEB_SERVICE_NAME" \
    --query 'services[0].deployments[].[status,rolloutState,taskDefinition]' \
    --output text)"
  printf '%s\n' "$deployments" | \
    grep -q "^PRIMARY[[:space:]]IN_PROGRESS[[:space:]]${expected_td}\$"
}

# primary_deployment_id：返回当前主部署 ID，用于 restart 判断是否被回滚
primary_deployment_id() {
  aws ecs describe-services \
    --cluster "$CLUSTER_NAME" \
    --services "$WEB_SERVICE_NAME" \
    --query "services[0].deployments[?status=='PRIMARY'].id | [0]" \
    --output text
}

# ---------------------------------------------------------------- 监听器快照

# 监听器的完整快照，供 infra.sh 在部署前后整体对比。多行，Tab 分隔：
#   default <默认动作的 JSON>
#   cert    <证书 ARN> <是否默认证书>      每张证书一行
#   <规则 ARN> <[优先级,条件,动作,Transforms] 的 JSON>   每条规则一行
# 规则条件里有回源密钥：结果只能放在 shell 变量和管道里，不打印、不写文件。
# 调用方用 $(...) 取值时不继承 set -e，所以每个 aws 调用都自己处理失败。
listener_snapshot() {
  local default_actions certs rules

  default_actions="$(aws elbv2 describe-listeners \
    --listener-arns "$LISTENER_ARN" \
    --query 'to_string(Listeners[0].DefaultActions)' --output text)" || return 1

  certs="$(aws elbv2 describe-listener-certificates \
    --listener-arn "$LISTENER_ARN" \
    --query 'Certificates[].[CertificateArn,IsDefault]' --output text)" || return 1

  rules="$(aws elbv2 describe-rules \
    --listener-arn "$LISTENER_ARN" \
    --query 'Rules[].[RuleArn,to_string([Priority,Conditions,Actions,Transforms])]' \
    --output text)" || return 1

  printf 'default\t%s\n' "$default_actions"
  printf '%s\n' "$certs" | awk 'NF {print "cert\t" $0}'
  printf '%s\n' "$rules"
}

# 一行摘要（不含规则内容），供 status.sh 打印：
#   default=<类型>:<目标组 ARN 或状态码> certs=<n> rules=<m>
listener_summary() {
  local default_action cert_n rule_n

  default_action="$(aws elbv2 describe-listeners \
    --listener-arns "$LISTENER_ARN" \
    --query 'Listeners[0].DefaultActions[-1].[Type, TargetGroupArn || FixedResponseConfig.StatusCode || RedirectConfig.StatusCode]' \
    --output text)" || return 1

  cert_n="$(aws elbv2 describe-listener-certificates \
    --listener-arn "$LISTENER_ARN" \
    --query 'length(Certificates)' --output text)" || return 1

  rule_n="$(aws elbv2 describe-rules \
    --listener-arn "$LISTENER_ARN" \
    --query 'length(Rules)' --output text)" || return 1

  printf 'default=%s certs=%s rules=%s\n' \
    "$(printf '%s' "$default_action" | tr '\t' ':')" "$cert_n" "$rule_n"
}
