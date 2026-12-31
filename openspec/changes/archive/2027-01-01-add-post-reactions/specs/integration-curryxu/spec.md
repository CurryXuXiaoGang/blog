# Spec Delta

## RENAMED Requirements

- FROM: `### Requirement: 只在写作接口读取登录 Cookie`
- TO: `### Requirement: 只在需要身份的接口读取登录 Cookie`

## MODIFIED Requirements

### Requirement: 博客数据库不保存账号数据
系统 MUST NOT 在博客数据库中保存账号、邮箱、密码哈希、验证码、来源限流计数与协议文档；只可为点赞、收藏和评论保存账号编号与昵称，为内容归属与作者名单保存受邀作者的账号编号，在已注销标记里保存账号编号与时间。升级到最新迁移后，这些数据表 MUST 不存在，原先已存在的这些表及其数据 MUST 被删除。

#### Scenario: 新库升级后没有账号表
- **GIVEN** 一个空的 PostgreSQL 数据库
- **WHEN** 把它升级到最新迁移，并列出 public schema 的全部表
- **THEN** 没有 users、auth_verification_codes、auth_rate_limits、legal_documents，alembic_version 记录的是最新迁移号

#### Scenario: 旧库升级后账号表被删除
- **GIVEN** 数据库停在迁移 0004，users、auth_verification_codes、auth_rate_limits、legal_documents 四张表各有一行数据
- **WHEN** 把它升级到最新迁移
- **THEN** 升级没有报错，四张表都不存在，alembic_version 记录的是最新迁移号

#### Scenario: 读者数据不含邮箱
- **GIVEN** 读者点过赞、发过评论
- **WHEN** 查看博客数据库的全部内容
- **THEN** 只找得到它的账号编号与昵称，找不到邮箱和访问凭据

### Requirement: 只在需要身份的接口读取登录 Cookie
博客服务器 MUST 只在处理 /api/v1/admin/ 与 /api/v1/me/ 下的请求时读取 cx_access；后者不要求两步验证。它处理首页、文章页与公开接口时 MUST NOT 读取它、MUST NOT 因它改变响应，也 MUST NOT 为它调用登录服务；文章页 MUST NOT 显示编辑入口。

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

### Requirement: 登录凭据与账号编号不外泄
访问令牌 MUST NOT 出现在博客的日志、数据库、错误响应、公开仓库与发布流水线输出中。账号编号同样 MUST NOT 出现在这些地方，例外只有数据库里的读者数据与本人的数据导出，以及数据库里的已注销标记、受邀作者的内容归属与作者名单。站长的账号编号 MUST NOT 写进内容归属与作者名单。

#### Scenario: 各种结果下的日志与数据库
- **GIVEN** 日志级别为 DEBUG
- **WHEN** 依次发生 401、两种 403、503、400、409 与一次成功发布
- **THEN** 日志与数据库全部内容中都找不到所用令牌与账号编号

#### Scenario: 读者操作的日志
- **GIVEN** 日志级别为 DEBUG
- **WHEN** 读者点赞、评论、被限流、注销通知被处理
- **THEN** 日志里找不到令牌与账号编号

#### Scenario: 受邀作者的编号只在归属与名单里
- **GIVEN** 日志级别为 DEBUG，名单里有一位作者
- **WHEN** 该作者建文章并发布
- **THEN** 该作者的编号只出现在文章的归属列与作者名单里，日志与响应中找不到它，也找不到所用令牌

#### Scenario: 部署输出
- **GIVEN** 作者账号编号已写入
- **WHEN** 运行基础设施部署、发布与回滚
- **THEN** 三者的输出中都不含该编号

### Requirement: 处理通知不留账号信息
博客 MUST NOT 因注销通知保存事件编号或令牌；账号编号只允许保存在已注销标记里（只含账号编号与时间）。处理通知（接受或拒绝）MUST NOT 写带账号编号、事件编号或令牌的日志。

#### Scenario: 接受后数据库与日志
- **GIVEN** 日志级别为 DEBUG
- **WHEN** 收到一条合格通知
- **THEN** 数据库只多出该账号的已注销标记，日志中找不到账号编号、事件编号与令牌

#### Scenario: 拒绝后的日志
- **GIVEN** 日志级别为 DEBUG
- **WHEN** 收到一条过期的通知
- **THEN** 响应 401，日志中找不到账号编号、事件编号与令牌
