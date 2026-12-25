# Spec Delta

## MODIFIED Requirements

### Requirement: 站点经 HTTPS 在公开域名提供服务
站点 MUST 在 https://blog.curryxu.com 提供服务；明文 HTTP 请求 MUST 被永久重定向到同一路径的 HTTPS 地址（https 的默认端口 443 写不写都算同一地址）；HTTPS 响应 MUST 带有效期不少于一年的 `Strict-Transport-Security` 头，且不含 includeSubDomains 与 preload；站点生成的重定向地址 MUST 使用这个公开域名。

#### Scenario: 访客用 HTTPS 打开首页
- **GIVEN** 站点已发布
- **WHEN** 访客从任意网络 GET `https://blog.curryxu.com/`
- **THEN** 响应状态为 200，证书对 `blog.curryxu.com` 有效（主机名匹配、未过期、证书链可验证）

#### Scenario: 明文请求被重定向
- **WHEN** 访客 GET `http://blog.curryxu.com/login?next=%2Faccount`
- **THEN** 响应状态为 301，`Location` 指向 `https://blog.curryxu.com/login?next=%2Faccount`；地址里的默认端口 `:443` 写不写都符合，`https://blog.curryxu.com:443/login?next=%2Faccount` 同样符合

#### Scenario: 响应带 HSTS 头
- **WHEN** 访客 GET `https://blog.curryxu.com/`
- **THEN** 响应头 `Strict-Transport-Security` 的 `max-age` 不小于 31536000，且不含 `includeSubDomains` 与 `preload`

#### Scenario: 未登录访问账号页的跳转地址使用公开域名
- **GIVEN** 访客没有任何 Cookie
- **WHEN** 访客 GET `https://blog.curryxu.com/account`
- **THEN** 响应为重定向，`Location` 以 `https://blog.curryxu.com/login?next=%2Faccount` 开头，不含内网地址、`0.0.0.0` 或端口号

### Requirement: 发布后自动冒烟检查
每次发布后系统 MUST 自动运行匿名冒烟检查，全部通过才算发布成功；失败时 MUST 指出失败项。比较明文重定向的 `Location` 时，https 的默认端口 443 写不写都视为相同，地址的其余部分 MUST 完全一致。

#### Scenario: 全部检查通过
- **GIVEN** 新版本已通过健康检查
- **WHEN** 冒烟检查运行
- **THEN** 7 个检查项各输出一行「通过」，退出码为 0

#### Scenario: 某项检查失败
- **GIVEN** `/healthz` 返回 503
- **WHEN** 冒烟检查运行
- **THEN** 输出包含失败项名称 `healthz` 与实际状态码 503，退出码非 0，发布任务显示为失败

#### Scenario: 域名尚未解析时重试
- **GIVEN** `blog.curryxu.com` 暂时无法解析
- **WHEN** 冒烟检查运行
- **THEN** 每 15 秒重试一次，最多 5 分钟；仍无法解析则以非 0 退出，并在输出中说明是域名解析失败

#### Scenario: 明文重定向的地址带默认端口 443 时仍通过
- **GIVEN** 新版本已通过健康检查，`http://blog.curryxu.com/login?next=%2Faccount` 返回 301，`Location` 为 `https://blog.curryxu.com:443/login?next=%2Faccount`
- **WHEN** 冒烟检查运行
- **THEN** 输出 `通过 http-redirect`，7 个检查项各输出一行「通过」，退出码为 0

#### Scenario: 明文重定向的地址与期望不一致时失败
- **GIVEN** 新版本已通过健康检查，`http://blog.curryxu.com/login?next=%2Faccount` 返回 301，`Location` 依次为：`https://blog.curryxu.com:8443/login?next=%2Faccount`（端口不是 443）、`https://other.curryxu.com/login?next=%2Faccount`（主机不同）、`https://blog.curryxu.com/account`（路径不同）、`https://blog.curryxu.com/login?next=%2Fother`（查询不同）、`http://blog.curryxu.com:443/login?next=%2Faccount`（协议不是 https）
- **WHEN** 冒烟检查对每一种 `Location` 各运行一次
- **THEN** 每次输出都包含 `失败 http-redirect` 与实际的 `Location` 值，其余 6 项仍输出「通过」，退出码非 0
