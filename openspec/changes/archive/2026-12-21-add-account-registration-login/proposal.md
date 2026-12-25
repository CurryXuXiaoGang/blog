# Proposal

## Why

站点没有账号入口，访客无法注册，面向注册用户的工具无从使用。owner 决定博客与「我的秘书」共用一套账号。

## What Changes

- 新增注册、登录、账号、协议页，续期、退出与需登录页的引导，页眉加「账号」入口。
- 站点服务端调用「我的秘书」线上账号服务认证，令牌只存 HttpOnly Cookie；`apps/api` 的账号接口不用于登录。
- 界面用新基线（浅色深色跟随系统）。
- 顺手修正正文紧贴左边缘。

## Capabilities

### New Capabilities

### Modified Capabilities
- `account`: 新增注册、登录、会话与退出的界面要求。
- `site-shell`: 新增正文与页眉对齐。

## Impact

- 用户可见行为：新增 /register、/login、/account、/legal/*；页眉多「账号」链接。
- 数据与内容兼容：博客不存账号数据，注册即在「我的秘书」建号。迁移、接口契约、性能、成本：无。
- 安全与隐私：令牌仅存 HttpOnly Cookie，服务密钥只在服务端。
- 可访问性：WCAG 2.2 AA。可观测性：结构化日志。
- 构建、部署与运维：依赖「我的秘书」线上服务。
- 依赖：HTML 消毒库。

## Non-goals

- 找回密码、记住我、第三方登录、资料编辑、导出与注销、手动切换外观。
