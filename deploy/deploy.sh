#!/usr/bin/env bash
# 部署入口。用法：deploy/deploy.sh <命令>
# all 可以反复运行：每一步都先检查现状，没有变化就什么都不做。
set -euo pipefail
# shellcheck source=lib/common.sh
. "$(dirname "$0")/lib/common.sh"

usage() {
  cat <<'EOF'
用法：deploy/deploy.sh <命令>
  all             基础设施 → 密钥 → 发布 → 状态（可重复运行）
  infra           只部署基础设施（base 栈：ALB 接入、证书、目标组、执行角色、预算）
  secrets         只上传密钥（auth-service-key）
  release [--tag <标签>]
                  构建镜像并发布到 ECS
  rollback <标签> 回滚到 ECR 仓库中已有的指定镜像标签
  restart         不换镜像，滚动重启服务
  status          查看当前部署状态
  smoke           冒烟检查（尚未实现）
EOF
}

main() {
  case "${1:-}" in
    all)
      load_config
      log "全量部署：infra → secrets → release → status"
      bash "$DEPLOY_DIR/infra.sh"
      bash "$DEPLOY_DIR/secrets.sh"
      bash "$DEPLOY_DIR/release.sh"
      if [ -z "${SKIP_SMOKE:-}" ] && [ -f "$DEPLOY_DIR/smoke.sh" ]; then
        bash "$DEPLOY_DIR/smoke.sh"
      fi
      bash "$DEPLOY_DIR/status.sh"
      log "全量部署完成"
      ;;
    infra)
      exec bash "$DEPLOY_DIR/infra.sh"
      ;;
    secrets)
      exec bash "$DEPLOY_DIR/secrets.sh"
      ;;
    release)
      shift
      exec bash "$DEPLOY_DIR/release.sh" "$@"
      ;;
    rollback)
      shift
      exec bash "$DEPLOY_DIR/rollback.sh" "$@"
      ;;
    restart)
      exec bash "$DEPLOY_DIR/restart.sh"
      ;;
    status)
      exec bash "$DEPLOY_DIR/status.sh"
      ;;
    smoke)
      if [ -f "$DEPLOY_DIR/smoke.sh" ]; then
        exec bash "$DEPLOY_DIR/smoke.sh"
      else
        printf '[错误] deploy/smoke.sh 尚未实现，将在后续任务中加入。\n' >&2
        exit 2
      fi
      ;;
    *)
      usage
      [ -z "${1:-}" ] || exit 1
      ;;
  esac
}

main "$@"
