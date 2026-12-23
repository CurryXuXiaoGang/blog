#!/usr/bin/env bash
# Proves: site-deployment / 七项镜像检查
# Seven checks:
#   ① docker build 成功且 Config.User = 10001
#   ② 容器 /healthz 返回 200（AUTH_API_SERVICE_KEY=K, SITE_ORIGIN=https://blog.curryxu.com）
#   ③ /account 重定向 Location 以 https://blog.curryxu.com/login?next=%2Faccount 开头
#   ④ /, /login, /register 及全部引用的 /_next/static/* 不含服务密钥 K
#   ⑤ Config.Env 不含 AUTH_API_SERVICE_KEY 和 K
#   ⑥ 资源探测：512 MB / 0.25 CPU，10 路并发，共 200 请求，峰值内存 < 410 MB
#   ⑦ 监听所有接口：容器主机名不是 0.0.0.0、HOSTNAME=0.0.0.0（任务定义显式声明的值）时，
#      容器内自检命令退出码 0，容器外经映射端口 /healthz 返回 200
#
# Usage:   scripts/check-web-image.sh [IMAGE]
# Env:     WEB_IMAGE_CHECK_PORT  default 3300（用到 PORT、PORT+1、PORT+2 三个端口）

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"

IMAGE="${1:-curryxu-web:local}"
PORT="${WEB_IMAGE_CHECK_PORT:-3300}"
PROBE_PORT=$((PORT + 1))
LISTEN_PORT=$((PORT + 2))
CTR="cwi-main-$$"
PROBE_CTR="cwi-probe-$$"
LISTEN_CTR="cwi-listen-$$"
K="$(openssl rand -hex 16)"
FAIL=0
STATS_PID=""

TMP_BUILD="$(mktemp)"
TMP_STATIC="$(mktemp)"
TMP_REQS="$(mktemp)"
TMP_STATUS="$(mktemp)"
TMP_STATS="$(mktemp)"

# shellcheck disable=SC2329  # invoked via trap below
cleanup() {
  [ -n "${STATS_PID:-}" ] && kill "${STATS_PID:-}" 2>/dev/null || true
  docker rm -f "$CTR" >/dev/null 2>&1 || true
  docker rm -f "$PROBE_CTR" >/dev/null 2>&1 || true
  docker rm -f "$LISTEN_CTR" >/dev/null 2>&1 || true
  rm -f "$TMP_BUILD" "$TMP_STATIC" "$TMP_REQS" "$TMP_STATUS" "$TMP_STATS"
}
trap cleanup EXIT INT TERM

pass() { printf '通过 %s\n' "$1"; }
fail() { printf '失败 %s：%s\n' "$1" "$2"; FAIL=1; }

# Convert a docker stats memory string (e.g. "245.7MiB") to integer MB.
mem_to_mb() {
  local val="$1"
  local num unit
  num="$(printf '%s' "$val" | sed 's/[^0-9.]//g')"
  unit="$(printf '%s' "$val" | sed 's/[0-9.]*//g' | tr -d ' \t')"
  [ -z "$num" ] && printf '0' && return
  case "$unit" in
    GiB|GB) awk "BEGIN { printf \"%.0f\", ${num} * 1024 }" ;;
    MiB|MB) awk "BEGIN { printf \"%.0f\", ${num} }" ;;
    kB|KiB|KB|B|b) printf '0' ;;
    *) printf '0' ;;
  esac
}

# ------------------------------------------------------------------
# ① Build + Config.User check
# ------------------------------------------------------------------
if docker build -t "$IMAGE" "$REPO_ROOT/apps/web" >"$TMP_BUILD" 2>&1; then
  USER_VAL="$(docker inspect --format '{{.Config.User}}' "$IMAGE" 2>/dev/null || true)"
  if [ "$USER_VAL" = "10001" ]; then
    pass "①镜像构建"
  else
    fail "①镜像构建" "Config.User=${USER_VAL:-（空）}，期望 10001"
  fi
else
  tail -10 "$TMP_BUILD" >&2
  fail "①镜像构建" "docker build 失败，详见上方输出"
  exit 1
fi

# ------------------------------------------------------------------
# Start main container for checks ②③④
# ------------------------------------------------------------------
docker run -d \
  --name "$CTR" \
  -p "${PORT}:3000" \
  -e "AUTH_API_SERVICE_KEY=${K}" \
  -e "SITE_ORIGIN=https://blog.curryxu.com" \
  -e "AUTH_API_BASE_URL=http://127.0.0.1:9" \
  "$IMAGE" >/dev/null

WAITED=0
CONTAINER_READY=0
while [ "$WAITED" -lt 30 ]; do
  if curl -sf "http://127.0.0.1:${PORT}/healthz" >/dev/null 2>&1; then
    CONTAINER_READY=1
    break
  fi
  sleep 1
  WAITED=$((WAITED + 1))
done

if [ "$CONTAINER_READY" = "0" ]; then
  fail "②/healthz" "容器未在 30s 内就绪"
  fail "③重定向地址" "容器未就绪，跳过"
  fail "④响应不含密钥" "容器未就绪，跳过"
