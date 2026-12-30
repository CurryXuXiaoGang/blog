#!/usr/bin/env bash
# Proves: site-deployment / 六项镜像检查；post-reading / 文章地址与旧地址跳转、文章读取失败
# Seven checks:
#   ① docker build 成功且 Config.User = 10001
#   ② 容器 /healthz 返回 200（不给任何认证配置也能启动）
#   ③ 旧账号地址 /login 返回 404
#   ④ 资源探测：512 MB / 0.25 CPU，10 路并发，共 200 请求，峰值内存 < 410 MB
#   ⑤ 监听所有接口：容器主机名不是 0.0.0.0、HOSTNAME=0.0.0.0（任务定义显式声明的值）时，
#      容器内自检命令退出码 0，容器外经映射端口 /healthz 返回 200
#   ⑥ 转发：后端容器与站点容器共用网络、只监听 127.0.0.1，数据库连不上；
#      站点把 /api/readyz 与 /api/v1/ 转给后端，首页与健康检查仍 200，停掉后端后首页仍 200
#      且站点日志记下请求路径与失败原因、不含查询串
#      写在搜索网址路径里的词，后端正常与连不上时都不进两边的日志
#      图片优化端点 /_next/image 已关闭（404），它的 url 参数不进日志
#   ⑦ 文章地址（复用 ⑤ 的容器，没有后端）：带线上 Host 时 /login/ 返回 308 且 Location
#      不指向监听地址，/posts/a/ 返回 503
#
# Usage:   scripts/check-web-image.sh [IMAGE]
# Env:     WEB_IMAGE_CHECK_PORT  default 3300（用到 PORT 到 PORT+3 四个端口）

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"

IMAGE="${1:-curryxu-web:local}"
PORT="${WEB_IMAGE_CHECK_PORT:-3300}"
PROBE_PORT=$((PORT + 1))
LISTEN_PORT=$((PORT + 2))
PROXY_PORT=$((PORT + 3))
API_IMAGE="curryxu-api:local"
CTR="cwi-main-$$"
PROBE_CTR="cwi-probe-$$"
LISTEN_CTR="cwi-listen-$$"
PROXY_CTR="cwi-proxy-$$"
API_CTR="cwi-api-$$"
FAIL=0
STATS_PID=""

TMP_BUILD="$(mktemp)"
TMP_REQS="$(mktemp)"
TMP_STATUS="$(mktemp)"
TMP_STATS="$(mktemp)"
TMP_BODY="$(mktemp)"

# shellcheck disable=SC2329  # invoked via trap below
cleanup() {
  [ -n "${STATS_PID:-}" ] && kill "${STATS_PID:-}" 2>/dev/null || true
  docker rm -f "$CTR" >/dev/null 2>&1 || true
  docker rm -f "$PROBE_CTR" >/dev/null 2>&1 || true
  docker rm -f "$LISTEN_CTR" >/dev/null 2>&1 || true
  # backend first: it lives in the site container's network namespace
  docker rm -f "$API_CTR" >/dev/null 2>&1 || true
  docker rm -f "$PROXY_CTR" >/dev/null 2>&1 || true
  rm -f "$TMP_BUILD" "$TMP_REQS" "$TMP_STATUS" "$TMP_STATS" "$TMP_BODY"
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
# Start main container for checks ②③
# ------------------------------------------------------------------
docker run -d \
  --name "$CTR" \
  -p "${PORT}:3000" \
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
  fail "③旧地址 404" "容器未就绪，跳过"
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
  # ③ Removed account address returns 404
  # ------------------------------------------------------------------
  STATUS="$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:${PORT}/login")"
  if [ "$STATUS" = "404" ]; then
    pass "③旧地址 404"
  else
    fail "③旧地址 404" "HTTP ${STATUS}，期望 404"
  fi
fi

docker stop "$CTR" >/dev/null 2>&1 || true

