#!/usr/bin/env bash
# 部署入口。用法：deploy/deploy.sh <命令>
# all 可以反复运行：每一步都先检查现状，没有变化就什么都不做。
set -euo pipefail
# shellcheck source=lib/common.sh
. "$(dirname "$0")/lib/common.sh"

usage() {
  cat <<'EOF'
用法：deploy/deploy.sh <命令>
  all       基础设施 → 密钥 → 发布（可重复运行；all 的完整逻辑在 Task 7 加入）
  infra     只部署基础设施（base 栈：ALB 接入、证书、目标组、执行角色、预算）
  secrets   只上传密钥（auth-service-key）
  release   只构建镜像并发布（尚未实现）
  rollback  回滚到指定版本（尚未实现）
  restart   不换镜像，滚动重启（尚未实现）
  status    查看当前状态（尚未实现）
  smoke     冒烟检查（尚未实现）
EOF
}

main() {
  case "${1:-}" in
    all)
      load_config
      log "开始全量部署（infra → secrets）"
      bash "$DEPLOY_DIR/infra.sh"
      bash "$DEPLOY_DIR/secrets.sh"
      log "全量部署完成（release / smoke 在 Task 7、Task 8 加入）"
      ;;
    infra)
      exec bash "$DEPLOY_DIR/infra.sh"
      ;;
    secrets)
      exec bash "$DEPLOY_DIR/secrets.sh"
      ;;
    release | rollback | restart | status | smoke)
      printf '[错误] 子命令 %s 尚未实现，将在后续任务中加入。\n' "$1" >&2
      exit 2
      ;;
    *)
      usage
      [ -z "${1:-}" ] || exit 1
      ;;
  esac
}

main "$@"
