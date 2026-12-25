# Proposal

## Why

站点没有账号体系，注册用户的工具无从使用。本 change 先交付后端接口，界面随后交付。

## What Changes

- 新增认证接口（/api/v1）：验证码注册、登录、续期、退出、当前用户、协议文档，含限流；契约同 mysecretary，账号库独立。

## Capabilities

### New Capabilities
- `account`: 注册、登录、会话的认证接口。

### Modified Capabilities

## Impact

- 用户可见行为：新增认证、用户、协议接口。
- 数据：新增 4 张表，只扩展；新增个人数据邮箱，导出与注销后做（偏离 BR-8）。
- 接口契约：新增，无破坏性变更。性能、队列、内容兼容、公开可见性、可访问性：无。
- 安全与隐私：argon2id、限流、日志脱敏。可观测性：结构化日志。
- 基础设施：需 SES 与 RDS，成本可忽略；依赖 chore-bootstrap-site。
- 依赖：argon2-cffi、PyJWT、email-validator、boto3。

## Non-goals

- 界面、找回密码、资料编辑、导出与注销、与 mysecretary 账号互通。