# ------------------------------------------------------------------
# ④ Resource probe: 512 MB / 0.25 CPU, 200 requests, 10 parallel
# ------------------------------------------------------------------
docker run -d \
  --name "$PROBE_CTR" \
  -p "${PROBE_PORT}:3000" \
  --memory=512m --memory-swap=512m --cpus=0.25 \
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
  fail "④资源探测" "探测容器未在 60s 内就绪（--cpus=0.25 下启动较慢）"
else
  # Generate 200 request URLs cycling through 2 endpoints
  for i in $(seq 1 200); do
    case $(( i % 2 )) in
      1) printf 'http://127.0.0.1:%s/\n' "$PROBE_PORT" ;;
      0) printf 'http://127.0.0.1:%s/healthz\n' "$PROBE_PORT" ;;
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
    fail "④资源探测" "请求成功 ${SUCCESS_COUNT}/200"
    PROBE_PASS=0
  elif [ "$OOM_KILLED" != "false" ]; then
    fail "④资源探测" "容器被 OOM 杀掉（State.OOMKilled=${OOM_KILLED}）"
    PROBE_PASS=0
  elif [ "$PEAK_MEM" -ge 410 ] 2>/dev/null; then
    fail "④资源探测" "峰值内存 ${PEAK_MEM} MB 超过 410 MB"
    PROBE_PASS=0
  fi

  if [ "$PROBE_PASS" = "1" ]; then
    pass "④资源探测"
  else
    printf "改 \`WebMemory\` 为 1024，见 design.md D6\n"
  fi
fi

# ------------------------------------------------------------------
# ⑤ Listens on all interfaces although the container hostname is not 0.0.0.0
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
  fail "⑤监听所有接口" "容器内自检在 30s 内未通过"
  fail "⑦文章地址" "容器未就绪，跳过"
