# Spec Delta

## MODIFIED Requirements

### Requirement: 博客数据库不保存账号数据
系统 MUST NOT 在博客数据库中保存账号、邮箱、密码哈希、验证码、来源限流计数与协议文档；只可为点赞、收藏、关注和评论保存读者的账号编号与昵称，为内容归属、审核记录、写作账号与停写记录保存作者的账号编号，在已注销标记里保存账号编号与时间。升级到最新迁移后，这些数据表 MUST 不存在，原先已存在的这些表及其数据 MUST 被删除。

#### Scenario: 新库升级后没有账号表
- **GIVEN** 一个空的 PostgreSQL 数据库
- **WHEN** 把它升级到最新迁移，并列出 public schema 的全部表
- **THEN** 没有 users、auth_verification_codes、auth_rate_limits、legal_documents，alembic_version 记录的是最新迁移号

#### Scenario: 旧库升级后账号表被删除
- **GIVEN** 数据库停在迁移 0004，users、auth_verification_codes、auth_rate_limits、legal_documents 四张表各有一行数据
- **WHEN** 把它升级到最新迁移
- **THEN** 升级没有报错，四张表都不存在，alembic_version 记录的是最新迁移号

#### Scenario: 读者数据不含邮箱
- **GIVEN** 读者点过赞、关注过作者、发过评论
- **WHEN** 查看博客数据库的全部内容
- **THEN** 只找得到它的账号编号与昵称，找不到邮箱和访问凭据
