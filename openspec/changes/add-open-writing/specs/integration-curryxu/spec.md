# Spec Delta

## MODIFIED Requirements

### Requirement: 博客数据库不保存账号数据
系统 MUST NOT 在博客数据库中保存账号、邮箱、密码哈希、验证码、来源限流计数与协议文档；只可为点赞、收藏和评论保存账号编号与昵称，为内容归属、审核记录、写作账号与停写记录保存作者的账号编号，在已注销标记里保存账号编号与时间。升级到最新迁移后，这些数据表 MUST 不存在，原先已存在的这些表及其数据 MUST 被删除。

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

### Requirement: 登录凭据与账号编号不外泄
访问令牌 MUST NOT 出现在博客的日志、数据库、错误响应、公开仓库与发布流水线输出中。账号编号同样 MUST NOT 出现在这些地方，例外只有数据库里的读者数据与本人的数据导出，以及数据库里的已注销标记、作者的内容归属、审核记录、写作账号与停写记录。站长的账号编号 MUST NOT 写进这四处。

#### Scenario: 各种结果下的日志与数据库
- **GIVEN** 日志级别为 DEBUG
- **WHEN** 依次发生 401、两种 403、503、400、409 与一次成功发布
- **THEN** 日志与数据库全部内容中都找不到所用令牌与账号编号

#### Scenario: 读者操作的日志
- **GIVEN** 日志级别为 DEBUG
- **WHEN** 读者点赞、评论、被限流、注销通知被处理
- **THEN** 日志里找不到令牌与账号编号

#### Scenario: 受邀作者的编号只在归属与名单里
- **GIVEN** 日志级别为 DEBUG，开放写作开启
- **WHEN** 甲开始写作、建文章、提交，站长通过，再停掉甲的写作
- **THEN** 甲的编号只出现在归属列、写作账号与停写记录里，日志与响应中找不到它，也找不到所用令牌

#### Scenario: 部署输出
- **GIVEN** 作者账号编号已写入
- **WHEN** 运行基础设施部署、发布与回滚
- **THEN** 三者的输出中都不含该编号

### Requirement: 未过两步验证时给链接
写作接口返回需要两步验证时，页面 MUST 显示「需要两步验证」、刚开启需重新登录的说明与指向 /login?mfa=1&next=当前完整网址 的链接，MUST NOT 自动跳转。

#### Scenario: 打开写作页
- **GIVEN** 令牌没有两步验证标记；登录的是站长，或开放写作关闭时没开始过写作的账号
- **WHEN** 打开 /write
- **THEN** 显示该说明与带 mfa=1 的链接，地址栏不变，没有续期请求

#### Scenario: 关闭两步验证后
- **GIVEN** 站长关闭两步验证，旧令牌已过期
- **WHEN** 保存
- **THEN** 续期成功后得到两步验证提示，输入内容仍在
