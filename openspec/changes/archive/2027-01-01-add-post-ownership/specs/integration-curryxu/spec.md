# Spec Delta

## MODIFIED Requirements

### Requirement: 博客数据库不保存账号数据
系统 MUST NOT 在博客数据库中保存账号、密码哈希、验证码、来源限流计数与协议文档；只可为内容归属与作者名单保存受邀作者的账号编号。升级到最新迁移后，这些数据表 MUST 不存在，原先已存在的这些表及其数据 MUST 被删除。

#### Scenario: 新库升级后没有账号表
- **GIVEN** 一个空的 PostgreSQL 数据库
- **WHEN** 把它升级到最新迁移，并列出 public schema 的全部表
- **THEN** 没有 users、auth_verification_codes、auth_rate_limits、legal_documents，alembic_version 记录的是最新迁移号

#### Scenario: 旧库升级后账号表被删除
- **GIVEN** 数据库停在迁移 0004，users、auth_verification_codes、auth_rate_limits、legal_documents 四张表各有一行数据
- **WHEN** 把它升级到最新迁移
- **THEN** 升级没有报错，四张表都不存在，alembic_version 记录的是最新迁移号

### Requirement: 登录凭据与账号编号不外泄
访问令牌 MUST NOT 出现在博客的日志、数据库、错误响应、公开仓库与发布流水线输出中。账号编号同样 MUST NOT 出现在这些地方，例外只有数据库里受邀作者的内容归属与作者名单。站长的账号编号 MUST NOT 写进数据库。

#### Scenario: 各种结果下的日志与数据库
- **GIVEN** 日志级别为 DEBUG
- **WHEN** 依次发生 401、两种 403、503、400、409 与一次成功发布
- **THEN** 日志与数据库全部内容中都找不到所用令牌与账号编号

#### Scenario: 受邀作者的编号只在归属与名单里
- **GIVEN** 日志级别为 DEBUG，名单里有一位作者
- **WHEN** 该作者建文章并发布
- **THEN** 该作者的编号只出现在文章的归属列与作者名单里，日志与响应中找不到它，也找不到所用令牌

#### Scenario: 部署输出
- **GIVEN** 作者账号编号已写入
- **WHEN** 运行基础设施部署、发布与回滚
- **THEN** 三者的输出中都不含该编号