else
  # ------------------------------------------------------------------
  # ② /healthz returns 200
  # ------------------------------------------------------------------
  STATUS="$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:${PORT}/healthz")"
  if [ "$STATUS" = "200" ]; then
    pass "②/healthz"
  else
    fail "②/healthz" "HTTP ${STATUS}，期望 200"
  fi

  # ------------------------------------------------------------------
  # ③ /account redirect uses public domain with HTTPS
  # ------------------------------------------------------------------
  LOCATION="$(curl -s -D - -o /dev/null \
    -H "Host: blog.curryxu.com" \
    -H "X-Forwarded-Host: blog.curryxu.com" \
    -H "X-Forwarded-Proto: https" \
    "http://127.0.0.1:${PORT}/account" \
    | grep -i '^location:' \
    | sed 's/^[Ll]ocation:[[:space:]]*//' \
    | tr -d '\r')"

  EXPECTED_PREFIX="https://blog.curryxu.com/login?next=%2Faccount"
  case "$LOCATION" in
    "${EXPECTED_PREFIX}"*)
      pass "③重定向地址"
      ;;
    *)
      fail "③重定向地址" "Location: ${LOCATION:-（空）}，期望以 ${EXPECTED_PREFIX} 开头"
      ;;
  esac

  # ------------------------------------------------------------------
  # ④ Responses and static assets do not contain K
  # ------------------------------------------------------------------
  CHECK4_FAIL=""
  for page_path in "/" "/login" "/register"; do
    BODY="$(curl -sf "http://127.0.0.1:${PORT}${page_path}" 2>/dev/null || true)"
    if printf '%s' "$BODY" | grep -qF "$K"; then
      CHECK4_FAIL="路径 ${page_path} 含密钥"
      break
    fi

    # Extract referenced /_next/static/* paths from the HTML
    printf '%s' "$BODY" \
      | grep -oE '"/_next/static/[^"]*"' \
      | tr -d '"' \
      | sort -u \
      > "$TMP_STATIC"

    while IFS= read -r static_path; do
      [ -z "$static_path" ] && continue
      STATIC_BODY="$(curl -sf "http://127.0.0.1:${PORT}${static_path}" 2>/dev/null || true)"
      if printf '%s' "$STATIC_BODY" | grep -qF "$K"; then
        CHECK4_FAIL="静态文件 ${static_path} 含密钥"
        break
      fi
    done < "$TMP_STATIC"

    [ -n "$CHECK4_FAIL" ] && break
  done

  if [ -z "$CHECK4_FAIL" ]; then
    pass "④响应不含密钥"
  else
    fail "④响应不含密钥" "$CHECK4_FAIL"
  fi
fi

docker stop "$CTR" >/dev/null 2>&1 || true

# ------------------------------------------------------------------
# ⑤ Config.Env does not contain AUTH_API_SERVICE_KEY or K
# ------------------------------------------------------------------
ENV_JSON="$(docker inspect --format '{{json .Config.Env}}' "$IMAGE" 2>/dev/null || true)"
if printf '%s' "$ENV_JSON" | grep -qF "AUTH_API_SERVICE_KEY"; then
  fail "⑤镜像环境不含密钥" "Config.Env 包含 AUTH_API_SERVICE_KEY"
elif printf '%s' "$ENV_JSON" | grep -qF "$K"; then
  fail "⑤镜像环境不含密钥" "Config.Env 包含密钥值 K"
else
  pass "⑤镜像环境不含密钥"
fi

# ------------------------------------------------------------------
# ⑥ Resource probe: 512 MB / 0.25 CPU, 200 requests, 10 parallel
# ------------------------------------------------------------------
docker run -d \
  --name "$PROBE_CTR" \
  -p "${PROBE_PORT}:3000" \
  --memory=512m --memory-swap=512m --cpus=0.25 \
  -e "AUTH_API_SERVICE_KEY=${K}" \
  -e "SITE_ORIGIN=https://blog.curryxu.com" \
  -e "AUTH_API_BASE_URL=http://127.0.0.1:9" \
  "$IMAGE" >/dev/null

PROBE_WAITED=0
PROBE_READY=0
while [ "$PROBE_WAITED" -lt 60 ]; do
  if curl -sf "http://127.0.0.1:${PROBE_PORT}/healthz" >/dev/null 2>&1; then
    PROBE_READY=1
    break
  fi
  sleep 1
  PROBE_WAITED=$((PROBE_WAITED + 1))
done

if [ "$PROBE_READY" = "0" ]; then
  fail "⑥资源探测" "探测容器未在 60s 内就绪（--cpus=0.25 下启动较慢）"
