# Proposal

## Why

curryxu.com 注销账号后要通知博客，博客才能在 BR-8 的 30 天内删掉该账号的数据。登录服务把博客加进通知名单前，博客得先有接收地址。现在博客没有读者数据，先单独上线接口。

## What Changes

- 新增 `POST /api/v1/internal/account-events`：校验登录服务签名的注销事件令牌，调用已登记的清理处理（目前没有），返回 204。
- 不合格的令牌返回 401。
- 旧草案地址 `/api/internal/account-events` 作废，从未实现过。

## Capabilities

### New Capabilities
- 无

### Modified Capabilities
- `integration-curryxu`: 增加接收账号注销通知的要求

## Impact

- 用户可见行为：无
- 数据与内容兼容：无
- 性能：无（公钥沿用现有缓存与限频）
- 安全与隐私：新增一个公开的服务间接口；不存账号编号，不新增应用日志
- 可访问性：无（不涉及界面）
- 可观测性：无新增
- 构建、部署与运维：须早于登录服务发布上线
- 数据库迁移与回滚：无
- 接口契约：新增一个操作，非破坏性
- 基础设施与权限：无
- AWS 成本：无
- 任务与队列：无
- 依赖与供应链：无新增

## Non-goals

`deleted_accounts` 表、挡住注销后仍有效的访问令牌、每日清理、读者数据清理（批 2 `add-post-reactions`）；作者内容清理（多作者第 5 批）；登录服务的改动。
