#!/usr/bin/env bash
# deploy/smoke.sh [基础地址]
# 发布后自动冒烟检查：7 项匿名检查，输出「通过 <名称>」或「失败 <名称>：<原因>」。
# 全部通过退出码 0；任一失败退出码 1。
# 域名解析失败（curl 退出码 6）按 SMOKE_RETRY_INTERVAL 秒间隔重试，
# 超过 SMOKE_RETRY_MAX_SECONDS 秒后输出「失败 dns：域名解析失败」并退出非 0。
set -uo pipefail

BASE_URL="${1:-https://blog.curryxu.com}"
BASE_URL="${BASE_URL%/}"
SMOKE_RETRY_INTERVAL="${SMOKE_RETRY_INTERVAL:-15}"
SMOKE_RETRY_MAX_SECONDS="${SMOKE_RETRY_MAX_SECONDS:-300}"

_FAIL=0

_pass()       { printf '通过 %s\n' "$1"; }
_fail_check() { printf '失败 %s：%s\n' "$1" "$2"; _FAIL=$((_FAIL + 1)); }

# 从 curl -D - ... -w '%{http_code}' 的输出中提取指定响应头值（大小写不敏感）
# 若没有该头则输出空串；函数恒返回 0
_header_val() {
  printf '%s' "$1" | grep -i "^${2}:" | head -1 | \
    sed 's/^[^:]*:[[:space:]]*//' | tr -d '\r\n' || true
}

# 共用 ALB 的重定向会显式写出 https 默认端口 :443，与不带端口的地址等价；只放宽这一种，其余必须一致
_strip_https_default_port() {
  local url="$1" rest authority
  case "$url" in
    https://*) ;;
    *) printf '%s' "$url"; return 0 ;;
  esac
  rest="${url#https://}"
  authority="${rest%%[/?#]*}"
  case "$authority" in
    *:443) printf 'https://%s%s' "${authority%:443}" "${rest#"$authority"}" ;;
    *) printf '%s' "$url" ;;
  esac
}

# ---------------------------------------------------------------- DNS 探测与重试

_dns_start=$SECONDS
while :; do
  _probe_rc=0
  curl -sS --max-time 15 -o /dev/null "${BASE_URL}/healthz" \
    >/dev/null 2>/dev/null || _probe_rc=$?
  if [ "$_probe_rc" -ne 6 ]; then break; fi
  _elapsed=$(( SECONDS - _dns_start ))
  if [ "$_elapsed" -ge "$SMOKE_RETRY_MAX_SECONDS" ]; then
    printf '失败 dns：域名解析失败\n'
    exit 1
  fi
  sleep "$SMOKE_RETRY_INTERVAL"
done

# ---------------------------------------------------------------- 1. healthz

_rc=0
_resp="$(curl -sS --max-time 15 -D - -o /dev/null -w '%{http_code}' \
  "${BASE_URL}/healthz" 2>/dev/null)" || _rc=$?
if [ "$_rc" -ne 0 ]; then
  _fail_check "healthz" "curl 退出码 ${_rc}"
else
  _code="$(printf '%s' "$_resp" | tail -c 3)"
  _cc="$(_header_val "$_resp" "cache-control")"
  if [ "$_code" != "200" ]; then
    _fail_check "healthz" "HTTP ${_code}"
  elif ! printf '%s' "$_cc" | grep -qF "no-store"; then
    _fail_check "healthz" "Cache-Control 不含 no-store（实际：${_cc}）"
  else
    _pass "healthz"
  fi
fi

# ---------------------------------------------------------------- 2. home

_rc=0
_code="$(curl -sS --max-time 15 -o /dev/null -w '%{http_code}' \
  "${BASE_URL}/" 2>/dev/null)" || _rc=$?
if [ "$_rc" -ne 0 ]; then
  _fail_check "home" "curl 退出码 ${_rc}"
elif [ "$_code" != "200" ]; then
  _fail_check "home" "HTTP ${_code}"
else
  _pass "home"
fi

# ---------------------------------------------------------------- 3. http-redirect

_http_url="http${BASE_URL#https}"
_rc=0
_resp="$(curl -sS --max-time 15 -D - -o /dev/null -w '%{http_code}' \
  "${_http_url}/login?next=%2Faccount" 2>/dev/null)" || _rc=$?
if [ "$_rc" -ne 0 ]; then
  _fail_check "http-redirect" "curl 退出码 ${_rc}"