else
  # Generate 200 request URLs cycling through 4 endpoints
  for i in $(seq 1 200); do
    idx=$(( (i - 1) % 4 ))
    case "$idx" in
      0) printf 'http://127.0.0.1:%s/\n' "$PROBE_PORT" ;;
      1) printf 'http://127.0.0.1:%s/login\n' "$PROBE_PORT" ;;
      2) printf 'http://127.0.0.1:%s/register\n' "$PROBE_PORT" ;;
      3) printf 'http://127.0.0.1:%s/healthz\n' "$PROBE_PORT" ;;
    esac
  done > "$TMP_REQS"

  # Sample docker stats every 0.5 seconds in background while requests run
  {
    while true; do
      docker stats --no-stream --format "{{.MemUsage}}" "$PROBE_CTR" 2>/dev/null \
        | cut -d'/' -f1 \
        | tr -d ' \t' \
        || true
      sleep 0.5
    done
  } >> "$TMP_STATS" &
  STATS_PID=$!

  # Run 200 requests with 10-way parallelism; follow redirects for final 200.
  # Use stdin redirect instead of -a (macOS BSD xargs does not support -a).
  < "$TMP_REQS" xargs -P 10 -I{} \
    curl -sL -o /dev/null -w '%{http_code}\n' --max-time 15 {} \
    > "$TMP_STATUS" 2>/dev/null || true

  # Stop stats sampling
  kill "$STATS_PID" 2>/dev/null || true
  wait "$STATS_PID" 2>/dev/null || true

  # grep -c exits 1 when count is 0; handle with || assignment, not inside $()
  # to avoid capturing grep's "0\n" output AND the fallback "0" in the same substitution.
  SUCCESS_COUNT=0
  SUCCESS_COUNT="$(grep -c '^200$' "$TMP_STATUS" 2>/dev/null)" || SUCCESS_COUNT=0

  # Calculate peak memory in MB
  PEAK_MEM=0
  while IFS= read -r mem_line; do
    [ -z "$mem_line" ] && continue
    mb="$(mem_to_mb "$mem_line")"
    if [ "$mb" -gt "$PEAK_MEM" ] 2>/dev/null; then
      PEAK_MEM="$mb"
    fi
  done < "$TMP_STATS"

  OOM_KILLED="$(docker inspect --format '{{.State.OOMKilled}}' "$PROBE_CTR" 2>/dev/null || printf 'unknown')"

  docker stop "$PROBE_CTR" >/dev/null 2>&1 || true

  printf '资源探测：峰值内存 %s MB，请求 %s/200\n' "$PEAK_MEM" "$SUCCESS_COUNT"

  PROBE_PASS=1
  if [ "$SUCCESS_COUNT" != "200" ]; then
    fail "⑥资源探测" "请求成功 ${SUCCESS_COUNT}/200"
    PROBE_PASS=0
  elif [ "$OOM_KILLED" != "false" ]; then
    fail "⑥资源探测" "容器被 OOM 杀掉（State.OOMKilled=${OOM_KILLED}）"
    PROBE_PASS=0
  elif [ "$PEAK_MEM" -ge 410 ] 2>/dev/null; then
    fail "⑥资源探测" "峰值内存 ${PEAK_MEM} MB 超过 410 MB"
    PROBE_PASS=0
  fi

  if [ "$PROBE_PASS" = "1" ]; then
    pass "⑥资源探测"
  else
    printf "改 \`WebMemory\` 为 1024，见 design.md D6\n"
  fi
fi

# ------------------------------------------------------------------
# ⑦ Listens on all interfaces although the container hostname is not 0.0.0.0
# ECS overrides HOSTNAME with the container hostname unless the task definition
# declares it (deploy/cfn/app.yaml declares 0.0.0.0). Start with such a hostname
# and HOSTNAME=0.0.0.0, then run the task definition's own health check command
# inside the container and request /healthz from outside.
# ------------------------------------------------------------------
docker run -d \
  --name "$LISTEN_CTR" \
  --hostname "cwi-host-$$" \
  -p "${LISTEN_PORT}:3000" \
  -e "HOSTNAME=0.0.0.0" \
  -e "AUTH_API_SERVICE_KEY=${K}" \
  -e "SITE_ORIGIN=https://blog.curryxu.com" \
  -e "AUTH_API_BASE_URL=http://127.0.0.1:9" \
  "$IMAGE" >/dev/null

SELF_CHECK="fetch('http://127.0.0.1:3000/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
LISTEN_WAITED=0
LISTEN_READY=0
while [ "$LISTEN_WAITED" -lt 30 ]; do
  if docker exec "$LISTEN_CTR" node -e "$SELF_CHECK" >/dev/null 2>&1; then
    LISTEN_READY=1
    break
  fi
  sleep 1
  LISTEN_WAITED=$((LISTEN_WAITED + 1))
done

if [ "$LISTEN_READY" = "0" ]; then
  fail "⑦监听所有接口" "容器内自检在 30s 内未通过"
else
  LISTEN_STATUS="$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:${LISTEN_PORT}/healthz")"
  if [ "$LISTEN_STATUS" = "200" ]; then
    pass "⑦监听所有接口"
  else
    fail "⑦监听所有接口" "容器外 HTTP ${LISTEN_STATUS}，期望 200"
  fi
fi

docker stop "$LISTEN_CTR" >/dev/null 2>&1 || true

exit "$FAIL"
