# Spec Delta

## MODIFIED Requirements

### Requirement: 只在需要身份的接口读取登录 Cookie
博客服务器 MUST 只在处理 /api/v1/admin/ 与 /api/v1/me/ 下的请求时读取 cx_access；后者不要求两步验证。另有一处：打开 /write/admin 及其下的页面时，站点 MUST 只把 cx_access 转给博客后端问「是不是站长」，MUST NOT 记录或保存它。它处理首页、文章页与公开接口时 MUST NOT 读取它、MUST NOT 因它改变响应，也 MUST NOT 为它调用登录服务；文章页 MUST NOT 显示编辑入口。

#### Scenario: 作者带登录状态看文章
- **GIVEN** 请求带作者的有效 cx_access
- **WHEN** 请求首页、文章页与公开接口，并与不带 Cookie 的请求比较
- **THEN** 状态码与正文内容相同，没有指向写作后台的链接，博客没有请求过公钥

#### Scenario: 登录服务不可达时照常阅读
- **GIVEN** 登录服务无法访问，请求带任意 cx_access
- **WHEN** 读者打开首页与一篇文章
- **THEN** 两个响应都是 200

#### Scenario: 读者接口不要求两步验证
- **GIVEN** 读者的令牌有效、没有 amr
- **WHEN** 请求点赞接口与写作接口
- **THEN** 点赞成功，写作接口返回 403 mfa_required

#### Scenario: 读者接口的响应不被缓存
- **WHEN** 请求任一 /api/v1/me/ 接口
- **THEN** 响应带 Cache-Control private, no-store

#### Scenario: 打开后台页面
- **GIVEN** 日志级别为 DEBUG
- **WHEN** 带有效 cx_access 打开 /write/admin
- **THEN** 站点与后端的日志里都找不到该令牌
