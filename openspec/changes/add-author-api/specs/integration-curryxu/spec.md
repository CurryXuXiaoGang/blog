# Spec Delta

## ADDED Requirements

### Requirement: 按登录服务约定校验访问令牌
博客 MUST 只接受用登录服务公钥以 RS256 验签通过、签发方为配置的登录服务地址、受众为 curryxu、未过期（时钟误差最多 30 秒）且带账号编号的令牌；仅当 amr 是数组且含 mfa 时视为通过两步验证。

#### Scenario: 合格令牌
- **GIVEN** 令牌各项合格，amr 为 ["pwd","otp","mfa"]
- **WHEN** 作者请求写作接口
- **THEN** 响应状态为 200

#### Scenario: 不合格令牌
- **WHEN** 分别使用 HS256 签名、别的私钥签名、签发方错误、受众为 mysecretary-events、过期 31 秒、缺账号编号的令牌请求
- **THEN** 六个响应都是 401

#### Scenario: amr 形状不对
- **WHEN** 分别使用没有 amr、amr 为字符串 mfa、amr 为 ["pwd"] 的有效令牌请求
- **THEN** 三个响应都是 403 mfa_required

#### Scenario: 时钟误差与换钥
- **GIVEN** 登录服务启用了新的签名密钥
- **WHEN** 用过期 20 秒的令牌、以及用新密钥签名的令牌请求
- **THEN** 两个响应都是 200

### Requirement: 只在写作接口读取登录 Cookie
博客 MUST 只在处理 /api/v1/admin/ 下的请求时读取 cx_access。首页、文章页与公开接口 MUST NOT 读取它、MUST NOT 因它改变响应，也 MUST NOT 为它调用登录服务；文章页 MUST NOT 显示编辑入口。

#### Scenario: 作者带登录状态看文章
- **GIVEN** 请求带作者的有效 cx_access
- **WHEN** 请求首页、文章页与公开接口，并与不带 Cookie 的请求比较
- **THEN** 状态码与正文内容相同，没有指向写作后台的链接，博客没有请求过公钥

#### Scenario: 登录服务不可达时照常阅读
- **GIVEN** 登录服务无法访问，请求带任意 cx_access
- **WHEN** 读者打开首页与一篇文章
- **THEN** 两个响应都是 200

### Requirement: 登录凭据与账号编号不外泄
访问令牌与账号编号 MUST NOT 出现在博客的日志、数据库、错误响应、公开仓库与发布流水线输出中。

#### Scenario: 各种结果下的日志与数据库
- **GIVEN** 日志级别为 DEBUG
- **WHEN** 依次发生 401、两种 403、503、400、409 与一次成功发布
- **THEN** 日志与数据库全部内容中都找不到所用令牌与账号编号

#### Scenario: 部署输出
- **GIVEN** 作者账号编号已写入
- **WHEN** 运行基础设施部署、发布与回滚
- **THEN** 三者的输出中都不含该编号
