# Proposal

## Why

站点没有账号入口，访客无法成为注册用户，面向注册用户的工具无从使用。

## What Changes

- 新增注册页、登录页、账号页、协议页，以及会话续期、退出、需登录页的引导。
- 认证走 add-account-auth-api 的后端接口，浏览器拿不到令牌。

## Capabilities

### New Capabilities
- `account`: 注册、登录、会话与退出的界面。

### Modified Capabilities

## Impact

- 用户可见行为：新增 /register、/login、/account、/legal/*（5 个 URL，noindex）。
- 数据与个人数据（账号数据在后端）、性能、队列、内容兼容、公开可见性：无。
- 安全与隐私：令牌仅存 HttpOnly Cookie，转发访客来源地址，日志脱敏。
- 可访问性：WCAG 2.2 AA。可观测性：结构化日志。
- 基础设施：依赖 chore-bootstrap-site、add-account-auth-api。
- 依赖：HTML 消毒库。

## Non-goals

- 找回密码、记住我、第三方登录、资料编辑、导出与注销、亮色主题。