else
  _code="$(printf '%s' "$_resp" | tail -c 3)"
  _loc="$(_header_val "$_resp" "location")"
  _expected_loc="${BASE_URL}/login?next=%2Faccount"
  if [ "$_code" != "301" ]; then
    _fail_check "http-redirect" "HTTP ${_code}（期望 301）"
  elif [ "$(_strip_https_default_port "$_loc")" != "$_expected_loc" ]; then
    _fail_check "http-redirect" "Location 不符（期望 ${_expected_loc}，实际 ${_loc}）"
  else
    _pass "http-redirect"
  fi
fi

# ---------------------------------------------------------------- 4. hsts

_rc=0
_resp="$(curl -sS --max-time 15 -D - -o /dev/null -w '%{http_code}' \
  "${BASE_URL}/" 2>/dev/null)" || _rc=$?
if [ "$_rc" -ne 0 ]; then
  _fail_check "hsts" "curl 退出码 ${_rc}"
else
  _hsts="$(_header_val "$_resp" "strict-transport-security")"
  if [ -z "$_hsts" ]; then
    _fail_check "hsts" "缺少 Strict-Transport-Security 响应头"
  else
    _max_age=""
    _max_age="$(printf '%s' "$_hsts" | grep -o 'max-age=[0-9]*' | \
      grep -o '[0-9]*')" || true
    if [ -z "$_max_age" ] || [ "$_max_age" -lt 31536000 ]; then
      _fail_check "hsts" "max-age=${_max_age:-缺失}（需要 ≥ 31536000）"
    elif printf '%s' "$_hsts" | grep -qi "includesubdomains"; then
      _fail_check "hsts" "包含 includeSubDomains（不应有）"
    elif printf '%s' "$_hsts" | grep -qi "preload"; then
      _fail_check "hsts" "包含 preload（不应有）"
    else
      _pass "hsts"
    fi
  fi
fi

# ---------------------------------------------------------------- 5. account-redirect

_rc=0
_resp="$(curl -sS --max-time 15 -D - -o /dev/null -w '%{http_code}' \
  "${BASE_URL}/account" 2>/dev/null)" || _rc=$?
if [ "$_rc" -ne 0 ]; then
  _fail_check "account-redirect" "curl 退出码 ${_rc}"
else
  _code="$(printf '%s' "$_resp" | tail -c 3)"
  _loc="$(_header_val "$_resp" "location")"
  _expected_prefix="${BASE_URL}/login?next=%2Faccount"
  case "$_code" in
    3[0-9][0-9])
      if printf '%s' "$_loc" | grep -qF "0.0.0.0"; then
        _fail_check "account-redirect" "Location 含 0.0.0.0（实际：${_loc}）"
      elif printf '%s' "$_loc" | grep -qE "://[^/:]*:[0-9]"; then
        _fail_check "account-redirect" "Location 含端口号（实际：${_loc}）"
      else
        case "$_loc" in
          "${_expected_prefix}"*)
            _pass "account-redirect"
            ;;
          *)
            _fail_check "account-redirect" "Location 不以 ${_expected_prefix} 开头（实际：${_loc}）"
            ;;
        esac
      fi
      ;;
    *)
      _fail_check "account-redirect" "HTTP ${_code}（非 3xx）"
      ;;
  esac
fi

# ---------------------------------------------------------------- 6. login-page

_rc=0
_code="$(curl -sS --max-time 15 -o /dev/null -w '%{http_code}' \
  "${BASE_URL}/login" 2>/dev/null)" || _rc=$?
if [ "$_rc" -ne 0 ]; then
  _fail_check "login-page" "curl 退出码 ${_rc}"
elif [ "$_code" != "200" ]; then
  _fail_check "login-page" "HTTP ${_code}"
else
  _pass "login-page"
fi

# ---------------------------------------------------------------- 7. register-page

_rc=0
_code="$(curl -sS --max-time 15 -o /dev/null -w '%{http_code}' \
  "${BASE_URL}/register" 2>/dev/null)" || _rc=$?
if [ "$_rc" -ne 0 ]; then
  _fail_check "register-page" "curl 退出码 ${_rc}"
elif [ "$_code" != "200" ]; then
  _fail_check "register-page" "HTTP ${_code}"
else
  _pass "register-page"
fi

# ---------------------------------------------------------------- 结果

[ "$_FAIL" -eq 0 ] && exit 0
exit 1
