## MODIFIED Requirements

### Requirement: 博客后端不提供账号接口
系统 MUST NOT 在博客后端提供注册、登录、续期、退出、当前用户、验证码、协议文档与协议同意接口；账号与鉴权由 curryxu.com 提供。博客后端的 /healthz 与 /readyz MUST 保持可用。

#### Scenario: 已删除的账号接口都返回 404
- **GIVEN** 博客后端已启动，数据库可连
- **WHEN** 客户端依次请求 POST /api/v1/auth/email/send-code、POST /api/v1/auth/register、POST /api/v1/auth/login、POST /api/v1/auth/refresh、POST /api/v1/auth/logout、GET /api/v1/users/me、GET /api/v1/legal/terms、GET /api/v1/legal/privacy、GET /api/v1/legal/version、POST /api/v1/legal/agree
- **THEN** 十个响应的状态码都是 404，没有一个是 2xx、401 或 405

#### Scenario: 接口契约里只剩探针
- **GIVEN** 导出博客后端的 OpenAPI 契约
- **WHEN** 列出契约的全部 paths
- **THEN** 没有任何以 /api/v1/auth、/api/v1/users、/api/v1/legal 开头的路径，/healthz 与 /readyz 都在其中

#### Scenario: 探针不受影响
- **GIVEN** 数据库可连
- **WHEN** 客户端请求 GET /healthz 与 GET /readyz
- **THEN** 两个响应状态码都是 200，正文都是 {"status":"ok"}，响应头 Cache-Control 都是 no-store

### Requirement: 博客数据库不保存账号数据
系统 MUST NOT 在博客数据库中保存账号、密码哈希、验证码、来源限流计数与协议文档；升级到最新迁移后，这些数据表 MUST 不存在，原先已存在的这些表及其数据 MUST 被删除。

#### Scenario: 新库升级后没有账号表
- **GIVEN** 一个空的 PostgreSQL 数据库
- **WHEN** 把它升级到最新迁移，并列出 public schema 的全部表
- **THEN** 没有 users、auth_verification_codes、auth_rate_limits、legal_documents，alembic_version 记录的是最新迁移号

#### Scenario: 旧库升级后账号表被删除
- **GIVEN** 数据库停在迁移 0004，users、auth_verification_codes、auth_rate_limits、legal_documents 四张表各有一行数据
- **WHEN** 把它升级到最新迁移
- **THEN** 升级没有报错，四张表都不存在，alembic_version 记录的是最新迁移号
