# Proposal

## Why
登录、账号页与协议统一归 curryxu.com。秘书一切换，博客调用的 `/api/auth`、`/api/legal` 即消失。没有真实用户，不做过渡。

## What Changes
- **BREAKING** 删除注册、登录、忘记密码、账号、协议页面及会话与认证调用代码；旧地址 404，不跳转。
- 页眉「账号」与新增页脚的协议链接指向 curryxu.com。
- 新增中文 404 页。
- 删除部署中的认证配置与服务密钥。

依赖 curryxu-Login模块 的接口约定（主人已批准第 3 版）。合并与发布时间：curryxu-Login模块 通知登录页上线后（目前尚未开始编码）、秘书切换前。

## Capabilities
### New Capabilities
- `integration-curryxu`：账号与协议交给 curryxu.com 后博客的行为。

### Modified Capabilities
- `account`：整体下线。
- `site-shell`：404 页、正文对齐场景。
- `site-deployment`：去掉认证配置与密钥，冒烟项改变。

## Impact
- 用户可见行为：见 What Changes
- 数据与内容兼容：无
- 性能：无
- 安全与隐私：博客不再接触密码、令牌、邮箱；吊销一个密钥
- 可访问性：新页脚与 404 页须达标
- 可观测性：认证相关日志消失
- 构建、部署与运维：改 app/base/ci 三个模板与脚本，base、ci 须管理员手动部署
- URL / SEO：删公开 URL，不做 301
- 内容兼容、公开可见性、个人数据：无
- 外部依赖与成本：不再调用秘书；少一个密钥
- 数据库迁移、接口契约、任务队列：无
- 基础设施与权限：收回两个角色的密钥权限
- AWS 成本：每月约减 0.4 美元
- 依赖与供应链：移除 `sanitize-html`

## Non-goals
不校验令牌，不上 Python 后端与数据库；不改 curryxu、秘书仓库；不处理仓库改名（另一 change）。
