# Spec Delta

## ADDED Requirements

### Requirement: 博客后端不提供账号接口
系统 MUST NOT 在博客后端提供注册、登录、续期、退出、当前用户、验证码、协议文档与协议同意接口；账号与鉴权由「我的秘书」的线上账号服务提供。博客后端的 /healthz 与 /readyz MUST 保持可用。

#### Scenario: 已删除的账号接口都返回 404
- **GIVEN** 博客后端已启动，数据库可连
- **WHEN** 客户端依次请求 POST /api/v1/auth/email/send-code、POST /api/v1/auth/register、POST /api/v1/auth/login、POST /api/v1/auth/refresh、POST /api/v1/auth/logout、GET /api/v1/users/me、GET /api/v1/legal/terms、GET /api/v1/legal/privacy、GET /api/v1/legal/version、POST /api/v1/legal/agree
- **THEN** 十个响应的状态码都是 404，没有一个是 2xx、401 或 405

#### Scenario: 接口契约里只剩探针
- **GIVEN** 导出博客后端的 OpenAPI 契约
- **WHEN** 列出契约的全部 paths
- **THEN** paths 恰好是 /healthz 与 /readyz，没有任何 /api/v1 下的路径

#### Scenario: 探针不受影响
- **GIVEN** 数据库可连
- **WHEN** 客户端请求 GET /healthz 与 GET /readyz
- **THEN** 两个响应状态码都是 200，正文都是 {"status":"ok"}，响应头 Cache-Control 都是 no-store

### Requirement: 博客数据库不保存账号数据
系统 MUST NOT 在博客数据库中保存账号、密码哈希、验证码、来源限流计数与协议文档；升级到最新迁移后，这些数据表 MUST 不存在，原先已存在的这些表及其数据 MUST 被删除。

#### Scenario: 新库升级后没有账号表
- **GIVEN** 一个空的 PostgreSQL 数据库
- **WHEN** 把它升级到最新迁移，并列出 public schema 的全部表
- **THEN** 只有 alembic_version，没有 users、auth_verification_codes、auth_rate_limits、legal_documents

#### Scenario: 旧库升级后账号表被删除
- **GIVEN** 数据库停在迁移 0004，users、auth_verification_codes、auth_rate_limits、legal_documents 四张表各有一行数据
- **WHEN** 把它升级到最新迁移
- **THEN** 升级没有报错，四张表都不存在，alembic_version 记录的是最新迁移号

## REMOVED Requirements

### Requirement: 发送验证码接口
**Reason**: 验证码由「我的秘书」账号服务发送，博客自己的发码接口从未上线，也无调用方。
**Migration**: 站点界面向「我的秘书」请求验证码，由「发送注册验证码」约束。

### Requirement: 验证码发送频率限制
**Reason**: 发送频率由「我的秘书」账号服务限制，博客的发码接口已删除。
**Migration**: 站点对冷却与限流提示的呈现由「发送注册验证码」约束。

### Requirement: 验证码邮件发送失败
**Reason**: 邮件由「我的秘书」账号服务发送，博客不再发验证码邮件。
**Migration**: 邮件发送失败时站点的表现由「发送注册验证码」约束。

### Requirement: 验证码校验规则
**Reason**: 验证码的签发与校验在「我的秘书」账号服务里，博客不再保存验证码。
**Migration**: 验证码错误时站点的表现由「邮箱验证码注册并自动登录」约束。

### Requirement: 注册接口
**Reason**: 账号建在「我的秘书」，博客不再创建账号。
**Migration**: 站点的注册流程由「邮箱验证码注册并自动登录」与「注册输入校验」约束。

### Requirement: 密码规则
**Reason**: 密码规则由「我的秘书」账号服务执行，博客后端不再接收密码。
**Migration**: 站点提交前的密码检查由「注册输入校验」约束。

### Requirement: 密码存储
**Reason**: 博客不再保存任何密码或密码哈希，账号库已删除。
**Migration**: 密码只由「我的秘书」保存；站点侧的密码不外泄要求由「凭据不外泄」约束。

### Requirement: 登录接口
**Reason**: 登录由「我的秘书」账号服务负责，博客自己的登录接口从未上线。
**Migration**: 站点的登录流程由「邮箱密码登录」约束。

### Requirement: 登录失败响应统一
**Reason**: 统一的登录失败响应由「我的秘书」账号服务给出，博客的登录接口已删除。
**Migration**: 站点对失败原因的呈现由「登录失败的提示」约束。

### Requirement: 登录失败锁定
**Reason**: 失败计数与锁定由「我的秘书」账号服务维护，博客不再存失败次数。
**Migration**: 锁定时站点的提示由「登录失败的提示」约束。

### Requirement: 令牌与续期接口
**Reason**: 令牌由「我的秘书」签发，博客不再签发或校验令牌，也不再配置令牌密钥。
**Migration**: 站点保存与续期令牌的行为由「登录态保持与续期」约束。

### Requirement: 退出接口
**Reason**: 博客自己的退出接口已删除；站点退出只清除本地会话。
**Migration**: 站点的退出行为由「退出登录」约束。

### Requirement: 当前用户接口
**Reason**: 当前用户资料由「我的秘书」账号服务返回，博客不再保存用户资料。
**Migration**: 站点读取昵称、保护账号页的行为由「受保护页面需要登录」与「账号入口与账号页」约束。

### Requirement: 协议文档接口
**Reason**: 协议文档由「我的秘书」账号服务提供，博客的协议表与种子文档已删除。
**Migration**: 站点展示协议的行为由「协议页面」约束。

### Requirement: 协议同意接口
**Reason**: 同意记录由「我的秘书」账号服务保存，博客不再记录同意版本。
**Migration**: 注册后记录同意版本的行为由「注册须同意协议」约束。

### Requirement: 接口来源限流
**Reason**: 被限流的发码、注册、登录接口已删除；按来源限流由「我的秘书」账号服务执行。
**Migration**: 站点转发访客来源地址与服务密钥的行为由「认证请求来源限流」约束。

### Requirement: 接口错误格式
**Reason**: 原场景都用已删除的账号接口演示；错误格式是后端通用约定，不属于 account 能力。
**Migration**: 通用错误格式（problem+json）在后端保留，由 docs/baseline/arch.md §3 约束并有单元测试证明；后端日后再有业务接口时，在对应能力里写错误场景。

### Requirement: 接口日志不含凭据
**Reason**: 原要求针对已删除的认证接口；日志脱敏是后端通用约定。
**Migration**: 脱敏过滤器保留，由 docs/baseline/arch.md §4 约束并有单元测试证明；站点端的日志要求见「凭据不外泄」。