else
  LISTEN_STATUS="$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:${LISTEN_PORT}/healthz")"
  if [ "$LISTEN_STATUS" = "200" ]; then
    pass "⑤监听所有接口"
  else
    fail "⑤监听所有接口" "容器外 HTTP ${LISTEN_STATUS}，期望 200"
  fi

  # ------------------------------------------------------------------
  # ⑦ Article addresses, in the same container: it has the task definition's
  # HOSTNAME and no backend. A redirect must not leak the listen address.
  # ------------------------------------------------------------------
  CASE="⑦文章地址 健康检查与其他地址不受影响"
  STATUS="$(curl -s -o /dev/null -D "$TMP_BODY" --max-time 15 -w '%{http_code}' \
    -H 'Host: blog.curryxu.com' "http://127.0.0.1:${LISTEN_PORT}/login/")" || true
  LOCATION="$(sed -n 's/^[Ll]ocation: *//p' "$TMP_BODY" | tr -d '\r')"
  if [ "$STATUS" = "308" ] \
    && [[ "$LOCATION" =~ ^(https?://blog\.curryxu\.com)?/login$ ]] \
    && [[ "$LOCATION" != *0.0.0.0* ]] && [[ "$LOCATION" != *127.0.0.1* ]]; then
    pass "$CASE"
  else
    fail "$CASE" "/login/ HTTP ${STATUS} Location=${LOCATION:-（空）}，期望 308 且指向 /login，不含监听地址"
  fi

  CASE="⑦文章地址 文章读取失败 / 接口不可用"
  STATUS="$(curl -s -o /dev/null --max-time 15 -w '%{http_code}' \
    -H 'Host: blog.curryxu.com' "http://127.0.0.1:${LISTEN_PORT}/posts/a/")" || true
  if [ "$STATUS" = "503" ]; then
    pass "$CASE"
  else
    fail "$CASE" "/posts/a/ HTTP ${STATUS}，期望 503"
  fi
fi

docker stop "$LISTEN_CTR" >/dev/null 2>&1 || true

# ------------------------------------------------------------------
# ⑥ Site forwards /api to the backend, as in the ECS task: both containers share
# one network namespace and the backend listens on 127.0.0.1:8000 only. The
# database is unreachable (nothing listens on port 1).
# ------------------------------------------------------------------
if ! docker build -t "$API_IMAGE" "$REPO_ROOT/apps/api" >"$TMP_BUILD" 2>&1; then
  tail -10 "$TMP_BUILD" >&2
  fail "⑥转发" "后端镜像 docker build 失败，详见上方输出"
  exit 1
fi

docker run -d \
  --name "$PROXY_CTR" \
  -p "${PROXY_PORT}:3000" \
  "$IMAGE" >/dev/null
docker run -d \
  --name "$API_CTR" \
  --network "container:${PROXY_CTR}" \
  -e "DATABASE_URL=postgresql+psycopg://curryxu:curryxu@127.0.0.1:1/curryxu" \
  "$API_IMAGE" \
  uvicorn app.main:create_app --factory --host 127.0.0.1 --port 8000 >/dev/null

SITE="http://127.0.0.1:${PROXY_PORT}"
API_CHECK="import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/healthz', timeout=5)"

# Sets STATUS and CTYPE; the body goes to TMP_BODY. STATUS is 000 when unreachable.
site_get() {
  : >"$TMP_BODY"
  local out
  out="$(curl -s -o "$TMP_BODY" --max-time 15 -w '%{http_code} %{content_type}' "${SITE}$1")" || true
  STATUS="${out%% *}"
  CTYPE="${out#* }"
}

is_problem() {
  case "$CTYPE" in
    application/problem+json*) return 0 ;;
    *) return 1 ;;
  esac
}

PROXY_WAITED=0
PROXY_READY=0
while [ "$PROXY_WAITED" -lt 30 ]; do
  if curl -sf "${SITE}/healthz" >/dev/null 2>&1 \
    && docker exec "$API_CTR" python -c "$API_CHECK" >/dev/null 2>&1; then
    PROXY_READY=1
    break
  fi
  sleep 1
  PROXY_WAITED=$((PROXY_WAITED + 1))
done

if [ "$PROXY_READY" = "0" ]; then
  docker logs "$API_CTR" 2>&1 | tail -10 >&2
  fail "⑥转发" "站点与后端容器未在 30s 内就绪"
else
  CASE="⑥转发 数据库故障时站点仍可访问 / 就绪检查报告数据库不可用"
  site_get /api/readyz
  if [ "$STATUS" != "503" ] || ! is_problem; then
    fail "$CASE" "/api/readyz HTTP ${STATUS} ${CTYPE}，期望 503 problem+json"
  elif grep -qF '127.0.0.1' "$TMP_BODY"; then
    fail "$CASE" "/api/readyz 正文含数据库地址"
  else
    pass "$CASE"
  fi

  CASE="⑥转发 博客后端经站点域名访问 / 接口路径由后端应答"
  site_get /api/v1/x
  if [ "$STATUS" = "404" ] && is_problem; then
    pass "$CASE"
  else
    fail "$CASE" "/api/v1/x HTTP ${STATUS} ${CTYPE}，期望 404 problem+json"
  fi

  CASE="⑥转发 数据库故障时站点仍可访问 / 首页与存活检查仍返回 200"
  site_get /
  HOME_STATUS="$STATUS"
  site_get /healthz
  SITE_STATUS="$STATUS"
  API_ALIVE=0
  docker exec "$API_CTR" python -c "$API_CHECK" >/dev/null 2>&1 && API_ALIVE=1
  if [ "$HOME_STATUS" = "200" ] && [ "$SITE_STATUS" = "200" ] && [ "$API_ALIVE" = "1" ]; then
    pass "$CASE"
  else
    fail "$CASE" "/ HTTP ${HOME_STATUS}，/healthz HTTP ${SITE_STATUS}，后端 /healthz 通过=${API_ALIVE}"
  fi

  # A word typed into the path of a search address, with the backend up and later without it.
  ask_search_paths() {
    local word at
    for word in q91path %E7%BB%9D%E5%AF%86 %e7%bb%9d%e5%af%86; do
      for at in /api/v1/search /search; do
        site_get "${at}/${word}"
        site_get "${at}/${word}/deeper"
        site_get "${at}/${word}/"
        site_get "${at}%2F${word}"
      done
      site_get "/api/v1//search/${word}"
    done
  }

  CASE="⑥转发 搜索词不进服务日志 / 词写在网址路径里，后端正常"
  ask_search_paths
  { docker logs "$PROXY_CTR"; docker logs "$API_CTR"; } >"$TMP_BODY" 2>&1
  if grep -qiE 'q91path|%E7%BB%9D' "$TMP_BODY"; then
    fail "$CASE" "日志含路径里的词：$(grep -m 1 -iE 'q91path|%E7%BB%9D' "$TMP_BODY")"
  elif ! grep -qF 'GET /api/v1/search HTTP/1.1' "$TMP_BODY"; then
    fail "$CASE" "后端访问日志缺 /api/v1/search"
  else
    pass "$CASE"
  fi

  CASE="⑥转发 博客后端经站点域名访问 / 后端连不上时首页仍返回 200"
  docker stop "$API_CTR" >/dev/null
  site_get /
  HOME_STATUS="$STATUS"
  site_get /api/readyz
  # 500 is what the Next.js rewrite proxy answers when nothing listens on the backend port
  if [ "$HOME_STATUS" = "200" ] && [ "$STATUS" = "500" ]; then
    pass "$CASE"
  else
    fail "$CASE" "/ HTTP ${HOME_STATUS}，/api/readyz HTTP ${STATUS}，期望 200 与 500"
  fi

  # Next itself logs the failed target, so only the container's output can tell
  # whether a Next upgrade has slipped past src/instrumentation.ts.
  CASE="⑥转发 站点日志不记请求地址的查询串 / 后端连不上时访问带查询串的接口地址"
  site_get '/api/v1/posts?probe=q91marker'
  site_get '/api/readyz?probe=q91marker'
  site_get '/api/v1/posts?a=q91marker?b=%E4%B8%AD&c=q91tail'
  docker logs "$PROXY_CTR" >"$TMP_BODY" 2>&1
  # Two readyz lines: the query-less request above logged the first one.
  if grep -qE 'q91marker|q91tail' "$TMP_BODY"; then
    fail "$CASE" "站点日志含查询串：$(grep -m 1 -E 'q91marker|q91tail' "$TMP_BODY")"
  elif ! grep -qF 'Failed to proxy http://127.0.0.1:8000/api/v1/posts' "$TMP_BODY" \
    || [ "$(grep -cF 'Failed to proxy http://127.0.0.1:8000/readyz' "$TMP_BODY")" -lt 2 ] \
    || ! grep -qF 'ECONNREFUSED' "$TMP_BODY"; then
    fail "$CASE" "站点日志缺请求路径或连接失败原因"
  else
    pass "$CASE"
  fi

  CASE="⑥转发 搜索词不进服务日志 / 词写在网址路径里，后端连不上"
  ask_search_paths
  docker logs "$PROXY_CTR" >"$TMP_BODY" 2>&1
  if grep -qiE 'q91path|%E7%BB%9D' "$TMP_BODY"; then
    fail "$CASE" "站点日志含路径里的词：$(grep -m 1 -iE 'q91path|%E7%BB%9D' "$TMP_BODY")"
  elif ! grep -qE 'Failed to proxy http://127\.0\.0\.1:8000/api/v1/search( |$)' "$TMP_BODY"; then
    fail "$CASE" "站点日志缺转发失败的搜索地址"
  else
    pass "$CASE"
  fi

  CASE="⑥转发 站点日志不记请求地址的查询串 / 后端连不上时访问图片优化端点"
  site_get '/_next/image?url=%2Fapi%2Fv1%2Fq91image&w=640&q=75'
  docker logs "$PROXY_CTR" >"$TMP_BODY" 2>&1
  if grep -qF 'q91image' "$TMP_BODY"; then
    fail "$CASE" "站点日志含 url 参数：$(grep -m 1 -F 'q91image' "$TMP_BODY")"
  elif [ "$STATUS" != "404" ]; then
    fail "$CASE" "/_next/image HTTP ${STATUS}，期望 404"
  else
    pass "$CASE"
  fi
fi

docker rm -f "$API_CTR" >/dev/null 2>&1 || true
docker stop "$PROXY_CTR" >/dev/null 2>&1 || true

exit "$FAIL"
