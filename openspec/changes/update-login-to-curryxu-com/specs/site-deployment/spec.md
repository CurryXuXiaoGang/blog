# Spec Delta

## ADDED Requirements

### Requirement: 站点经 HTTPS 提供服务
站点 MUST 在 https://blog.curryxu.com 提供服务；明文 HTTP 请求 MUST 被永久重定向到同一路径与查询的 HTTPS 地址（默认端口 443 写不写都算同一地址）；HTTPS 响应 MUST 带有效期不少于一年的 `Strict-Transport-Security` 头，且不含 includeSubDomains 与 preload。

#### Scenario: 访客用 HTTPS 打开首页
- **GIVEN** 站点已发布
- **WHEN** 访客 GET `https://blog.curryxu.com/`
- **THEN** 响应状态为 200，证书对 `blog.curryxu.com` 有效，`Strict-Transport-Security` 的 `max-age` 不小于 31536000，且不含 `includeSubDomains` 与 `preload`

#### Scenario: 明文请求被重定向
- **WHEN** 访客 GET `http://blog.curryxu.com/healthz?from=smoke`
- **THEN** 响应状态为 301，`Location` 是 `https://blog.curryxu.com/healthz?from=smoke`（写不写 `:443` 都符合）

### Requirement: 站点提供自足的健康检查
站点 MUST 提供 `GET /healthz`：无需登录，不依赖任何外部服务与认证配置，响应带 `Cache-Control: no-store`。

#### Scenario: 健康检查返回成功
- **WHEN** 请求 `GET /healthz`
- **THEN** 响应状态为 200，正文是 `{"status":"ok"}`，响应头 `Cache-Control` 为 `no-store`

#### Scenario: 没有认证配置也能启动
- **GIVEN** 启动站点镜像时不给任何认证相关环境变量与密钥
- **WHEN** 请求 `GET /healthz`
- **THEN** 响应状态为 200

## MODIFIED Requirements

### Requirement: 发布后自动冒烟检查
每次发布后系统 MUST 自动运行匿名冒烟检查，全部通过才算发布成功；失败时 MUST 指出失败项。检查项为 healthz、home、http-redirect、hsts、account-link、login-gone 共 6 项。比较明文重定向的 `Location` 时，https 的默认端口 443 写不写都视为相同，其余部分 MUST 完全一致。

#### Scenario: 全部检查通过
- **GIVEN** 新版本已通过健康检查，首页含指向 `https://curryxu.com/account` 的链接，`/login` 返回 404
- **WHEN** 冒烟检查运行
- **THEN** 6 个检查项各输出一行「通过」，退出码为 0

#### Scenario: 某项检查失败
- **GIVEN** `/healthz` 返回 503
- **WHEN** 冒烟检查运行
- **THEN** 输出包含失败项名称 `healthz` 与实际状态码 503，退出码非 0，发布任务显示为失败

#### Scenario: 域名尚未解析时重试
- **GIVEN** `blog.curryxu.com` 暂时无法解析
- **WHEN** 冒烟检查运行
- **THEN** 每 15 秒重试一次，最多 5 分钟；仍无法解析则以非 0 退出，并在输出中说明是域名解析失败

#### Scenario: 明文重定向的地址带默认端口 443 时仍通过
- **GIVEN** 新版本已通过健康检查，`http://blog.curryxu.com/healthz?from=smoke` 返回 301，`Location` 为 `https://blog.curryxu.com:443/healthz?from=smoke`
- **WHEN** 冒烟检查运行
- **THEN** 输出 `通过 http-redirect`，6 个检查项各输出一行「通过」，退出码为 0

#### Scenario: 明文重定向的地址与期望不一致时失败
- **GIVEN** 新版本已通过健康检查，`http://blog.curryxu.com/healthz?from=smoke` 返回 301，`Location` 依次为：端口 8443、主机 `other.curryxu.com`、路径 `/other`、查询 `from=other`、协议 `http`（其余部分与期望一致）
- **WHEN** 冒烟检查对每一种 `Location` 各运行一次
- **THEN** 每次输出都包含 `失败 http-redirect` 与实际的 `Location` 值，其余 5 项仍输出「通过」，退出码非 0

## REMOVED Requirements

### Requirement: 站点经 HTTPS 在公开域名提供服务
**Reason**: 它的一个场景依赖未登录访问账号页的跳转，该页面已删除。
**Migration**: 由「站点经 HTTPS 提供服务」取代。

### Requirement: 站点提供不依赖外部服务的健康检查
**Reason**: 场景以「我的秘书」认证服务为前提，博客不再调用它。
**Migration**: 由「站点提供自足的健康检查」取代。

### Requirement: 密钥只存在于密钥服务与运行时
**Reason**: 博客不再持有任何服务密钥。
**Migration**: 发布新版本后删除该密钥；仓库密钥扫描仍由 CI 执行。

### Requirement: 访客地址按实际代理层数解析
**Reason**: 访客地址只用于转发给认证服务限流，博客不再调用认证服务。
**Migration**: 无；限流由 curryxu.com 负责。
