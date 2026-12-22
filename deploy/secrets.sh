#!/usr/bin/env bash
# 把 auth-service-key 从本地文件上传到 Secrets Manager。
# 可重复运行：内容和云上一致就不写，不产生多余版本。
# 输出里只写密钥名与「已更新 / 无变化 / 已创建」，不打印密钥值。
set -euo pipefail
# shellcheck source=lib/common.sh
. "$(dirname "$0")/lib/common.sh"

main() {
  load_config

  local key_file="${AUTH_KEY_FILE:-$DEPLOY_DIR/auth-service-key.local}"

  # 文件校验（先于 preflight，避免调用 AWS 后才发现文件问题）
  [ -f "$key_file" ] ||
    die "找不到 ${key_file}。请先用 openssl rand -hex 32 生成密钥并保存到该文件。"

  # 读取并去掉 CR、尾部换行与空白
  local stripped_key
  stripped_key="$(tr -d '\r' < "$key_file" | sed 's/[[:space:]]*$//')"

  case "$stripped_key" in
    "")
      die "${key_file} 内容为空，请填入有效密钥。" ;;
    YOUR_*)
      die "${key_file} 还是占位符（以 YOUR_ 开头），请替换为真实密钥。" ;;
  esac

  preflight

  local name="$SECRET_NAME"

  # 读取云上现有值
  local existing rc=0
  existing="$(aws secretsmanager get-secret-value \
    --secret-id "$name" \
    --query SecretString --output text 2>&1)" || rc=$?

  if [ "$rc" -ne 0 ]; then
    case "$existing" in
      *ResourceNotFoundException* | *"not found"*)
        # 密钥不存在，创建
        log "创建密钥 ${name}"
        local tmpfile
        tmpfile="$(mktemp)"
        chmod 600 "$tmpfile"
        printf '%s' "$stripped_key" > "$tmpfile"
        aws secretsmanager create-secret \
          --name "$name" \
          --description "curryxu-blog auth-service-key（由 secrets.sh 管理）" \
          --secret-string "file://${tmpfile}" \
          --tags "Key=Project,Value=${PROJECT_NAME}" >/dev/null
        rm -f "$tmpfile"
        log "密钥 ${name} 已创建"
        return 0
        ;;
      *"marked for deletion"* | *"scheduled for deletion"*)
        log "密钥 ${name} 在删除等待期，先恢复"
        aws secretsmanager restore-secret --secret-id "$name" >/dev/null
        existing="$(aws secretsmanager get-secret-value \
          --secret-id "$name" \
          --query SecretString --output text)"
        rc=0
        ;;
      *)
        die "读取密钥 ${name} 失败：${existing}" ;;
    esac
  fi

  # 比较（不打印密钥值）
  if [ "$existing" = "$stripped_key" ]; then
    log "密钥 ${name} 无变化"
    return 0
  fi

  log "更新密钥 ${name}（内容有变化）"
  local tmpfile
  tmpfile="$(mktemp)"
  chmod 600 "$tmpfile"
  printf '%s' "$stripped_key" > "$tmpfile"
  aws secretsmanager put-secret-value \
    --secret-id "$name" \
    --secret-string "file://${tmpfile}" >/dev/null
  rm -f "$tmpfile"
  log "密钥 ${name} 已更新"
}

main "$@"
